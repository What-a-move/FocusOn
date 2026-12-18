"""Tests for 5-second analysis budget, JEV retry guard, E5 optimizations, concurrency, and observability."""
from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path
import time
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from AI.src.config import Settings
from AI.src.main import create_app
from AI.src.models.errors import ModelUnavailableError
from AI.src.models.screen_activity.activity import model_result
from AI.src.models.screen_activity.goal_match import (
    QUERY_EMBED_CACHE_MAX,
    _embed_queries_cached,
)
from AI.src.models.screen_activity.jev_goal_matcher import (
    JevGoalMatchResult,
    TypeSafeJevGoalMatcher,
)
from AI.src.api.reception import AnalysisReception
from AI.src.api.relevance_contract import adapt_screen_request
from AI.src.api.routes import run_analysis_async
from AI.src.preprocessing.models import ExtractionStatus
from typesafe_sdk import TypeSafeError

KEY = "local-test-key-only-0123456789abcdef"
PATH = "/internal/v1/analysis-runs"
HEADERS = {"Authorization": f"Bearer {KEY}", "X-Trace-Id": "trace-budget-test-0001"}
LONG_BODY = (
    "JWT 서명을 검증하고 토큰의 만료 시간을 확인합니다. 서버는 공개 키로 서명을 확인한 뒤 "
    "발급자와 대상 클레임을 비교하고, 만료된 토큰은 거부하여 다시 로그인하도록 안내합니다."
)


def _task_vector(similarity: float) -> np.ndarray:
    return np.array([similarity, np.sqrt(max(0.0, 1.0 - similarity * similarity)), 0.0])


def _sample_payload(*, title: str = "Spring Security JWT Guide", text: str = LONG_BODY) -> dict:
    payload = json.loads((Path(__file__).parents[1] / "examples/analysis-reception.json").read_text())
    payload["request"]["contentSource"] = payload["context"]["contentSource"] = "CHROME_DOM"
    payload["request"]["metadata"]["pageTitle"] = title
    payload["request"]["contentPayload"] = {"text": text}
    return payload


def _adapt_payload(payload: dict):
    envelope = AnalysisReception.parse_safe(payload)
    content = adapt_screen_request(
        envelope.request,
        envelope.goal,
        envelope.context,
        extraction_status=envelope.extraction_status,
        ocr=envelope.ocr,
    )
    goals = envelope.request.goals or (envelope.goal,)
    return content, goals


class StubClassifier:
    def __init__(
        self,
        *,
        scores=(0.9, 0.05, 0.05),
        body_scores=None,
        similarities: dict[str, float] | None = None,
        predict_delay: float = 0.0,
        embed_delay: float = 0.0,
    ):
        self.scores = scores
        self.body_scores = body_scores
        self.similarities = similarities or {}
        self.predict_delay = predict_delay
        self.embed_delay = embed_delay
        self.encoder = self
        self.predict_calls: list[dict] = []
        self.embed_calls: list[tuple[str, tuple[str, ...]]] = []

    def predict(self, payloads):
        if self.predict_delay > 0:
            time.sleep(self.predict_delay)
        self.predict_calls.extend(payloads)
        results = []
        for item in payloads:
            if "metadata" not in item and self.body_scores is not None:
                results.append(model_result(self.body_scores))
            else:
                results.append(model_result(self.scores))
        return results

    def embed(self, texts, *, role="passage"):
        if self.embed_delay > 0:
            time.sleep(self.embed_delay)
        terms = tuple(texts)
        self.embed_calls.append((role, terms))
        if role == "query":
            return {term: _task_vector(self.similarities.get(term, 0.9)) for term in terms}
        return {term: np.array([1.0, 0.0, 0.0]) for term in terms}


class StubJev:
    def __init__(
        self,
        *,
        scores: dict[str, float] | None = None,
        different_study_topic: float = 0.1,
        delay: float = 0.0,
        error: Exception | None = None,
    ):
        self.scores = scores or {}
        self.different_study_topic = different_study_topic
        self.delay = delay
        self.error = error
        self.calls = 0

    async def judge(self, *, title, body, content_source, goals):
        self.calls += 1
        if self.delay > 0:
            await asyncio.sleep(self.delay)
        if self.error is not None:
            raise self.error
        return JevGoalMatchResult(
            goal_scores={g.goal_id: self.scores.get(g.goal_id, 0.9) for g in goals},
            different_study_topic=self.different_study_topic,
        )

    async def aclose(self):
        return None


def _parse_json_logs(caplog, logger_name: str = "AI.src.api.routes") -> list[dict]:
    parsed: list[dict] = []
    for record in caplog.records:
        if record.name != logger_name:
            continue
        try:
            data = json.loads(record.getMessage())
        except ValueError:
            continue
        if isinstance(data, dict):
            parsed.append(data)
    return parsed


def test_stage1_inference_timeout_returns_uncertain_within_budget(caplog):
    payload = _sample_payload()
    classifier = StubClassifier(predict_delay=0.6)
    jev = StubJev()

    with caplog.at_level(logging.INFO, logger="AI.src.api.routes"):
        with TestClient(
            create_app(
                api_key=KEY,
                classifier_factory=lambda: classifier,
                jev_goal_matcher_factory=lambda: jev,
                analysis_total_budget_seconds=0.25,
            )
        ) as client:
            started = time.monotonic()
            response = client.post(PATH, json=payload, headers=HEADERS)
            elapsed = time.monotonic() - started

    assert response.status_code == 200
    assert elapsed < 0.55
    body = response.json()
    assert body["decision"] == "UNCERTAIN"
    assert body["reasonCode"] == "ANALYSIS_UNAVAILABLE"
    assert body["matchedGoalId"] is None
    assert body["matchStatus"] is None
    assert body["reviewEvidence"] == []
    assert jev.calls == 0

    logs = _parse_json_logs(caplog)
    fail_logs = [entry for entry in logs if entry.get("event") == "ai.call.fail"]
    assert fail_logs
    last = fail_logs[-1]
    assert last["traceId"] == "trace-budget-test-0001"
    assert last["timedOut"] is True
    assert last["stage2Ms"] == 0.0
    assert last["stage1Ms"] > 0


def test_stage1_lock_timeout_returns_uncertain_without_leaking_lock():
    async def scenario():
        payload = _sample_payload()
        content, goals = _adapt_payload(payload)
        classifier = StubClassifier()
        lock = asyncio.Lock()

        async def hold_lock():
            async with lock:
                await asyncio.sleep(0.45)

        holder = asyncio.create_task(hold_lock())
        await asyncio.sleep(0.02)

        started = time.monotonic()
        result = await run_analysis_async(
            content,
            classifier,
            goals,
            jev_matcher=StubJev(),
            activity_lock=lock,
            trace_id="trace-lock-timeout-01",
            budget_seconds=0.18,
        )
        elapsed = time.monotonic() - started
        await holder
        return result, elapsed, lock.locked()

    result, elapsed, still_locked = asyncio.run(scenario())
    assert elapsed < 0.35
    assert result.decision == "UNCERTAIN"
    assert result.reason_code == "ANALYSIS_UNAVAILABLE"
    assert still_locked is False


def test_stage2_slow_jev_timeout_returns_uncertain_unavailable_with_decision_log(caplog):
    payload = _sample_payload()
    classifier = StubClassifier(scores=(0.95, 0.03, 0.02))
    jev = StubJev(delay=1.0)

    with caplog.at_level(logging.INFO, logger="AI.src.api.routes"):
        with TestClient(
            create_app(
                api_key=KEY,
                classifier_factory=lambda: classifier,
                jev_goal_matcher_factory=lambda: jev,
                analysis_total_budget_seconds=0.35,
            )
        ) as client:
            started = time.monotonic()
            response = client.post(PATH, json=payload, headers=HEADERS)
            elapsed = time.monotonic() - started

    assert response.status_code == 200
    assert elapsed < 0.65
    body = response.json()
    assert body["decision"] == "UNCERTAIN"
    assert body["reasonCode"] == "ANALYSIS_UNAVAILABLE"
    assert body["matchedGoalId"] is None
    assert body["matchStatus"] is None
    assert body["reviewEvidence"] == []

    logs = _parse_json_logs(caplog)
    fail_logs = [entry for entry in logs if entry.get("event") == "ai.call.fail"]
    assert fail_logs
    last = fail_logs[-1]
    assert last["traceId"] == "trace-budget-test-0001"
    assert last["timedOut"] is True
    assert last["stage2Ms"] > 0
    assert last["contentSource"] == "CHROME_DOM"
    assert last["modelLabel"] == "STUDY"
    assert last["jevState"] == "FAILED"
    assert last["rule"] == "goal_match_failed"
    assert last["decision"] == "UNCERTAIN"
    assert last["reasonCode"] == "ANALYSIS_UNAVAILABLE"
    assert last["matchStatus"] is None


def test_stage2_slow_e5_timeout_returns_uncertain_unavailable():
    payload = _sample_payload()
    classifier = StubClassifier(scores=(0.95, 0.03, 0.02), embed_delay=0.7)
    jev = StubJev(delay=0.01)

    with TestClient(
        create_app(
            api_key=KEY,
            classifier_factory=lambda: classifier,
            jev_goal_matcher_factory=lambda: jev,
            analysis_total_budget_seconds=0.30,
        )
    ) as client:
        started = time.monotonic()
        response = client.post(PATH, json=payload, headers=HEADERS)
        elapsed = time.monotonic() - started

    assert response.status_code == 200
    assert elapsed < 0.60
    body = response.json()
    assert body["decision"] == "UNCERTAIN"
    assert body["reasonCode"] == "ANALYSIS_UNAVAILABLE"
    assert body["matchedGoalId"] is None
    assert body["matchStatus"] is None
    assert body["reviewEvidence"] == []


def test_jev_retry_allowed_only_when_remaining_budget_meets_threshold():
    settings = Settings(typesafe_api_key="test-key-for-unit-only")
    goal = SimpleNamespace(goal_id="goal-1", text="Spring Security JWT 인증 구현")

    class _FlakySdkClient:
        def __init__(self, *, fail_times: int, delay: float = 0.0):
            self.fail_times = fail_times
            self.delay = delay
            self.calls = 0

        async def system_one(self, *, state, questions):
            self.calls += 1
            if self.delay > 0:
                await asyncio.sleep(self.delay)
            if self.calls <= self.fail_times:
                raise TypeSafeError("temporary error")
            return SimpleNamespace(
                answers={
                    "match_goal-1": SimpleNamespace(noul=0.91),
                    "is_different_study_topic": SimpleNamespace(noul=0.05),
                }
            )

    # Case A: Enough remaining budget (>= 0.8s) -> retries once and succeeds.
    matcher_ok = TypeSafeJevGoalMatcher(settings, timeout_seconds=1.5, max_retries=1, min_retry_remaining_seconds=0.8)
    client_ok = _FlakySdkClient(fail_times=1, delay=0.02)
    matcher_ok._client = client_ok
    result = asyncio.run(
        matcher_ok.judge(
            title="JWT Guide",
            body=LONG_BODY,
            content_source="CHROME_DOM",
            goals=[goal],
            budget_seconds=1.5,
        )
    )
    assert client_ok.calls == 2
    assert result.goal_scores["goal-1"] == pytest.approx(0.91)

    # Case B: Remaining budget < 0.8s after 1st failure -> skips retry immediately.
    matcher_skip = TypeSafeJevGoalMatcher(settings, timeout_seconds=1.5, max_retries=1, min_retry_remaining_seconds=0.8)
    client_skip = _FlakySdkClient(fail_times=1, delay=0.02)
    matcher_skip._client = client_skip
    with pytest.raises(ModelUnavailableError):
        asyncio.run(
            matcher_skip.judge(
                title="JWT Guide",
                body=LONG_BODY,
                content_source="CHROME_DOM",
                goals=[goal],
                budget_seconds=0.7,
            )
        )
    assert client_skip.calls == 1

    # Case C: First attempt times out, leaving < 0.8s -> skips retry immediately.
    matcher_timeout = TypeSafeJevGoalMatcher(settings, timeout_seconds=0.35, max_retries=1, min_retry_remaining_seconds=0.8)
    client_timeout = _FlakySdkClient(fail_times=0, delay=0.5)
    matcher_timeout._client = client_timeout
    with pytest.raises(ModelUnavailableError):
        asyncio.run(
            matcher_timeout.judge(
                title="JWT Guide",
                body=LONG_BODY,
                content_source="CHROME_DOM",
                goals=[goal],
                budget_seconds=0.9,
            )
        )
    assert client_timeout.calls == 1


def test_lazy_body_is_study_skipped_on_matched_and_non_far_and_runs_only_on_far():
    payload = _sample_payload()
    goal_id = payload["goal"]["goalId"]

    # 1) MATCHED: predict called once (Stage 1 only)
    matched_classifier = StubClassifier(scores=(0.95, 0.03, 0.02), similarities={payload["goal"]["text"]: 0.92})
    matched_jev = StubJev(scores={goal_id: 0.92}, different_study_topic=0.05)
    with TestClient(
        create_app(
            api_key=KEY,
            classifier_factory=lambda: matched_classifier,
            jev_goal_matcher_factory=lambda: matched_jev,
        )
    ) as client:
        res = client.post(PATH, json=payload, headers=HEADERS)
    assert res.status_code == 200
    assert res.json()["matchStatus"] == "MATCHED"
    assert res.json()["matchedGoalId"] == goal_id
    assert len(matched_classifier.predict_calls) == 1

    # 2) Non-FAR weak evidence: predict called once (Stage 1 only) -> UNCERTAIN (#497)
    not_enough_classifier = StubClassifier(scores=(0.95, 0.03, 0.02))
    not_enough_jev = StubJev(scores={goal_id: 0.30}, different_study_topic=0.20)
    with TestClient(
        create_app(
            api_key=KEY,
            classifier_factory=lambda: not_enough_classifier,
            jev_goal_matcher_factory=lambda: not_enough_jev,
        )
    ) as client:
        res = client.post(PATH, json=payload, headers=HEADERS)
    assert res.status_code == 200
    assert res.json()["decision"] == "UNCERTAIN"
    assert res.json()["reasonCode"] == "INSUFFICIENT_CONTEXT"
    assert res.json()["matchStatus"] is None
    assert len(not_enough_classifier.predict_calls) == 1

    # 3) FAR candidate + body STUDY: predict called twice -> RELATED / FAR
    far_classifier = StubClassifier(scores=(0.95, 0.03, 0.02), body_scores=(0.90, 0.05, 0.05))
    far_jev = StubJev(scores={goal_id: 0.10}, different_study_topic=0.92)
    with TestClient(
        create_app(
            api_key=KEY,
            classifier_factory=lambda: far_classifier,
            jev_goal_matcher_factory=lambda: far_jev,
        )
    ) as client:
        res = client.post(PATH, json=payload, headers=HEADERS)
    assert res.status_code == 200
    assert res.json()["decision"] == "RELATED"
    assert res.json()["matchStatus"] == "FAR"
    assert len(far_classifier.predict_calls) == 2

    # 4) FAR candidate + body OFF_TASK: predict called twice -> UNCERTAIN (#497)
    far_non_study_classifier = StubClassifier(scores=(0.95, 0.03, 0.02), body_scores=(0.05, 0.90, 0.05))
    with TestClient(
        create_app(
            api_key=KEY,
            classifier_factory=lambda: far_non_study_classifier,
            jev_goal_matcher_factory=lambda: StubJev(scores={goal_id: 0.10}, different_study_topic=0.92),
        )
    ) as client:
        res = client.post(PATH, json=payload, headers=HEADERS)
    assert res.status_code == 200
    assert res.json()["decision"] == "UNCERTAIN"
    assert res.json()["reasonCode"] == "INSUFFICIENT_CONTEXT"
    assert res.json()["matchStatus"] is None
    assert len(far_non_study_classifier.predict_calls) == 2


def test_query_embedding_lru_cache_hits_and_handles_capacity_boundary():
    payload = _sample_payload()
    goal_id = payload["goal"]["goalId"]
    classifier = StubClassifier(scores=(0.95, 0.03, 0.02))
    jev = StubJev(scores={goal_id: 0.92}, different_study_topic=0.05)

    with TestClient(
        create_app(
            api_key=KEY,
            classifier_factory=lambda: classifier,
            jev_goal_matcher_factory=lambda: jev,
        )
    ) as client:
        r1 = client.post(PATH, json=payload, headers=HEADERS)
        payload["request"]["sequence"] = payload["context"]["sequence"] = 2
        r2 = client.post(PATH, json=payload, headers=HEADERS)

    assert r1.status_code == 200 and r2.status_code == 200
    query_calls = [terms for role, terms in classifier.embed_calls if role == "query"]
    assert len(query_calls) == 1

    # Capacity boundary: requesting oldest cached term together with a brand-new term must not KeyError.
    encoder = StubClassifier()
    initial_terms = tuple(f"term-{i}" for i in range(QUERY_EMBED_CACHE_MAX))
    _embed_queries_cached(encoder, initial_terms)
    mixed = _embed_queries_cached(encoder, ("term-0", "term-new"))
    assert set(mixed.keys()) == {"term-0", "term-new"}
    query_batches = [terms for role, terms in encoder.embed_calls if role == "query"]
    assert query_batches[-1] == ("term-new",)


def test_concurrent_slow_stage2_does_not_block_unrelated_request():
    async def scenario():
        related_payload = _sample_payload(title="Spring Security JWT Guide", text=LONG_BODY)
        unrelated_payload = _sample_payload(title="Game Highlights", text="오늘 게임 방송 하이라이트와 경기 결과를 시청합니다. " * 3)
        related_content, goals = _adapt_payload(related_payload)
        unrelated_content, _ = _adapt_payload(unrelated_payload)

        class _RoutingClassifier(StubClassifier):
            def predict(self, payloads):
                results = []
                for item in payloads:
                    title = item.get("metadata", {}).get("pageTitle", "")
                    if "Game" in title:
                        results.append(model_result((0.05, 0.90, 0.05)))
                    else:
                        results.append(model_result((0.95, 0.03, 0.02)))
                return results

        classifier = _RoutingClassifier()
        slow_jev = StubJev(delay=0.9)
        lock = asyncio.Lock()

        async def run_related():
            return await run_analysis_async(
                related_content,
                classifier,
                goals,
                jev_matcher=slow_jev,
                activity_lock=lock,
                trace_id="trace-conc-related-01",
                budget_seconds=2.5,
            )

        async def run_unrelated():
            await asyncio.sleep(0.05)
            started = time.monotonic()
            resp = await run_analysis_async(
                unrelated_content,
                classifier,
                goals,
                jev_matcher=slow_jev,
                activity_lock=lock,
                trace_id="trace-conc-unrelated-01",
                budget_seconds=2.5,
            )
            return resp, time.monotonic() - started

        related_res, (unrelated_res, unrelated_elapsed) = await asyncio.gather(
            run_related(),
            run_unrelated(),
        )
        return related_res, unrelated_res, unrelated_elapsed

    related_res, unrelated_res, unrelated_elapsed = asyncio.run(scenario())
    assert related_res.decision == "RELATED"
    assert related_res.match_status == "MATCHED"
    assert unrelated_res.decision == "UNRELATED"
    assert unrelated_elapsed < 0.35


def test_health_exposes_commit_sha_for_200_and_503(monkeypatch):
    monkeypatch.setenv("APP_COMMIT_SHA", "abc1234")
    with TestClient(create_app(api_key=KEY, classifier_factory=lambda: StubClassifier())) as client:
        ok = client.get("/health")
    assert ok.status_code == 200
    assert ok.json()["commitSha"] == "abc1234"

    def _boom():
        raise RuntimeError("model missing")

    with TestClient(create_app(api_key=KEY, classifier_factory=_boom)) as client:
        fail = client.get("/health")
    assert fail.status_code == 503
    assert fail.json()["commitSha"] == "abc1234"

    # Without APP_COMMIT_SHA, resolves short git commit hash in this repository.
    monkeypatch.delenv("APP_COMMIT_SHA", raising=False)
    with TestClient(create_app(api_key=KEY, classifier_factory=lambda: StubClassifier())) as client:
        git_ok = client.get("/health")
    assert git_ok.status_code == 200
    assert isinstance(git_ok.json()["commitSha"], str)
    assert len(git_ok.json()["commitSha"]) >= 7


def test_analysis_logs_record_stage_timings_and_never_leak_raw_content(caplog):
    secret_title = "SECRET_TITLE_XYZ_987"
    secret_body = (
        "SECRET_BODY_TOKEN_654 JWT 서명을 검증하고 토큰의 만료 시간을 확인합니다. "
        "서버는 공개 키로 서명을 확인한 뒤 발급자와 대상 클레임을 비교하고 만료된 토큰은 거부합니다."
    )
    payload = _sample_payload(title=secret_title, text=secret_body)
    goal_text = payload["goal"]["text"]
    classifier = StubClassifier(scores=(0.95, 0.03, 0.02))
    jev = StubJev(scores={payload["goal"]["goalId"]: 0.92})

    with caplog.at_level(logging.INFO, logger="AI.src.api.routes"):
        with TestClient(
            create_app(
                api_key=KEY,
                classifier_factory=lambda: classifier,
                jev_goal_matcher_factory=lambda: jev,
            )
        ) as client:
            res = client.post(PATH, json=payload, headers=HEADERS)

    assert res.status_code == 200
    logs = _parse_json_logs(caplog)
    ok_logs = [entry for entry in logs if entry.get("event") == "ai.call.ok"]
    assert ok_logs
    last = ok_logs[-1]
    assert last["traceId"] == "trace-budget-test-0001"
    assert last["timedOut"] is False
    assert isinstance(last["durMs"], (int, float))
    assert isinstance(last["stage1Ms"], (int, float))
    assert isinstance(last["stage2Ms"], (int, float))
    assert last["contentSource"] == "CHROME_DOM"
    assert last["modelTop1"] == "STUDY"
    assert last["rule"] == "goal_matched"
    assert last["decision"] == "RELATED"
    assert last["reasonCode"] == "SEMANTIC_GOAL_MATCH"
    assert last["matchStatus"] == "MATCHED"
    assert last["jevState"] == "OK"

    raw_log_text = "\n".join(record.getMessage() for record in caplog.records)
    assert secret_title not in raw_log_text
    assert "SECRET_BODY_TOKEN_654" not in raw_log_text
    assert goal_text not in raw_log_text


def test_production_typesafe_jev_matcher_timeout_logs_timed_out_and_analysis_timeout(caplog):
    payload = _sample_payload()
    classifier = StubClassifier(scores=(0.95, 0.03, 0.02))
    settings = Settings(typesafe_api_key="test-key-for-unit-only")
    matcher = TypeSafeJevGoalMatcher(
        settings,
        timeout_seconds=0.35,
        max_retries=1,
        min_retry_remaining_seconds=0.8,
    )

    class _SlowSdkClient:
        def __init__(self):
            self.calls = 0

        async def system_one(self, *, state, questions):
            self.calls += 1
            await asyncio.sleep(1.5)

        async def aclose(self):
            return None

    slow_sdk = _SlowSdkClient()
    matcher._client = slow_sdk

    with caplog.at_level(logging.INFO, logger="AI.src.api.routes"):
        with TestClient(
            create_app(
                api_key=KEY,
                classifier_factory=lambda: classifier,
                jev_goal_matcher_factory=lambda: matcher,
                analysis_total_budget_seconds=1.0,
            )
        ) as client:
            started = time.monotonic()
            response = client.post(PATH, json=payload, headers=HEADERS)
            elapsed = time.monotonic() - started

    assert response.status_code == 200
    assert slow_sdk.calls == 1
    assert elapsed < 0.75
    body = response.json()
    assert body["decision"] == "UNCERTAIN"
    assert body["reasonCode"] == "ANALYSIS_UNAVAILABLE"
    assert body["matchedGoalId"] is None
    assert body["matchStatus"] is None

    logs = _parse_json_logs(caplog)
    fail_logs = [entry for entry in logs if entry.get("event") == "ai.call.fail"]
    assert fail_logs
    last = fail_logs[-1]
    assert last["error_code"] == "ANALYSIS_TIMEOUT"
    assert last["timedOut"] is True
    assert last["jevState"] == "FAILED"
    assert last["rule"] == "goal_match_failed"
    assert last["decision"] == "UNCERTAIN"
    assert last["reasonCode"] == "ANALYSIS_UNAVAILABLE"
    assert last["stage2Ms"] >= 300


def test_review_evidence_timeout_preserves_related_matched_and_logs_timed_out(monkeypatch, caplog):
    from AI.src.api import routes as routes_mod

    payload = _sample_payload()
    goal_id = payload["goal"]["goalId"]
    classifier = StubClassifier(scores=(0.95, 0.03, 0.02))
    jev = StubJev(scores={goal_id: 0.92}, different_study_topic=0.05)

    def _slow_review_evidence(*args, **kwargs):
        time.sleep(0.6)
        return []

    monkeypatch.setattr(routes_mod, "_extract_review_evidence", _slow_review_evidence)

    with caplog.at_level(logging.INFO, logger="AI.src.api.routes"):
        with TestClient(
            create_app(
                api_key=KEY,
                classifier_factory=lambda: classifier,
                jev_goal_matcher_factory=lambda: jev,
                analysis_total_budget_seconds=0.25,
            )
        ) as client:
            started = time.monotonic()
            response = client.post(PATH, json=payload, headers=HEADERS)
            elapsed = time.monotonic() - started

    assert response.status_code == 200
    assert elapsed < 0.55
    body = response.json()
    assert body["decision"] == "RELATED"
    assert body["reasonCode"] == "SEMANTIC_GOAL_MATCH"
    assert body["matchedGoalId"] == goal_id
    assert body["matchStatus"] == "MATCHED"
    assert body["reviewEvidence"] == []

    logs = _parse_json_logs(caplog)
    fail_logs = [entry for entry in logs if entry.get("event") == "ai.call.fail"]
    assert fail_logs
    last = fail_logs[-1]
    assert last["error_code"] == "ANALYSIS_TIMEOUT"
    assert last["timedOut"] is True
    assert last["decision"] == "RELATED"
    assert last["matchStatus"] == "MATCHED"
    assert last["matchedGoalId"] == goal_id


def test_timed_out_inference_keeps_activity_lock_until_worker_finishes():
    async def scenario():
        payload = _sample_payload()
        content, goals = _adapt_payload(payload)
        lock = asyncio.Lock()
        active_workers = 0
        max_concurrent_workers = 0

        class _TrackingClassifier(StubClassifier):
            def predict(self, payloads):
                nonlocal active_workers, max_concurrent_workers
                active_workers += 1
                max_concurrent_workers = max(max_concurrent_workers, active_workers)
                try:
                    time.sleep(0.35)
                    return [model_result((0.05, 0.90, 0.05)) for _ in payloads]
                finally:
                    active_workers -= 1

        classifier = _TrackingClassifier()
        started = time.monotonic()
        first = await run_analysis_async(
            content,
            classifier,
            goals,
            jev_matcher=StubJev(),
            activity_lock=lock,
            trace_id="trace-serialize-1",
            budget_seconds=0.12,
        )
        first_elapsed = time.monotonic() - started
        locked_right_after_timeout = lock.locked()

        # Second request arriving immediately must serialize behind the still-running worker.
        second = await run_analysis_async(
            content,
            classifier,
            goals,
            jev_matcher=StubJev(),
            activity_lock=lock,
            trace_id="trace-serialize-2",
            budget_seconds=1.5,
        )
        return first, first_elapsed, locked_right_after_timeout, second, max_concurrent_workers, lock.locked()

    first, first_elapsed, locked_after, second, max_conc, still_locked = asyncio.run(scenario())
    assert first.decision == "UNCERTAIN"
    assert first.reason_code == "ANALYSIS_UNAVAILABLE"
    assert first_elapsed < 0.25
    assert locked_after is True
    assert second.decision == "UNRELATED"
    assert max_conc == 1
    assert still_locked is False
