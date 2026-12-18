"""Unit tests for OpenAI provider routing in goal assistance, profile, and learning summary."""
from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi.testclient import TestClient
from openai import APIConnectionError as OpenAIAPIConnectionError
from openai import AsyncOpenAI, AuthenticationError as OpenAIAuthenticationError, OpenAI

import src.learning_summary_openai as summary_module
from src.api.schemas import ClarityStatus, GoalClarifyRequest, GoalProfileDraft, GoalPurpose, ProfileSource, RecommendedGoal, RecommendedGoalDrafts
from src.config import Settings
from src.learning_summary_demo import DemoEvidence
from src.main import create_app
from src.models.errors import InvalidModelResponseError, ModelConfigurationError, ModelUnavailableError
from src.models.llm_client import ClaudeGoalGenerationClient

KEY = "local-test-key-only-0123456789abcdef"
HEADERS = {"Authorization": f"Bearer {KEY}"}


def test_openai_key_takes_precedence_in_auto_mode_and_configures_async_openai():
    settings = Settings(
        _env_file=None,
        openai_api_key="sk-openai-test-key",
        anthropic_api_key="sk-ant-old-exhausted-key",
        openai_model="gpt-4.1-mini",
    )
    client = ClaudeGoalGenerationClient(settings)
    assert client._provider == "openai"
    assert client._model == "gpt-4.1-mini"
    assert isinstance(client._client, AsyncOpenAI)
    assert "api.openai.com" in str(client._client.base_url)


@pytest.mark.asyncio
async def test_goal_client_uses_openai_chat_completions_parse_for_candidates_and_profile():
    settings = Settings(_env_file=None, openai_api_key="sk-openai-test-key")
    client = ClaudeGoalGenerationClient(settings, wait_for_fallback_deadline=False)

    candidate_parsed = RecommendedGoalDrafts(
        goals=[
            RecommendedGoal(id="g1", title="JavaScript Promise 비동기 원리 학습", reason="핵심 동작을 익혀요."),
            RecommendedGoal(id="g2", title="async/await 예외 처리 예제 구현", reason="실전 패턴을 연습해요."),
        ]
    )
    profile_parsed = GoalProfileDraft(
        originalText="JavaScript Promise 비동기 원리 학습",
        interpretedGoal="JavaScript Promise 비동기 원리 학습",
        mainTopic="JavaScript Promise",
        purpose=GoalPurpose.CONCEPT_LEARNING,
        coreTopics=["Promise 상태", "체이닝"],
        supportingTopics=["async/await"],
        expectedActivities=["MDN 공식 문서 읽기"],
        profileSource=ProfileSource.AI_ASSISTED,
    )

    parse_mock = AsyncMock(
        side_effect=[
            SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(parsed=candidate_parsed, refusal=None))]),
            SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(parsed=profile_parsed, refusal=None))]),
        ]
    )
    close_mock = AsyncMock()
    client._client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(parse=parse_mock)), close=close_mock)

    req = GoalClarifyRequest(requestId="r1", goalText="자바스크립트 공부", conversationTurn=0, previousAnswers=[])
    candidates = await client.generate_candidates(req, ClarityStatus.NEEDS_SELECTION)
    profile = await client.generate_profile(
        GoalClarifyRequest(requestId="r2", goalText="JavaScript Promise 비동기 원리 학습", conversationTurn=0, previousAnswers=[])
    )
    await client.aclose()

    assert len(candidates.goals) == 2
    assert profile.main_topic == "JavaScript Promise"
    assert parse_mock.await_count == 2
    first_call = parse_mock.await_args_list[0].kwargs
    assert first_call["model"] == "gpt-4.1-mini"
    assert first_call["response_format"] is RecommendedGoalDrafts
    assert first_call["messages"][0]["role"] == "system"
    close_mock.assert_awaited_once()


@pytest.mark.asyncio
async def test_openai_errors_map_to_configuration_unavailable_and_invalid():
    settings = Settings(_env_file=None, openai_api_key="sk-openai-test-key")
    client = ClaudeGoalGenerationClient(settings, wait_for_fallback_deadline=False)
    req = httpx.Request("POST", "https://api.openai.com/v1/chat/completions")

    auth_err = OpenAIAuthenticationError("bad key", response=httpx.Response(401, request=req), body=None)
    client._client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(parse=AsyncMock(side_effect=auth_err))))
    with pytest.raises(ModelConfigurationError):
        await client._generate(RecommendedGoal, "prompt")

    conn_err = OpenAIAPIConnectionError(request=req)
    client._client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(parse=AsyncMock(side_effect=conn_err))))
    with pytest.raises(ModelUnavailableError):
        await client._generate(RecommendedGoal, "prompt")

    refused = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(parsed=None, refusal="blocked"))])
    client._client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(parse=AsyncMock(return_value=refused))))
    with pytest.raises(InvalidModelResponseError):
        await client._generate(RecommendedGoal, "prompt")


def test_learning_summary_prefers_openai_and_returns_gpt_model_version(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-openai-test-key")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-old-key")

    built = summary_module.build_summary_client()
    assert isinstance(built, OpenAI)
    assert summary_module.resolve_summary_model(client=built) == "gpt-4.1-mini"

    parsed = summary_module.SummaryDraft.model_validate(
        {
            "overview": "useMutation과 invalidateQueries 개념을 살펴봤어요.",
            "keyConcepts": [
                {
                    "name": "useMutation",
                    "briefExplanation": "서버 데이터를 변경하는 비동기 요청을 실행하는 훅이에요.",
                    "sessionEvidence": "onSuccess 콜백 흐름을 확인했어요.",
                    "evidenceIds": ["e1"],
                    "evidenceQuotes": [
                        "useMutation은 서버 데이터를 변경하는 비동기 요청을 실행하고 onSuccess 콜백을 제공합니다."
                    ],
                },
                {
                    "name": "invalidateQueries",
                    "briefExplanation": "지정한 queryKey 캐시를 오래된 상태로 표시해 재조회하게 해요.",
                    "sessionEvidence": "캐시 무효화 동작을 살펴봤어요.",
                    "evidenceIds": ["e2"],
                    "evidenceQuotes": [
                        "invalidateQueries를 호출하면 지정한 queryKey 캐시를 stale 상태로 표시해 재조회합니다."
                    ],
                },
            ],
            "nextStartPrompt": "다음에는 invalidateQueries로 목록 갱신 예제부터 이어가세요.",
        }
    )
    fake_openai = SimpleNamespace(
        chat=SimpleNamespace(
            completions=SimpleNamespace(
                parse=lambda **kwargs: SimpleNamespace(
                    choices=[SimpleNamespace(finish_reason="stop", message=SimpleNamespace(parsed=parsed, refusal=None, content=json.dumps(parsed.model_dump())))]
                )
            )
        ),
        close=lambda: None,
    )

    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: None,
        jev_goal_matcher_factory=lambda: None,
        learning_summary_client_factory=lambda: fake_openai,
    )
    with TestClient(app) as client:
        res = client.post(
            "/internal/v1/learning-summaries",
            headers=HEADERS,
            json={
                "sessionId": "s-openai-1",
                "goalSnapshot": "React Query 캐시 무효화 구현",
                "recordConsent": True,
                "reviewEvidence": [
                    {
                        "concept": "useMutation",
                        "observation": "useMutation은 서버 데이터를 변경하는 비동기 요청을 실행하고 onSuccess 콜백을 제공합니다.",
                        "label": "RELATED",
                        "pageType": "DOCUMENTATION",
                    },
                    {
                        "concept": "invalidateQueries",
                        "observation": "invalidateQueries를 호출하면 지정한 queryKey 캐시를 stale 상태로 표시해 재조회합니다.",
                        "label": "RELATED",
                        "pageType": "DOCUMENTATION",
                    },
                ],
            },
        )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "READY"
    assert body["modelVersion"] == "gpt-4.1-mini"
    assert len(body["summary"]["keyConcepts"]) == 2


def _openai_completion_json(*, finish_reason: str, content: str | None = '{"id":"g1"}') -> bytes:
    return json.dumps(
        {
            "id": "chatcmpl-test",
            "object": "chat.completion",
            "created": 1700000000,
            "model": "gpt-4.1-mini",
            "choices": [
                {
                    "index": 0,
                    "finish_reason": finish_reason,
                    "message": {
                        "role": "assistant",
                        "content": content,
                    },
                }
            ],
        }
    ).encode()


@pytest.mark.asyncio
@pytest.mark.parametrize("finish_reason", ["length", "content_filter"])
async def test_real_async_openai_finish_reason_errors_retry_once_and_raise_invalid_response(finish_reason):
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(200, content=_openai_completion_json(finish_reason=finish_reason))

    settings = Settings(_env_file=None, openai_api_key="sk-openai-test-key", goal_assistance_max_retries=0)
    client = ClaudeGoalGenerationClient(settings, wait_for_fallback_deadline=False)
    client._client = AsyncOpenAI(
        api_key="sk-openai-test-key",
        max_retries=0,
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    with pytest.raises(InvalidModelResponseError):
        await client._generate(RecommendedGoal, "prompt")
    await client.aclose()
    assert calls == 2


@pytest.mark.parametrize(
    ("finish_reason", "expected_error"),
    [("length", "INVALID_FORMAT"), ("content_filter", "NO_DRAFT")],
)
def test_real_sync_openai_finish_reason_errors_map_to_invalid_format_or_no_draft(finish_reason, expected_error):
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=_openai_completion_json(finish_reason=finish_reason))

    sync_client = OpenAI(
        api_key="sk-openai-test-key",
        max_retries=0,
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    outcome = summary_module.generate_synthetic_evidence_summary(
        "React Query 캐시 무효화 구현",
        [
            DemoEvidence(
                concept="useMutation",
                observation="useMutation은 서버 데이터를 변경하는 비동기 요청을 실행하고 onSuccess 콜백을 제공합니다.",
                label="RELATED",
                page_type="DOCUMENTATION",
            ),
            DemoEvidence(
                concept="invalidateQueries",
                observation="invalidateQueries를 호출하면 지정한 queryKey 캐시를 stale 상태로 표시해 재조회합니다.",
                label="RELATED",
                page_type="DOCUMENTATION",
            ),
        ],
        client=sync_client,
    )
    sync_client.close()
    assert outcome.status == "FAILED"
    assert expected_error in outcome.failure_codes
