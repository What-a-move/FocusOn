"""Tests for learning summary 2,400-char safe trimming and FastAPI immediate question fallback."""
from __future__ import annotations

import asyncio
import json
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from AI.src.learning_summary_demo import DemoEvidence
from AI.src.learning_summary_openai import MAX_SUMMARY_INPUT_CHARS, _fit_evidence_to_budget
from AI.src.main import create_app
from src.api.schemas import (
    ClarificationAnswer,
    ClarificationQuestion,
    ClarityStatus,
    GoalClarifyRequest,
    GoalQuestionOption,
)
from src.config import Settings
from src.models.errors import (
    InvalidModelResponseError,
    ModelConfigurationError,
    ModelUnavailableError,
)
from src.models.jev_client import GoalAssessment
from src.models.llm_client import ClaudeGoalGenerationClient

KEY = "local-test-key-only-0123456789abcdef"
SUMMARY_HEADERS = {"Authorization": f"Bearer {KEY}"}


class _CapturingSummaryClient:
    def __init__(self) -> None:
        self.sent_payloads: list[str] = []
        self.messages = self

    def create(self, **kwargs):
        raw = kwargs["messages"][0]["content"]
        self.sent_payloads.append(raw)
        parsed = json.loads(raw)
        first = parsed["reviewEvidence"][0]
        second = parsed["reviewEvidence"][1]
        quote_1 = first["text"][:24].strip()
        quote_2 = second["text"][:24].strip()
        draft = {
            "keyConcepts": [
                {
                    "name": "개념01",
                    "briefExplanation": "첫 번째 학습 근거에서 확인한 핵심 개념 설명입니다.",
                    "sessionEvidence": "세션 중 첫 번째 근거 자료를 확인했습니다.",
                    "evidenceIds": [first["id"]],
                    "evidenceQuotes": [quote_1],
                },
                {
                    "name": "개념02",
                    "briefExplanation": "두 번째 학습 근거에서 확인한 핵심 개념 설명입니다.",
                    "sessionEvidence": "세션 중 두 번째 근거 자료를 확인했습니다.",
                    "evidenceIds": [second["id"]],
                    "evidenceQuotes": [quote_2],
                },
            ]
        }
        return SimpleNamespace(
            stop_reason="end_turn",
            content=[SimpleNamespace(type="text", text=json.dumps(draft, ensure_ascii=False))],
        )


def test_learning_summary_trims_long_observations_to_2400_and_succeeds():
    fake_client = _CapturingSummaryClient()
    app = create_app(api_key=KEY, classifier_factory=lambda: None, jev_goal_matcher_factory=lambda: None)
    app.state.learning_summary_client_factory = lambda: fake_client

    evidences = [
        {
            "concept": f"개념{i:02d}",
            "observation": f"개념{i:02d} 학습 내용으로 필터 체인과 토큰 검증 절차를 정리하고 있습니다. " + ("설명 " * 25),
            "label": "RELATED",
            "pageType": "DOCUMENTATION",
        }
        for i in range(1, 21)
    ]
    # Keep each observation at exactly 120 chars (the eligible_evidence ceiling).
    for item in evidences:
        item["observation"] = item["observation"][:120]

    with TestClient(app) as client:
        res = client.post(
            "/internal/v1/learning-summaries",
            json={
                "sessionId": "sess-long-obs",
                "goalSnapshot": "Spring Security JWT 인증 구현 학습하기",
                "recordConsent": True,
                "reviewEvidence": evidences,
            },
            headers=SUMMARY_HEADERS,
        )

    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "READY"
    assert len(fake_client.sent_payloads) == 1
    sent_raw = fake_client.sent_payloads[0]
    assert len(sent_raw) <= MAX_SUMMARY_INPUT_CHARS
    sent_items = json.loads(sent_raw)["reviewEvidence"]
    assert 2 <= len(sent_items) < 20
    assert body["acceptedCount"] == len(sent_items)
    assert "개념01" in body["summary"]["overview"]
    assert "살펴봤어요" in body["summary"]["overview"]


def test_learning_summary_trims_long_concepts_and_deduplicates():
    fake_client = _CapturingSummaryClient()
    app = create_app(api_key=KEY, classifier_factory=lambda: None, jev_goal_matcher_factory=lambda: None)
    app.state.learning_summary_client_factory = lambda: fake_client

    # 30 items including duplicates, each 100 chars (would exceed 2,400 chars for 20 unique items).
    unique_items = [
        {"concept": (f"개념{i:02d} 핵심 원리 " + "가" * 90)[:100]}
        for i in range(1, 21)
    ]
    evidences = unique_items[:10] + unique_items[:10] + unique_items[10:]

    with TestClient(app) as client:
        res = client.post(
            "/internal/v1/learning-summaries",
            json={
                "sessionId": "sess-long-concept",
                "goalSnapshot": "Spring Security JWT 인증 구현 학습하기",
                "recordConsent": True,
                "reviewEvidence": evidences,
            },
            headers=SUMMARY_HEADERS,
        )

    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "READY"
    sent_raw = fake_client.sent_payloads[0]
    assert len(sent_raw) <= MAX_SUMMARY_INPUT_CHARS
    sent_items = json.loads(sent_raw)["reviewEvidence"]
    assert 2 <= len(sent_items) < 20
    sent_texts = [item["text"] for item in sent_items]
    assert len(sent_texts) == len(set(sent_texts))
    assert body["acceptedCount"] == len(sent_items)


def test_fit_evidence_returns_none_when_fewer_than_two_items_fit():
    evidence = [
        DemoEvidence("개념01", "개념01 " + "가" * 100),
        DemoEvidence("개념02", "개념02 " + "나" * 100),
    ]
    assert _fit_evidence_to_budget("목표 테스트", evidence, max_chars=200) is None


@pytest.mark.asyncio
async def test_question_immediate_fallback_when_wait_disabled_for_all_failure_modes():
    settings = Settings(
        _env_file=None,
        anthropic_api_key="test-key-only",
        claude_question_parallelism=2,
        claude_question_deadline_seconds=10.0,
    )
    req = GoalClarifyRequest(requestId="req-fast-fb", goalText="코딩 공부하기", conversationTurn=0)

    # 1) ModelUnavailableError (429/5xx) -> immediate fallback without 10s sleep
    client_unavail = ClaudeGoalGenerationClient(settings, wait_for_fallback_deadline=False)

    async def _fail_unavail(_schema, _prompt, _language="Korean"):
        await asyncio.sleep(0.02)
        raise ModelUnavailableError("429 rate limit")

    client_unavail._generate = _fail_unavail
    started = time.monotonic()
    q1 = await client_unavail.generate_question(req, ClarityStatus.NEEDS_QUESTION)
    elapsed_1 = time.monotonic() - started
    await client_unavail.aclose()
    assert q1.id == "fallback-1"
    assert elapsed_1 < 0.5

    # 2) InvalidModelResponseError (schema/tone error) -> immediate fallback without 10s sleep
    client_schema = ClaudeGoalGenerationClient(settings, wait_for_fallback_deadline=False)

    async def _fail_schema(_schema, _prompt, _language="Korean"):
        await asyncio.sleep(0.02)
        raise InvalidModelResponseError("invalid tone")

    client_schema._generate = _fail_schema
    started = time.monotonic()
    q2 = await client_schema.generate_question(req, ClarityStatus.NEEDS_QUESTION)
    elapsed_2 = time.monotonic() - started
    await client_schema.aclose()
    assert q2.id == "fallback-1"
    assert elapsed_2 < 0.5

    # 3) Repeated question -> immediate fallback without 10s sleep
    prior_q = "어떤 언어로 공부하고 싶나요?"
    req_repeat = GoalClarifyRequest(
        requestId="req-repeat",
        goalText="코딩 공부하기",
        conversationTurn=1,
        previousAnswers=[ClarificationAnswer(question=prior_q, answer="파이썬")],
    )
    client_repeat = ClaudeGoalGenerationClient(settings, wait_for_fallback_deadline=False)

    async def _repeat_q(_schema, _prompt, _language="Korean"):
        await asyncio.sleep(0.02)
        return ClarificationQuestion(
            id="q-dup",
            text=prior_q,
            options=[
                GoalQuestionOption(id="opt1", label="개념 학습"),
                GoalQuestionOption(id="opt2", label="실습 구현"),
            ],
            allow_custom_answer=True,
        )

    client_repeat._generate = _repeat_q
    started = time.monotonic()
    q3 = await client_repeat.generate_question(req_repeat, ClarityStatus.NEEDS_QUESTION)
    elapsed_3 = time.monotonic() - started
    await client_repeat.aclose()
    assert q3.id == "fallback-2"
    assert q3.text != prior_q
    assert elapsed_3 < 0.5

    # 4) ModelConfigurationError must still propagate immediately
    client_cfg = ClaudeGoalGenerationClient(settings, wait_for_fallback_deadline=False)

    async def _fail_cfg(_schema, _prompt, _language="Korean"):
        raise ModelConfigurationError("invalid api key")

    client_cfg._generate = _fail_cfg
    with pytest.raises(ModelConfigurationError):
        await client_cfg.generate_question(req, ClarityStatus.NEEDS_QUESTION)
    await client_cfg.aclose()


def test_fastapi_goal_clarify_route_returns_fallback_immediately_without_10s_sleep(monkeypatch):
    from src.api import goal_routes

    settings = Settings(
        _env_file=None,
        typesafe_api_key="test-jev-key",
        anthropic_api_key="test-claude-key",
        claude_question_parallelism=2,
        claude_question_deadline_seconds=10.0,
    )
    monkeypatch.setattr(goal_routes, "get_settings", lambda: settings)

    class _StubJevClient:
        def __init__(self, _settings):
            pass

        async def assess_goal(self, _request):
            return GoalAssessment(
                is_usable_goal=0.85,
                has_multiple_main_goals=0.05,
                has_unclear_term=0.05,
                specificity_level=0.5,
                specificity_confidence=0.85,
            )

        async def aclose(self):
            return None

    async def _fast_fail_generate(self, _schema, _prompt, _language="Korean"):
        await asyncio.sleep(0.02)
        raise ModelUnavailableError("provider 429")

    monkeypatch.setattr(goal_routes, "TypeSafeJevClient", _StubJevClient)
    monkeypatch.setattr(ClaudeGoalGenerationClient, "_generate", _fast_fail_generate)

    app = create_app(api_key=KEY, classifier_factory=lambda: None, jev_goal_matcher_factory=lambda: None)
    with TestClient(app) as client:
        started = time.monotonic()
        res = client.post(
            "/internal/v1/goals/clarify",
            headers={"Authorization": f"Bearer {KEY}"},
            json={
                "requestId": "req-route-fast-fb",
                "goalText": "코딩 공부하기",
                "conversationTurn": 0,
            },
        )
        elapsed = time.monotonic() - started

    assert res.status_code == 200
    assert elapsed < 1.0
    data = res.json()["data"]
    assert data["clarityStatus"] == "NEEDS_QUESTION"
    assert data["question"]["id"] == "fallback-1"


def test_default_client_preserves_streamlit_fallback_deadline_wait():
    settings = Settings(_env_file=None, anthropic_api_key="test-key-only")
    client = ClaudeGoalGenerationClient(settings)
    assert client._wait_for_fallback_deadline is True
