"""Tests for shared HTTP client pooling in lifespan and learning-summary timeout guard."""
from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import httpx
import pytest
from fastapi.testclient import TestClient

from src.analysis.goal_analyzer import GoalAssessment, GeneratedResultVerification
from src.main import create_app
from src.models.fakes import FakeGoalGenerationClient, FakeJevClient
import src.api.goal_routes as goal_routes
import src.learning_summary_openai as summary_module
import src.models.llm_client as llm_client_module

KEY = "local-test-key-only-0123456789abcdef"
HEADERS = {"Authorization": f"Bearer {KEY}"}
CLEAR = GoalAssessment(0.95, 0.05, 0.05, 3, 0.95)
PASS = GeneratedResultVerification(0.95, 0.95, 0.95)


def _summary_payload() -> dict:
    return {
        "keyConcepts": [
            {
                "name": "React Query useMutation",
                "briefExplanation": "서버 상태를 바꾸는 비동기 요청을 실행하는 훅이에요.",
                "sessionEvidence": "onSuccess 콜백 흐름을 확인했어요.",
                "evidenceIds": ["e1"],
                "evidenceQuotes": [
                    "useMutation은 서버 데이터를 변경하는 비동기 요청을 실행하고 onSuccess 콜백을 제공합니다."
                ],
            },
            {
                "name": "queryKey 캐시 무효화",
                "briefExplanation": "지정한 키의 캐시를 stale 상태로 바꿔 다시 가져오게 해요.",
                "sessionEvidence": "invalidateQueries 호출 효과를 살펴봤어요.",
                "evidenceIds": ["e2"],
                "evidenceQuotes": [
                    "invalidateQueries를 호출하면 지정한 queryKey 캐시를 stale 상태로 표시해 재조회합니다."
                ],
            },
        ]
    }


def _summary_request() -> dict:
    return {
        "sessionId": "session-pool-1",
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
    }


def _fake_sync_anthropic(payload: dict):
    class FakeMessages:
        def create(self, **kwargs):
            return SimpleNamespace(
                stop_reason="end_turn",
                content=[SimpleNamespace(type="text", text=json.dumps(payload, ensure_ascii=False))],
            )

    return SimpleNamespace(messages=FakeMessages(), close=Mock())


def test_lifespan_pools_goal_and_summary_clients_across_requests_and_closes_on_shutdown():
    jev_created = 0
    claude_created = 0
    summary_created = 0

    jev = FakeJevClient([CLEAR, CLEAR], [PASS, PASS])
    jev.aclose = AsyncMock()

    claude = FakeGoalGenerationClient()
    claude.aclose = AsyncMock()

    summary_client = _fake_sync_anthropic(_summary_payload())

    def make_jev():
        nonlocal jev_created
        jev_created += 1
        return jev

    def make_claude():
        nonlocal claude_created
        claude_created += 1
        return claude

    def make_summary():
        nonlocal summary_created
        summary_created += 1
        return summary_client

    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: None,
        jev_goal_matcher_factory=lambda: None,
        goal_jev_client_factory=make_jev,
        goal_claude_client_factory=make_claude,
        learning_summary_client_factory=make_summary,
    )

    with TestClient(app) as client:
        for req_id in ("req-pool-1", "req-pool-2"):
            clarify_res = client.post(
                "/internal/v1/goals/clarify",
                headers=HEADERS,
                json={
                    "requestId": req_id,
                    "goalText": "React Query 캐싱 원리 학습",
                    "conversationTurn": 0,
                    "previousAnswers": [],
                },
            )
            assert clarify_res.status_code == 200

        profile_res = client.post(
            "/internal/v1/goals/profile",
            headers=HEADERS,
            json={"goalText": "React Query 캐싱 원리 학습", "locale": "ko-KR"},
        )
        assert profile_res.status_code == 200

        summary_res = client.post(
            "/internal/v1/learning-summaries",
            headers=HEADERS,
            json=_summary_request(),
        )
        assert summary_res.status_code == 200
        assert summary_res.json()["status"] == "READY"

        assert jev_created == 1
        assert claude_created == 1
        assert summary_created == 1
        assert jev.assess_calls == 2
        assert claude.profile_calls == 3
        jev.aclose.assert_not_awaited()
        claude.aclose.assert_not_awaited()
        summary_client.close.assert_not_called()

    jev.aclose.assert_awaited_once()
    claude.aclose.assert_awaited_once()
    summary_client.close.assert_called_once()


@pytest.mark.asyncio
async def test_goal_routes_fall_back_to_per_request_clients_when_lifespan_is_skipped(monkeypatch):
    jev = FakeJevClient([CLEAR], [PASS])
    jev.aclose = AsyncMock()
    claude = FakeGoalGenerationClient()
    claude.aclose = AsyncMock()

    make_jev = Mock(return_value=jev)
    make_claude = Mock(return_value=claude)
    monkeypatch.setattr(goal_routes, "TypeSafeJevClient", make_jev)
    monkeypatch.setattr(goal_routes, "ClaudeGoalGenerationClient", make_claude)
    monkeypatch.setattr(llm_client_module, "ClaudeGoalGenerationClient", make_claude)

    app = create_app(api_key=KEY, classifier_factory=lambda: None, jev_goal_matcher_factory=lambda: None)
    app.state.backend_api_key = KEY

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        clarify_res = await client.post(
            "/internal/v1/goals/clarify",
            headers=HEADERS,
            json={
                "requestId": "req-no-lifespan-1",
                "goalText": "React Query 캐싱 원리 학습",
                "conversationTurn": 0,
                "previousAnswers": [],
            },
        )
        assert clarify_res.status_code == 200
        profile_res = await client.post(
            "/internal/v1/goals/profile",
            headers=HEADERS,
            json={"goalText": "React Query 캐싱 원리 학습", "locale": "ko-KR"},
        )
        assert profile_res.status_code == 200

    assert make_jev.call_count == 1
    assert make_claude.call_count == 2
    jev.aclose.assert_awaited_once()
    assert claude.aclose.await_count == 2


def test_learning_summary_prefers_test_factory_over_shared_client():
    shared_client = _fake_sync_anthropic(_summary_payload())
    override_client = _fake_sync_anthropic(_summary_payload())
    shared_client.messages.create = Mock(side_effect=shared_client.messages.create)
    override_client.messages.create = Mock(side_effect=override_client.messages.create)

    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: None,
        jev_goal_matcher_factory=lambda: None,
        learning_summary_client_factory=lambda: shared_client,
    )
    with TestClient(app) as client:
        app.state.learning_summary_client_factory = lambda: override_client
        res = client.post("/internal/v1/learning-summaries", headers=HEADERS, json=_summary_request())

    assert res.status_code == 200
    assert res.json()["status"] == "READY"
    shared_client.messages.create.assert_not_called()
    override_client.messages.create.assert_called_once()


def test_learning_summary_route_timeout_returns_503_budget_exhausted_and_logs(caplog):
    def slow_create(**kwargs):
        time.sleep(0.25)
        return SimpleNamespace(stop_reason="end_turn", content=[])

    slow_client = SimpleNamespace(
        messages=SimpleNamespace(create=slow_create),
        close=Mock(),
    )
    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: None,
        jev_goal_matcher_factory=lambda: None,
        learning_summary_client_factory=lambda: slow_client,
        learning_summary_timeout_seconds=0.05,
    )
    with caplog.at_level(logging.WARNING):
        with TestClient(app) as client:
            res = client.post(
                "/internal/v1/learning-summaries",
                headers=HEADERS,
                json=_summary_request(),
            )

    assert res.status_code == 503
    assert res.json()["detail"] == "BUDGET_EXHAUSTED"
    assert any(
        "ai.call.fail" in record.getMessage() and "BUDGET_EXHAUSTED" in record.getMessage()
        for record in caplog.records
    )


def test_lifespan_starts_and_health_succeeds_without_api_keys(monkeypatch):
    from src.config import Settings

    monkeypatch.delenv("TYPESAFE_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("CLAUDE_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setattr("src.config.get_settings", lambda: Settings(_env_file=None))

    assert summary_module.build_summary_client() is None

    fake_classifier = SimpleNamespace(predict=lambda _: [{"label": "STUDY", "reasonCode": "OK", "rule": "ok"}])
    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: fake_classifier,
        jev_goal_matcher_factory=lambda: None,
    )
    with TestClient(app) as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ready"
        assert app.state.goal_jev_client is not None
        assert app.state.goal_claude_client is not None
        assert app.state.learning_summary_client is None


def test_learning_summary_recovers_after_timeout_without_poisoning_shared_client():
    lock = threading.Lock()
    calls = 0

    def sometimes_slow_create(**kwargs):
        nonlocal calls
        with lock:
            calls += 1
            current = calls
        if current == 1:
            time.sleep(0.20)
            return SimpleNamespace(stop_reason="end_turn", content=[])
        return SimpleNamespace(
            stop_reason="end_turn",
            content=[SimpleNamespace(type="text", text=json.dumps(_summary_payload(), ensure_ascii=False))],
        )

    shared_client = SimpleNamespace(
        messages=SimpleNamespace(create=sometimes_slow_create),
        close=Mock(),
    )
    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: None,
        jev_goal_matcher_factory=lambda: None,
        learning_summary_client_factory=lambda: shared_client,
        learning_summary_timeout_seconds=0.05,
    )

    with TestClient(app) as client:
        first_started = time.perf_counter()
        res_timeout = client.post(
            "/internal/v1/learning-summaries",
            headers=HEADERS,
            json=_summary_request(),
        )
        first_elapsed = time.perf_counter() - first_started

        assert res_timeout.status_code == 503
        assert res_timeout.json()["detail"] == "BUDGET_EXHAUSTED"
        assert first_elapsed < 0.18
        shared_client.close.assert_not_called()

        res_ok = client.post(
            "/internal/v1/learning-summaries",
            headers=HEADERS,
            json=_summary_request(),
        )
        assert res_ok.status_code == 200
        assert res_ok.json()["status"] == "READY"
        shared_client.close.assert_not_called()

    shared_client.close.assert_called_once()


@pytest.mark.asyncio
async def test_shared_clients_handle_concurrent_requests_safely():
    jev = FakeJevClient([CLEAR, CLEAR], [PASS, PASS])
    jev.aclose = AsyncMock()

    async def slow_assess(request):
        await asyncio.sleep(0.02)
        return CLEAR

    async def slow_verify(request, generated_result, result_kind):
        await asyncio.sleep(0.01)
        return PASS

    jev.assess_goal = slow_assess
    jev.verify_generated_result = slow_verify

    claude = FakeGoalGenerationClient()
    orig_profile = claude.generate_profile

    async def slow_profile(request):
        await asyncio.sleep(0.02)
        return await orig_profile(request)

    claude.generate_profile = slow_profile
    claude.aclose = AsyncMock()

    def concurrent_summary_create(**kwargs):
        time.sleep(0.02)
        return SimpleNamespace(
            stop_reason="end_turn",
            content=[SimpleNamespace(type="text", text=json.dumps(_summary_payload(), ensure_ascii=False))],
        )

    summary_client = SimpleNamespace(
        messages=SimpleNamespace(create=concurrent_summary_create),
        close=Mock(),
    )

    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: None,
        jev_goal_matcher_factory=lambda: None,
        goal_jev_client_factory=lambda: jev,
        goal_claude_client_factory=lambda: claude,
        learning_summary_client_factory=lambda: summary_client,
    )

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            responses = await asyncio.gather(
                client.post(
                    "/internal/v1/goals/clarify",
                    headers=HEADERS,
                    json={
                        "requestId": "conc-c1",
                        "goalText": "React Query 캐시 무효화 학습",
                        "conversationTurn": 0,
                        "previousAnswers": [],
                    },
                ),
                client.post(
                    "/internal/v1/goals/clarify",
                    headers=HEADERS,
                    json={
                        "requestId": "conc-c2",
                        "goalText": "TypeScript 제네릭 타입 학습",
                        "conversationTurn": 0,
                        "previousAnswers": [],
                    },
                ),
                client.post(
                    "/internal/v1/goals/profile",
                    headers=HEADERS,
                    json={"goalText": "React Query 캐시 무효화 학습", "locale": "ko-KR"},
                ),
                client.post(
                    "/internal/v1/goals/profile",
                    headers=HEADERS,
                    json={"goalText": "TypeScript 제네릭 타입 학습", "locale": "ko-KR"},
                ),
                client.post(
                    "/internal/v1/learning-summaries",
                    headers=HEADERS,
                    json=_summary_request(),
                ),
                client.post(
                    "/internal/v1/learning-summaries",
                    headers=HEADERS,
                    json=_summary_request(),
                ),
            )

        assert [r.status_code for r in responses] == [200, 200, 200, 200, 200, 200]
        assert responses[0].json()["data"]["interpretedGoal"] == "React Query 캐시 무효화 학습"
        assert responses[1].json()["data"]["interpretedGoal"] == "TypeScript 제네릭 타입 학습"
        assert responses[2].json()["goalProfile"]["mainTopic"] == "React Query 캐시 무효화 학습"
        assert responses[3].json()["goalProfile"]["mainTopic"] == "TypeScript 제네릭 타입 학습"
        assert responses[4].json()["status"] == "READY"
        assert responses[5].json()["status"] == "READY"
        jev.aclose.assert_not_awaited()
        claude.aclose.assert_not_awaited()
        summary_client.close.assert_not_called()

    jev.aclose.assert_awaited_once()
    claude.aclose.assert_awaited_once()
    summary_client.close.assert_called_once()


def test_learning_summary_uses_dedicated_executor_and_forwards_budget_timeout():
    captured: dict[str, object] = {}

    def inspect_create(**kwargs):
        captured["thread_name"] = threading.current_thread().name
        captured["timeout"] = kwargs.get("timeout")
        return SimpleNamespace(
            stop_reason="end_turn",
            content=[SimpleNamespace(type="text", text=json.dumps(_summary_payload(), ensure_ascii=False))],
        )

    client_stub = SimpleNamespace(
        messages=SimpleNamespace(create=inspect_create),
        close=Mock(),
    )
    app = create_app(
        api_key=KEY,
        classifier_factory=lambda: None,
        jev_goal_matcher_factory=lambda: None,
        learning_summary_client_factory=lambda: client_stub,
        learning_summary_timeout_seconds=1.25,
    )
    with TestClient(app) as client:
        res = client.post("/internal/v1/learning-summaries", headers=HEADERS, json=_summary_request())

    assert res.status_code == 200
    assert str(captured["thread_name"]).startswith("learning-summary")
    assert captured["timeout"].read == pytest.approx(1.25)
    assert captured["timeout"].connect == pytest.approx(1.25)
