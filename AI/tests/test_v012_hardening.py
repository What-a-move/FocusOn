"""Regression tests for FocusOn v0.1.2 AI hardening (#675)."""

from __future__ import annotations

import asyncio
import logging
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from AI.src.analysis.acquisition_policy import CHROME_NAMES, desktop_target_block_reason
from AI.src.api.auth import MAX_INTERNAL_REQUEST_BYTES
from AI.src.api.routes import normalize_trace_id
from AI.src.api.schemas import ClarificationQuestion, ClarityStatus, GoalClarifyRequest
from AI.src.config import Settings
from AI.src.learning_summary_openai import DEFAULT_OPENAI_MODEL, resolve_summary_model
from AI.src.main import create_app
from src.models.errors import InvalidModelResponseError, ModelConfigurationError, ModelUnavailableError
from AI.src.models.llm_client import ClaudeGoalGenerationClient
from AI.src.models.screen_activity.activity import CHROME_NAMES as ACTIVITY_CHROME_NAMES
from AI.src.models.screen_activity.deadline_lock import DeadlineLock
from AI.src.preprocessing.models import ContentSource
from AI.src.prompts.goal_prompt import goal_text_language

KEY = "v012-hardening-test-service-key-0123456789"
HEADERS = {"Authorization": f"Bearer {KEY}"}


def test_chrome_names_unified_and_variants_blocked():
    assert CHROME_NAMES == ACTIVITY_CHROME_NAMES
    for name in (
        "Chrome",
        "Google Chrome",
        "com.google.chrome",
        "Google Chrome Beta",
        "Google Chrome Canary",
        "Google Chrome Dev",
    ):
        assert desktop_target_block_reason(ContentSource.APP_META, name) == "CHROME_EXTENSION_REQUIRED"
        assert desktop_target_block_reason(ContentSource.DESKTOP_APP_OCR, name) == "CHROME_EXTENSION_REQUIRED"


def test_deadline_lock_batch_isolates_single_bad_item():
    async def run():
        lock = DeadlineLock()

        def batch_fn(items):
            if "BAD" in items:
                raise ValueError("bad item")
            return [f"ok:{item}" for item in items]

        deadline = time.monotonic() + 5.0
        tasks = [
            asyncio.create_task(lock.run_batched(deadline, "k", batch_fn, "GOOD1", max_batch_size=4)),
            asyncio.create_task(lock.run_batched(deadline, "k", batch_fn, "BAD", max_batch_size=4)),
            asyncio.create_task(lock.run_batched(deadline, "k", batch_fn, "GOOD2", max_batch_size=4)),
        ]
        results = await asyncio.gather(*tasks, return_exceptions=True)
        assert results[0] == "ok:GOOD1"
        assert isinstance(results[1], ValueError)
        assert results[2] == "ok:GOOD2"

    asyncio.run(run())


@pytest.mark.parametrize("path", ["/internal/v1/goals/profile", "/internal/v1/learning-summaries"])
def test_internal_routes_reject_unauthenticated_invalid_json_with_401_and_oversized_with_413(path):
    app = create_app(api_key=KEY, classifier_factory=lambda: None)
    with TestClient(app) as client:
        unauth = client.post(path, content="{broken", headers={"Content-Type": "application/json"})
        assert unauth.status_code == 401

        oversized = client.post(
            path,
            content=b"x" * (MAX_INTERNAL_REQUEST_BYTES + 1),
            headers={**HEADERS, "Content-Type": "application/json"},
        )
        assert oversized.status_code == 413


@pytest.mark.parametrize(
    ("exc", "expected_status", "expected_code", "expected_retryable"),
    [
        (InvalidModelResponseError("bad"), 502, "INVALID_MODEL_RESPONSE", True),
        (ModelUnavailableError("down"), 503, "AI_UNAVAILABLE", True),
        (ModelConfigurationError("missing"), 503, "AI_UNAVAILABLE", False),
    ],
)
def test_goals_profile_errors_return_retryable_error_response(exc, expected_status, expected_code, expected_retryable):
    fake_llm = SimpleNamespace(generate_profile=AsyncMock(side_effect=exc), aclose=AsyncMock())
    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: None,
        goal_claude_client_factory=lambda: fake_llm,
    )
    with TestClient(app) as client:
        res = client.post(
            "/internal/v1/goals/profile",
            headers=HEADERS,
            json={"goalText": "React Query caching", "locale": "ko-KR"},
        )
    assert res.status_code == expected_status
    body = res.json()
    assert body["code"] == expected_code
    assert body["retryable"] is expected_retryable
    assert body["details"]["fallbackAllowed"] is True


def test_goal_text_language_handles_math_symbols_and_question_limit():
    assert goal_text_language("C++ / α-β pruning") == "English"
    assert goal_text_language("λ-calculus") == "English"
    assert goal_text_language("React 공부하기") == "Korean"
    assert goal_text_language("12345") == "Korean"
    with pytest.raises(ValidationError):
        ClarificationQuestion(
            id="q1",
            text="a" * 501,
            options=[
                {"id": "o1", "label": "One"},
                {"id": "o2", "label": "Two"},
            ],
        )


def test_resolve_summary_model_ignores_claude_model_on_openai(monkeypatch):
    monkeypatch.setenv("AI_LLM_PROVIDER", "openai")
    monkeypatch.setenv("FOCUSON_SUMMARY_MODEL", "claude-sonnet-4-6")
    monkeypatch.delenv("OPENAI_SUMMARY_MODEL", raising=False)
    assert resolve_summary_model() == DEFAULT_OPENAI_MODEL

    monkeypatch.setenv("OPENAI_SUMMARY_MODEL", "gpt-4.1-mini")
    assert resolve_summary_model() == "gpt-4.1-mini"

    monkeypatch.setenv("AI_LLM_PROVIDER", "anthropic")
    monkeypatch.setenv("FOCUSON_SUMMARY_MODEL", "gpt-4.1-mini")
    assert resolve_summary_model() == "claude-sonnet-4-6"


def test_health_exposes_module_readiness():
    fake_jev = SimpleNamespace(_client=object(), aclose=AsyncMock())
    fake_llm = SimpleNamespace(_client=object(), aclose=AsyncMock())
    fake_summary = SimpleNamespace(close=lambda: None)
    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: SimpleNamespace(predict=lambda _: []),
        goal_jev_client_factory=lambda: fake_jev,
        goal_claude_client_factory=lambda: fake_llm,
        learning_summary_client_factory=lambda: fake_summary,
    )
    with TestClient(app) as client:
        res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["modules"] == {"jev": True, "goalLlm": True, "summaryLlm": True}


def test_trace_id_normalization_and_goal_clarify_logging(caplog):
    assert normalize_trace_id("abc-1234") == "abc-1234"
    assert normalize_trace_id("trace-id-not-uuid-0001") == "trace-id-not-uuid-0001"
    assert normalize_trace_id("short") is None
    assert normalize_trace_id("bad value!") is None

    fake_result = SimpleNamespace(model_dump=lambda **_: {})
    fake_jev = SimpleNamespace(_client=object(), aclose=AsyncMock())
    fake_llm = SimpleNamespace(
        _client=object(),
        generate_profile=AsyncMock(side_effect=ModelUnavailableError("down")),
        aclose=AsyncMock(),
    )
    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: None,
        goal_jev_client_factory=lambda: fake_jev,
        goal_claude_client_factory=lambda: fake_llm,
    )
    with TestClient(app) as client, caplog.at_level(logging.INFO):
        res = client.post(
            "/internal/v1/goals/profile",
            headers={**HEADERS, "X-Trace-Id": "custom-trace-1234"},
            json={"goalText": "React Query", "locale": "ko-KR"},
        )
    assert res.status_code == 503
    assert any("custom-trace-1234" in rec.message for rec in caplog.records)
    _ = fake_result


def test_openai_non_streaming_question_runs_single_call():
    settings = Settings(
        _env_file=None,
        openai_api_key="sk-test-openai-key",
        llm_provider="openai",
        claude_question_parallelism=2,
    )
    client = ClaudeGoalGenerationClient(settings, wait_for_fallback_deadline=False)
    calls = 0

    async def fake_generate(_schema, _prompt, _language):
        nonlocal calls
        calls += 1
        return ClarificationQuestion(
            id="q1",
            text="Which topic do you want to focus on today?",
            options=[
                {"id": "o1", "label": "Basics"},
                {"id": "o2", "label": "Practice"},
            ],
        )

    client._generate = fake_generate  # type: ignore[method-assign]
    req = GoalClarifyRequest(
        requestId="req-1",
        goalText="Study React Query",
        locale="en-US",
        conversationTurn=0,
    )

    async def run():
        question = await client.generate_question(req, ClarityStatus.NEEDS_QUESTION)
        await client.aclose()
        return question

    question = asyncio.run(run())
    assert question is not None
    assert calls == 1
