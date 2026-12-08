"""Unit and API tests for parallel E5 || JEV goal matching without topic-bank.json."""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from AI.src.models.screen_activity.goal_match import (
    DEFAULT_MATCH_CONFIG,
    decide_goal_match,
    match_goal_async,
)
from AI.src.models.screen_activity.jev_goal_matcher import (
    JevGoalMatchResult,
    TypeSafeJevGoalMatcher,
    build_goal_match_questions,
    build_goal_match_state,
)
from AI.src.preprocessing.models import ContentSource, ExtractionStatus

LONG_BODY = (
    "JWT 서명을 검증하고 토큰의 만료 시간을 확인합니다. 서버는 공개 키로 서명을 확인한 뒤 "
    "발급자와 대상 클레임을 비교하고, 만료된 토큰은 거부하여 다시 로그인하도록 안내합니다."
)


def _goal(goal_id: str, text: str, *, main_topic: str = "", core_topics: tuple[str, ...] = ()):
    profile = (
        SimpleNamespace(main_topic=main_topic, core_topics=core_topics, supporting_topics=(), expected_activities=())
        if main_topic or core_topics
        else None
    )
    return SimpleNamespace(goal_id=goal_id, text=text, profile=profile)


def _content(
    *,
    source: ContentSource = ContentSource.CHROME_DOM,
    extraction: ExtractionStatus = ExtractionStatus.SUCCESS,
    text: str = LONG_BODY,
    page_title: str = "JWT 인증",
    window_title: str = "",
    app_name: str = "Google Chrome",
):
    return SimpleNamespace(
        content_source=source,
        extraction_status=extraction,
        text=text,
        page_title=page_title,
        window_title=window_title,
        app_name=app_name,
        ocr=None,
    )


class FakeEncoder:
    def __init__(self, similarities: dict[str, float]):
        self.similarities = similarities
        self.calls: list[tuple[str, tuple[str, ...]]] = []

    def embed(self, texts, *, role="passage"):
        items = tuple(texts)
        self.calls.append((role, items))
        if role == "query":
            out = {}
            for text in items:
                sim = self.similarities.get(text, 0.4)
                out[text] = np.array([sim, np.sqrt(max(0.0, 1.0 - sim * sim)), 0.0], dtype=np.float32)
            return out
        return {text: np.array([1.0, 0.0, 0.0], dtype=np.float32) for text in items}


class FakeClassifier:
    def __init__(self, similarities: dict[str, float], *, activity_label: str = "STUDY"):
        self.encoder = FakeEncoder(similarities)
        self.activity_label = activity_label

    def predict(self, payloads):
        if self.activity_label == "STUDY":
            scores = {"STUDY": 0.9, "OFF_TASK": 0.05, "UNCERTAIN": 0.05}
        elif self.activity_label == "OFF_TASK":
            scores = {"STUDY": 0.05, "OFF_TASK": 0.9, "UNCERTAIN": 0.05}
        else:
            scores = {"STUDY": 0.4, "OFF_TASK": 0.35, "UNCERTAIN": 0.25}
        return [{"label": self.activity_label, "scores": scores, "decisionSource": "model"} for _ in payloads]


class FakeJevJudge:
    def __init__(self, result: JevGoalMatchResult | Exception, *, delay: float = 0.0):
        self.result = result
        self.delay = delay
        self.calls: list[dict] = []

    async def judge(self, *, title: str, body: str, content_source: str, goals):
        self.calls.append({"title": title, "body": body, "content_source": content_source, "goals": list(goals)})
        if self.delay > 0:
            await asyncio.sleep(self.delay)
        if isinstance(self.result, Exception):
            raise self.result
        return self.result

    async def aclose(self) -> None:
        return None


def test_decide_goal_match_veto_blocks_high_e5_domain_false_positive():
    goals = [_goal("g1", "React Query 캐시 무효화")]
    # E5 is very high due to shared React domain, but JEV rejects the subtopic.
    e5_scores = {"g1": 0.93}
    jev_result = JevGoalMatchResult(goal_scores={"g1": 0.20}, different_study_topic=0.88)
    goal_id, status = decide_goal_match(
        e5_scores,
        jev_result,
        goals,
        metadata_only=False,
        extraction_status=ExtractionStatus.SUCCESS,
        is_study=True,
    )
    assert (goal_id, status) == (None, "FAR")


@pytest.mark.parametrize("study_material,expected", [
    (0.04, "NOT_ENOUGH"),  # #558: game guide passed Stage 1 as STUDY; JEV says it is not study material
    (0.49, "NOT_ENOUGH"),
    (0.50, "FAR"),
    (0.99, "FAR"),         # real different-subject study keeps GOAL_ADD_PROMPT (DR-030)
    (float("nan"), "FAR"),  # a missing answer keeps the previous behaviour
])
def test_far_requires_jev_study_material(study_material, expected):
    goals = [_goal("g1", "PostgreSQL B-Tree 인덱스 실행계획 실습")]
    jev_result = JevGoalMatchResult(goal_scores={"g1": 0.01}, different_study_topic=0.90, study_material=study_material)
    goal_id, status = decide_goal_match(
        {"g1": 0.77},
        jev_result,
        goals,
        metadata_only=False,
        extraction_status=ExtractionStatus.SUCCESS,
        is_study=True,
    )
    assert (goal_id, status) == (None, expected)


def test_decide_goal_match_weighted_sum_selects_best_goal():
    goals = [_goal("g1", "JWT 인증 구현"), _goal("g2", "OAuth2 토큰 갱신")]
    e5_scores = {"g1": 0.85, "g2": 0.86}
    jev_result = JevGoalMatchResult(goal_scores={"g1": 0.90, "g2": 0.45}, different_study_topic=0.10)
    goal_id, status = decide_goal_match(
        e5_scores,
        jev_result,
        goals,
        metadata_only=False,
        extraction_status=ExtractionStatus.SUCCESS,
        is_study=True,
        config=DEFAULT_MATCH_CONFIG,
    )
    assert (goal_id, status) == ("g1", "MATCHED")


def test_compute_e5_scores_reuses_stage1_precomputed_views_and_skips_lock_for_tab_meta():
    from AI.src.models.screen_activity.goal_match import compute_e5_scores, evaluate_goal_match_async, prepare_match_input

    class CountingEncoder:
        def __init__(self):
            self.passage_calls: list[list[str]] = []
            self.query_calls: list[tuple[str, ...]] = []

        def embed(self, texts, *, role="passage"):
            items = list(texts)
            if role == "query":
                self.query_calls.append(tuple(items))
            else:
                self.passage_calls.append(items)
            return {t: np.array([1.0, 0.0, 0.0], dtype=np.float32) for t in items}

    class CountingLock:
        def __init__(self):
            self.acquires = 0

        async def acquire(self):
            self.acquires += 1
            return True

        def release(self):
            pass

    class StubJev:
        async def judge(self, **kwargs):
            return JevGoalMatchResult(goal_scores={"g1": 0.90}, different_study_topic=0.02, study_material=0.95)

        async def aclose(self):
            pass

    encoder = CountingEncoder()
    classifier = SimpleNamespace(encoder=encoder)
    goals = [_goal("g1", "PostgreSQL B-Tree 인덱스")]
    content = _content(source=ContentSource.TAB_META, text="", page_title="PostgreSQL B-Tree 인덱스 정리")
    payload = {"contentSource": "TAB_META", "metadata": {"pageTitle": content.page_title}, "contentPayload": {"text": ""}}
    precomputed = {content.page_title: np.array([1.0, 0.0, 0.0], dtype=np.float32)}

    # Prime query cache once, then Stage 2 TAB_META must perform 0 passage embeds and 0 lock acquires.
    prep = prepare_match_input(content, payload, goals)
    scores = compute_e5_scores(classifier, prep, precomputed_views=precomputed)
    assert scores["g1"] == pytest.approx(1.0)
    assert encoder.passage_calls == []

    lock = CountingLock()
    outcome = asyncio.run(
        evaluate_goal_match_async(
            classifier,
            content,
            payload,
            goals,
            jev_matcher=StubJev(),
            activity_lock=lock,
            precomputed_views=precomputed,
        )
    )
    assert outcome.status == "MATCHED"
    assert outcome.goal_id == "g1"
    assert lock.acquires == 0
    assert encoder.passage_calls == []


def test_match_goal_async_runs_e5_and_jev_in_parallel_and_skips_short_body():
    goals = [_goal("g1", "JWT 인증 구현")]
    classifier = FakeClassifier({"JWT 인증 구현": 0.88})
    jev = FakeJevJudge(JevGoalMatchResult(goal_scores={"g1": 0.85}, different_study_topic=0.1))

    # Short body skips both E5 and JEV.
    short_content = _content(text="짧은 본문", page_title="JWT")
    short_payload = {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "JWT"}, "contentPayload": {"text": "짧은 본문"}}
    res_short = asyncio.run(match_goal_async(classifier, short_content, short_payload, goals, jev_matcher=jev))
    assert res_short == (None, "NOT_ENOUGH")
    assert len(jev.calls) == 0
    assert len(classifier.encoder.calls) == 0

    # Valid body runs both E5 and JEV.
    content = _content()
    payload = {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "JWT 인증"}, "contentPayload": {"text": LONG_BODY}}
    res_ok = asyncio.run(match_goal_async(classifier, content, payload, goals, jev_matcher=jev))
    assert res_ok == ("g1", "MATCHED")
    assert len(jev.calls) == 1
    assert len(classifier.encoder.calls) > 0


@pytest.mark.parametrize(("title", "body", "jev_score", "different_topic", "expected"), [
    (
        "React Hooks: useState", "Use the React useState hook to declare a state variable. "
        "Calling the setter schedules a render with the new state for the component.",
        0.95, 0.08, ("g1", "MATCHED"),
    ),
    (
        "Database indexes", "A B-tree index speeds up lookups by narrowing the search range. "
        "A database query planner decides whether the index is useful for the filter.",
        0.09, 0.92, (None, "FAR"),
    ),
])
def test_english_goal_and_english_screen_go_through_the_match_pipeline(
    title, body, jev_score, different_topic, expected
):
    goal = _goal("g1", "Practice React hooks", main_topic="React hooks", core_topics=("useState",))
    classifier = FakeClassifier({"Practice React hooks": 0.88, "React hooks": 0.90})
    jev = FakeJevJudge(JevGoalMatchResult({"g1": jev_score}, different_topic, 0.98))
    payload = {
        "contentSource": "CHROME_DOM", "metadata": {"pageTitle": title},
        "contentPayload": {"text": body},
    }
    content = _content(text=body, page_title=title)
    result = asyncio.run(match_goal_async(classifier, content, payload, [goal], jev_matcher=jev))
    assert result == expected
    assert jev.calls[0]["goals"][0].text == "Practice React hooks"
    assert jev.calls[0]["body"] == body


def test_match_goal_async_falls_back_to_not_enough_when_jev_fails():
    goals = [_goal("g1", "JWT 인증 구현")]
    classifier = FakeClassifier({"JWT 인증 구현": 0.95})
    jev = FakeJevJudge(RuntimeError("timeout"))
    content = _content()
    payload = {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "JWT 인증"}, "contentPayload": {"text": LONG_BODY}}

    res = asyncio.run(match_goal_async(classifier, content, payload, goals, jev_matcher=jev))
    assert res == (None, "NOT_ENOUGH")


def test_typesafe_jev_matcher_retries_once_on_timeout_then_succeeds():
    class FlakyClient:
        def __init__(self):
            self.attempts = 0

        async def system_one(self, *, state, questions):
            self.attempts += 1
            if self.attempts == 1:
                raise asyncio.TimeoutError("first timeout")
            return SimpleNamespace(
                answers={
                    "match_g1": SimpleNamespace(noul=0.88),
                    "is_different_study_topic": SimpleNamespace(noul=0.12),
                }
            )

        async def aclose(self):
            return None

    from AI.src.config import Settings

    matcher = TypeSafeJevGoalMatcher(Settings(), timeout_seconds=1.0, max_retries=1)
    matcher._client = FlakyClient()
    goals = [_goal("g1", "JWT 인증 구현", main_topic="JWT", core_topics=("서명 검증",))]

    result = asyncio.run(matcher.judge(title="JWT", body=LONG_BODY, content_source="CHROME_DOM", goals=goals))
    assert matcher._client.attempts == 2
    assert result.goal_scores == {"g1": 0.88}
    assert result.different_study_topic == 0.12

    state = build_goal_match_state(title="JWT", body=LONG_BODY, content_source="CHROME_DOM", goals=goals)
    questions = build_goal_match_questions(goals)
    assert set(questions.keys()) == {"match_g1", "is_different_study_topic", "is_study_material"}
    assert state["goals"][0]["goal_id"] == "g1"


def test_typesafe_jev_matcher_raises_after_single_retry_exhausted():
    class AlwaysTimeoutClient:
        def __init__(self):
            self.attempts = 0

        async def system_one(self, *, state, questions):
            self.attempts += 1
            raise asyncio.TimeoutError("always timeout")

        async def aclose(self):
            return None

    from AI.src.config import Settings
    from AI.src.models.errors import ModelUnavailableError

    matcher = TypeSafeJevGoalMatcher(Settings(), timeout_seconds=1.0, max_retries=1)
    matcher._client = AlwaysTimeoutClient()
    goals = [_goal("g1", "JWT 인증 구현")]

    with pytest.raises(ModelUnavailableError):
        asyncio.run(matcher.judge(title="JWT", body=LONG_BODY, content_source="CHROME_DOM", goals=goals))
    assert matcher._client.attempts == 2


def test_match_goal_async_executes_e5_and_jev_concurrently():
    import time

    class SlowEncoder(FakeEncoder):
        def embed(self, texts, *, role="passage"):
            time.sleep(0.12)
            return super().embed(texts, role=role)

    goals = [_goal("g1", "JWT 인증 구현")]
    classifier = FakeClassifier({"JWT 인증 구현": 0.90})
    classifier.encoder = SlowEncoder({"JWT 인증 구현": 0.90})
    jev = FakeJevJudge(JevGoalMatchResult(goal_scores={"g1": 0.88}, different_study_topic=0.1), delay=0.12)
    content = _content()
    payload = {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "JWT 인증"}, "contentPayload": {"text": LONG_BODY}}

    started = time.perf_counter()
    res = asyncio.run(match_goal_async(classifier, content, payload, goals, jev_matcher=jev))
    elapsed = time.perf_counter() - started

    assert res == ("g1", "MATCHED")
    # If serial, 2 embed calls (0.24s) + JEV (0.12s) would take >= 0.36s; parallel overlaps JEV with E5.
    assert elapsed < 0.32


def test_fastapi_analysis_endpoint_with_jev_matcher():
    from fastapi.testclient import TestClient
    from AI.src.main import create_app

    KEY = "local-test-key-only-0123456789abcdef"
    HEADERS = {"Authorization": f"Bearer {KEY}"}
    payload = json.loads((Path(__file__).parents[1] / "examples/analysis-reception.json").read_text())
    payload["request"]["contentPayload"]["text"] = LONG_BODY

    classifier = FakeClassifier({"JWT 인증 구현": 0.88})
    jev = FakeJevJudge(JevGoalMatchResult(goal_scores={"goal-demo": 0.85}, different_study_topic=0.1))

    with TestClient(
        create_app(api_key=KEY, classifier_factory=lambda: classifier, jev_goal_matcher_factory=lambda: jev)
    ) as client:
        matched = client.post("/internal/v1/analysis-runs", json=payload, headers=HEADERS)
    assert matched.status_code == 200
    assert (matched.json()["decision"], matched.json()["matchedGoalId"], matched.json()["matchStatus"]) == (
        "RELATED", "goal-demo", "MATCHED"
    )

    # JEV veto triggers FAR when study topic is different.
    jev_far = FakeJevJudge(JevGoalMatchResult(goal_scores={"goal-demo": 0.15}, different_study_topic=0.90))
    with TestClient(
        create_app(api_key=KEY, classifier_factory=lambda: classifier, jev_goal_matcher_factory=lambda: jev_far)
    ) as client:
        far = client.post("/internal/v1/analysis-runs", json=payload, headers=HEADERS)
    assert far.status_code == 200
    assert (far.json()["decision"], far.json()["matchedGoalId"], far.json()["matchStatus"]) == (
        "RELATED", None, "FAR"
    )


def test_evaluator_counts_wrong_goal_match_and_far_missed_as_match():
    from AI.evaluation.evaluate_goal_match_jev_e5 import score_cases

    cases = [
        # Case 1: expected MATCHED g1, but predicted MATCHED g2 -> must count as wrongMatch=1
        {
            "goalIds": ["g1", "g2"],
            "e5Scores": {"g1": 0.70, "g2": 0.90},
            "jevGoalScores": {"g1": 0.30, "g2": 0.90},
            "jevDifferentStudyTopic": 0.10,
            "expectedStatus": "MATCHED",
            "expectedGoalId": "g1",
        },
        # Case 2: expected FAR, but predicted MATCHED g1 -> must still count in expectedFarTotal=1 and wrongMatch=2
        {
            "goalIds": ["g1"],
            "e5Scores": {"g1": 0.90},
            "jevGoalScores": {"g1": 0.90},
            "jevDifferentStudyTopic": 0.10,
            "expectedStatus": "FAR",
            "expectedGoalId": None,
        },
    ]
    metrics = score_cases(cases)
    assert metrics["expectedMatchTotal"] == 1
    assert metrics["correctMatch"] == 0
    assert metrics["wrongMatch"] == 2
    assert metrics["expectedFarTotal"] == 1
    assert metrics["correctFar"] == 0
    assert metrics["wrongFar"] == 0


def test_review_concept_extracts_from_goal_profile_and_text_without_topic_bank():
    from AI.src.models.screen_activity.goal_match import review_concept

    classifier = FakeClassifier({})
    goal_with_profile = _goal(
        "g1",
        "MongoDB aggregation 파이프라인으로 집계하기",
        main_topic="집계 파이프라인",
        core_topics=("$match 스테이지", "$group 스테이지"),
    )
    body = "MongoDB에서 $group 스테이지를 사용하면 문서들을 특정 키로 묶어 합계나 평균을 계산할 수 있습니다. " + LONG_BODY
    content = _content(text=body, page_title="MongoDB 집계")
    payload = {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "MongoDB 집계"}, "contentPayload": {"text": body}}
    assert review_concept(classifier, content, payload, goal_with_profile) == "$group 스테이지"

    goal_no_profile = _goal("g2", "React useState 사용법")
    body2 = "함수형 컴포넌트에서 react usestate를 호출하면 상태 값과 갱신 함수를 얻을 수 있습니다. " + LONG_BODY
    content2 = _content(source=ContentSource.DESKTOP_APP_OCR, text=body2, page_title="React 상태")
    payload2 = {"contentSource": "DESKTOP_APP_OCR", "metadata": {"pageTitle": "React 상태"}, "contentPayload": {"text": body2}}
    assert review_concept(classifier, content2, payload2, goal_no_profile) == "React useState"


def test_tab_meta_matched_returns_empty_evidence_then_dom_supplement_extracts_concept():
    from fastapi.testclient import TestClient
    from AI.src.main import create_app

    KEY = "local-test-key-only-0123456789abcdef"
    HEADERS = {"Authorization": f"Bearer {KEY}"}
    base_payload = json.loads((Path(__file__).parents[1] / "examples/analysis-reception.json").read_text())

    classifier = FakeClassifier({"JWT 인증 구현": 0.90})
    jev = FakeJevJudge(JevGoalMatchResult(goal_scores={"goal-demo": 0.90}, different_study_topic=0.05))

    # Step 1: TAB_META MATCHED -> reviewEvidence is [] (signals FE to supplement DOM once)
    tab_req = json.loads(json.dumps(base_payload))
    tab_req["request"]["contentSource"] = tab_req["context"]["contentSource"] = "TAB_META"
    tab_req["request"].pop("contentPayload", None)

    # Step 2: Follow-up CHROME_DOM -> extracts reviewEvidence concept
    dom_req = json.loads(json.dumps(base_payload))
    dom_req["request"]["sequence"] = dom_req["context"]["sequence"] = 2
    dom_req["request"]["contentSource"] = dom_req["context"]["contentSource"] = "CHROME_DOM"
    dom_req["request"]["contentPayload"]["text"] = (
        "JWT 인증 구현 시 서명 검증과 만료 시간 확인이 필수입니다. " + LONG_BODY
    )

    with TestClient(
        create_app(api_key=KEY, classifier_factory=lambda: classifier, jev_goal_matcher_factory=lambda: jev)
    ) as client:
        tab_res = client.post("/internal/v1/analysis-runs", json=tab_req, headers=HEADERS).json()
        dom_res = client.post("/internal/v1/analysis-runs", json=dom_req, headers=HEADERS).json()

    assert (tab_res["decision"], tab_res["matchStatus"], tab_res["reviewEvidence"]) == (
        "RELATED", "MATCHED", []
    )
    assert (dom_res["decision"], dom_res["matchStatus"]) == ("RELATED", "MATCHED")
    assert dom_res["reviewEvidence"] == [{"conceptLabel": "JWT 인증", "evidenceType": "CONCEPT"}]


def test_jev_attempts_and_retry_stay_inside_backend_five_second_wait():
    import time

    class HangingClient:
        def __init__(self):
            self.attempts = 0

        async def system_one(self, *, state, questions):
            self.attempts += 1
            await asyncio.sleep(10)

        async def aclose(self):
            return None

    from AI.src.config import Settings
    from AI.src.models.errors import ModelUnavailableError

    matcher = TypeSafeJevGoalMatcher(Settings())
    matcher._client = HangingClient()
    started = time.monotonic()
    with pytest.raises(ModelUnavailableError):
        asyncio.run(matcher.judge(title="JWT", body=LONG_BODY, content_source="CHROME_DOM",
                                  goals=[_goal("g1", "JWT 인증 구현")]))
    assert time.monotonic() - started < 3.5
    assert matcher._client.attempts == 2


def test_sdk_debug_logging_is_raised_to_info():
    import logging

    from AI.src.config import Settings

    sdk = logging.getLogger("typesafe_sdk")
    previous = sdk.level
    try:
        sdk.setLevel(logging.DEBUG)
        TypeSafeJevGoalMatcher(Settings())
        assert not sdk.isEnabledFor(logging.DEBUG)
    finally:
        sdk.setLevel(previous)


def test_jev_failure_is_logged_before_not_enough_fallback(caplog):
    import logging

    from AI.src.models.errors import ModelConfigurationError

    class BrokenJudge:
        async def judge(self, **kwargs):
            raise ModelConfigurationError("bad key value")

    goals = [_goal("g1", "JWT 인증 구현")]
    classifier = FakeClassifier({"JWT 인증 구현": 0.90})
    payload = {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "JWT 인증"}, "contentPayload": {"text": LONG_BODY}}
    with caplog.at_level(logging.WARNING):
        res = asyncio.run(match_goal_async(classifier, _content(), payload, goals, jev_matcher=BrokenJudge(),
                                           trace_id="trace-1234-abcd"))

    assert res == (None, "NOT_ENOUGH")
    import json as _json
    events = [_json.loads(record.getMessage()) for record in caplog.records if record.getMessage().startswith("{")]
    failure = next(event for event in events if event.get("event") == "request.fail")
    # Only the trace and a fixed error code are logged.
    assert failure == {"event": "request.fail", "error_code": "AI_UNAVAILABLE", "traceId": "trace-1234-abcd"}
    assert not any("bad key value" in record.getMessage() or "JWT" in record.getMessage() for record in caplog.records)


@pytest.mark.parametrize("enabled", [False, True])
def test_screen_transfer_switch_is_independent_of_the_typesafe_key(monkeypatch, enabled):
    from AI.src import config as config_module
    from AI.src.main import load_jev_goal_matcher

    settings = config_module.Settings(_env_file=None, typesafe_api_key="test-key",
                                      screen_jev_transfer_enabled=enabled)
    monkeypatch.setattr(config_module, "get_settings", lambda: settings)
    matcher = load_jev_goal_matcher()
    assert (matcher is not None) is enabled
    if matcher is not None:
        asyncio.run(matcher.aclose())


def test_screen_transfer_is_on_by_default_and_can_be_turned_off(monkeypatch):
    from AI.src.config import Settings

    monkeypatch.delenv("SCREEN_JEV_TRANSFER_ENABLED", raising=False)  # conftest turns it off
    assert Settings(_env_file=None).screen_jev_transfer_enabled is True
    monkeypatch.setenv("SCREEN_JEV_TRANSFER_ENABLED", "false")
    assert Settings(_env_file=None).screen_jev_transfer_enabled is False


def test_review_concept_matches_korean_goals_against_english_docs_without_false_positives():
    from AI.src.models.screen_activity.goal_match import review_concept

    classifier = FakeClassifier({})

    # 1. Korean + English goal on English React documentation
    goal_react = _goal("g1", "리액트 useEffect 의존성 배열 정리하기")
    en_react_body = (
        "In React, the useEffect dependency array tells the runtime when to re-run the effect. "
        "Every reactive value referenced inside the effect should appear in the dependency list."
    )
    assert review_concept(
        classifier,
        _content(text=en_react_body, page_title="Synchronizing with Effects"),
        {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "Synchronizing with Effects"}, "contentPayload": {"text": en_react_body}},
        goal_react,
    ) == "리액트 useEffect 의존성 배열"

    # 2. React Query cache invalidation on English docs
    goal_rq = _goal("g2", "React Query 캐시 무효화")
    en_rq_body = (
        "React Query provides cache invalidation helpers so stale queries refetch automatically "
        "after a mutation completes successfully in the client application."
    )
    assert review_concept(
        classifier,
        _content(text=en_rq_body, page_title="Query Invalidation"),
        {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "Query Invalidation"}, "contentPayload": {"text": en_rq_body}},
        goal_rq,
    ) == "React Query 캐시 무효화"

    # 3. JWT authentication on English docs
    goal_jwt = _goal("g3", "JWT 인증 구현")
    en_jwt_body = (
        "Stateless JWT authentication verifies the cryptographic signature and expiration claim "
        "on each incoming API request before granting access to protected routes."
    )
    assert review_concept(
        classifier,
        _content(text=en_jwt_body, page_title="JWT Auth"),
        {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "JWT Auth"}, "contentPayload": {"text": en_jwt_body}},
        goal_jwt,
    ) == "JWT 인증"

    # 4. Negative: must NOT match when a core token (useState) is missing
    goal_state = _goal("g4", "React useState 사용법")
    assert review_concept(
        classifier,
        _content(text=en_react_body, page_title="Synchronizing with Effects"),
        {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "Synchronizing with Effects"}, "contentPayload": {"text": en_react_body}},
        goal_state,
    ) is None

    # 5. Negative: must NOT match partial PostgreSQL hash index against B-Tree composite index
    goal_pg = _goal("g5", "PostgreSQL B-Tree 복합 인덱스")
    en_pg_hash = (
        "PostgreSQL hash indexes only handle simple equality comparisons and do not support "
        "range queries or multi-column ordering across table columns."
    )
    assert review_concept(
        classifier,
        _content(text=en_pg_hash, page_title="Index Types"),
        {"contentSource": "CHROME_DOM", "metadata": {"pageTitle": "Index Types"}, "contentPayload": {"text": en_pg_hash}},
        goal_pg,
    ) is None


SPRING_JWT_PROFILE = dict(main_topic="Spring Security JWT 필터",
                          core_topics=("JWT 토큰 처리", "필터 체인 설정", "인증 로직 구현", "토큰 검증"))


def _concept(source, body, goal):
    from AI.src.models.screen_activity.goal_match import review_concept

    content = _content(source=source, text=body, page_title="노트")
    payload = {"contentSource": source.value, "metadata": {"pageTitle": "노트"}, "contentPayload": {"text": body}}
    return review_concept(FakeClassifier({}), content, payload, goal)


def test_review_concept_never_returns_raw_body_identifiers_and_uses_profile_concepts():
    """Body code identifiers (even 3+ word PascalCase) must not leak into reviewEvidence; only goal/profile concepts."""
    goal = _goal("g1", "Spring Security JWT 필터 구현", **SPRING_JWT_PROFILE)
    memo = ("JWT 필터 구현 메모. OncePerRequestFilter를 상속한 KimJwtAuthenticationFilter를 만들고 "
            "Authorization 헤더의 Bearer 토큰을 검증한 뒤 SecurityContextHolder에 인증을 넣는다.")
    docs = ("A Review of Filters. FilterChainProxy delegates to a SecurityFilterChain using filter chain "
            "configuration, which holds the security filters that run in the configured order.")
    first = _concept(ContentSource.DESKTOP_APP_OCR, memo, goal)
    second = _concept(ContentSource.CHROME_DOM, docs, goal)
    assert first == "JWT"
    assert second == "필터 체인 설정"
    assert "KimJwtAuthenticationFilter" not in {first, second}
    assert "SecurityFilterChain" not in {first, second}


def test_review_concept_falls_back_to_a_specific_goal_term():
    goal = _goal("g1", "Spring Security JWT 필터 구현", **SPRING_JWT_PROFILE)
    body = ("Spring Security 설정에서 인증 방식을 고르고 요청마다 토큰을 확인하는 흐름을 그림으로 설명합니다. "
            "세션 대신 상태 없는 인증을 쓸 때 어떤 순서로 요청이 처리되는지 단계별로 보여 줍니다.")
    assert _concept(ContentSource.CHROME_DOM, body, goal) == "Spring Security"


def test_review_concept_keeps_exact_profile_phrase_first():
    goal = _goal("g1", "Spring Security JWT 필터 구현", **SPRING_JWT_PROFILE)
    body = ("이번 메모는 토큰 검증 순서를 정리합니다. JwtAuthenticationFilter에서 서명과 만료를 확인합니다. "
            "실패하면 401을 돌려주고 다음 필터로 넘기지 않으며, 성공하면 인증 객체를 컨텍스트에 넣습니다.")
    assert _concept(ContentSource.DESKTOP_APP_OCR, body, goal) == "토큰 검증"


@pytest.mark.parametrize("body", [
    ("React useEffect를 비교합니다. 렌더링 뒤에 실행할 작업을 정하고 정리 함수를 반환하는 방법을 봅니다. "
     "의존성 배열이 바뀔 때마다 효과가 다시 실행되는 흐름도 함께 확인합니다."),
    ("React useStateful을 사용합니다. 이름이 비슷한 다른 함수라서 상태 훅과는 다르게 동작합니다. "
     "초기값을 넘기는 방식과 반환값의 모양이 달라서 따로 문서를 확인해야 합니다."),
])
def test_broad_brand_word_or_lookalike_identifier_is_not_evidence(body):
    goal = _goal("g2", "React useState 사용법")
    assert _concept(ContentSource.CHROME_DOM, body, goal) is None


@pytest.mark.parametrize("goal_title,profile,identifier", [
    ("Spring Security JWT 필터 구현", SPRING_JWT_PROFILE, "jwtQx7Kd9PmZr2Lt"),
    ("Spring Security JWT 필터 구현", SPRING_JWT_PROFILE, "jwtSecretKey"),
    ("Spring Security JWT 필터 구현", SPRING_JWT_PROFILE, "KimSecurity"),
    ("Spring Security JWT 필터 구현", SPRING_JWT_PROFILE, "KimJwtAuthenticationFilter"),
    ("Spring Security JWT 필터 구현", SPRING_JWT_PROFILE, "iCloudSecurity"),
    ("Java 컬렉션 공부", {}, "JavaScript"),
])
def test_body_identifier_never_leaks_any_raw_code_name_from_body(goal_title, profile, identifier):
    goal = _goal("g1", goal_title, **profile)
    body = (
        f"화면에서 {identifier} 항목이 보이지만 학습 개념 이름으로 저장하면 안 되는 예시 문장입니다. "
        "세션 중 임의 변수명이나 사람 이름이 섞인 클래스명, 두 단어짜리 이름만으로는 근거를 만들지 않습니다."
    )
    assert _concept(ContentSource.CHROME_DOM, body, goal) is None


@pytest.mark.parametrize("name", ["KimMinsuSecurityToken", "AcmeSecurityVaultKey", "ProjectFalconJwtFilter"])
def test_long_sensitive_looking_names_are_not_evidence(name):
    """#462: three-word PascalCase names passed the #472 shape rule; body names are never labels."""
    goal = _goal("g1", "Spring Security JWT 필터 구현", **SPRING_JWT_PROFILE)
    body = (
        f"화면에서 {name} 항목이 보이지만 학습 개념 이름으로 저장하면 안 되는 예시 문장입니다. "
        "할 일에 없는 이름은 형식과 관계없이 근거를 만들지 않으며, 본문에서 잘라 내지 않습니다."
    )
    assert _concept(ContentSource.CHROME_DOM, body, goal) is None


def test_review_concept_prioritizes_core_topics_over_umbrella_main_topic():
    """Multi-page sessions must extract distinct core_topics before collapsing into main_topic."""
    history_goal = _goal(
        "g-hist",
        "한국사 조선 후기 수취 체제 개혁 정리",
        main_topic="조선 후기 수취 체제 개혁",
        core_topics=("대동법", "균역법", "영정법"),
    )
    page_daedong = (
        "조선 후기 수취 체제 개혁의 핵심인 대동법은 가호마다 부과하던 공물을 토지 결수에 따라 "
        "쌀이나 베, 동전으로 납부하게 하여 농민의 부담을 줄인 제도입니다."
    )
    page_gyunyeok = (
        "조선 후기 수취 체제 개혁의 일환으로 영조는 1750년 균역법을 실시하여 양인의 군포 부담을 2필에서 "
        "1필로 줄이고 결작 부과와 어장세·염세 징수로 부족한 재정을 보충하였습니다."
    )
    assert _concept(ContentSource.CHROME_DOM, page_daedong, history_goal) == "대동법"
    assert _concept(ContentSource.CHROME_DOM, page_gyunyeok, history_goal) == "균역법"

    algo_goal = _goal(
        "g-algo",
        "백준 다익스트라 알고리즘 문제 2개 풀기",
        main_topic="다익스트라 알고리즘",
        core_topics=("우선순위 큐", "최단 경로", "인접 리스트"),
    )
    page_pq = (
        "다익스트라 알고리즘에서 우선순위 큐를 사용하면 매 단계에서 거리가 가장 짧은 정점을 "
        "로그 시간에 꺼내어 인접한 그래프 간선을 효율적으로 완화할 수 있습니다."
    )
    page_shortest = (
        "다익스트라 알고리즘을 적용해 시작 정점에서 다른 모든 정점까지의 최단 경로 거리를 구하고 "
        "간선 가중치를 누적해 도달할 수 없는 정점은 INF를 출력합니다."
    )
    assert _concept(ContentSource.CHROME_DOM, page_pq, algo_goal) == "우선순위 큐"
    assert _concept(ContentSource.CHROME_DOM, page_shortest, algo_goal) == "최단 경로"

    math_goal = _goal(
        "g-math",
        "Solve 5 quadratic graph problems",
        main_topic="Quadratic graph",
        core_topics=("vertex form", "axis of symmetry", "y-intercept"),
    )
    page_vertex = (
        "In vertex form y = a(x - h)^2 + k, the point (h, k) shows the vertex of the quadratic graph "
        "directly from the equation without expanding."
    )
    page_axis = (
        "Every quadratic graph is symmetric across a vertical line called the axis of symmetry passing "
        "through x = -b / (2a)."
    )
    assert _concept(ContentSource.CHROME_DOM, page_vertex, math_goal) == "vertex form"
    assert _concept(ContentSource.CHROME_DOM, page_axis, math_goal) == "axis of symmetry"


def test_review_concept_prioritizes_korean_core_topics_on_english_docs():
    goal_react = _goal(
        "g-react",
        "리액트 useEffect 의존성 배열 정리하기",
        main_topic="React useEffect",
        core_topics=("의존성 배열", "클린업 함수", "재실행 조건"),
    )
    en_deps = (
        "Every reactive value used by your Effect code must appear in the dependency array passed "
        "as the second argument to React useEffect."
    )
    en_cleanup = (
        "Return a cleanup function from your React useEffect callback so React clears timers or "
        "subscriptions before running again or unmounting."
    )
    assert _concept(ContentSource.CHROME_DOM, en_deps, goal_react) == "의존성 배열"
    assert _concept(ContentSource.CHROME_DOM, en_cleanup, goal_react) == "클린업 함수"


def test_review_concept_splits_compound_conjunction_goals_and_preserves_non_conjunctions():
    os_goal = _goal("g-os", "운영체제 데드락 조건과 은행원 알고리즘 정리")
    deadlock_contiguous = (
        "운영체제 데드락 조건을 충족하는지 확인하려면 상호 배제, 점유와 대기, 비선점, 순환 대기 네 가지가 "
        "모두 성립하여 교착 상태가 발생하는지 점검해야 합니다."
    )
    deadlock_split_domain = (
        "운영체제에서 두 프로세스가 자원을 점유한 채 서로의 자원을 기다리면 데드락 조건을 충족해 "
        "상호 배제, 점유와 대기, 비선점, 순환 대기로 인한 교착 상태가 발생합니다."
    )
    banker_body = (
        "운영체제의 교착 상태를 회피하기 위해 은행원 알고리즘은 프로세스가 자원을 요청할 때 할당 후에도 "
        "안전 순서열이 존재하는지 미리 시뮬레이션하여 안전 상태를 판별하는 기법입니다."
    )
    assert _concept(ContentSource.CHROME_DOM, deadlock_contiguous, os_goal) == "운영체제 데드락 조건"
    assert _concept(ContentSource.CHROME_DOM, deadlock_split_domain, os_goal) == "데드락 조건"
    assert _concept(ContentSource.CHROME_DOM, banker_body, os_goal) == "은행원 알고리즘"

    hist_goal = _goal("g-hist-plain", "대동법과 균역법 정리")
    daedong_body = (
        "조선 후기 광해군 때 처음 실시된 대동법은 가호마다 부과하던 공물을 토지 결수 기준으로 쌀, 무명, "
        "동전으로 납부하게 하여 농민의 공납 부담을 크게 덜어 준 수취 제도 개혁입니다."
    )
    gyunyeok_body = (
        "영조 때 시행된 균역법은 양인의 군포 부담을 1년 2필에서 1필로 줄여 주고 줄어든 세수는 "
        "지주의 결작 2두와 선무군관포, 어장세·염세로 보충하도록 규정한 수취 제도 개혁입니다."
    )
    assert _concept(ContentSource.CHROME_DOM, daedong_body, hist_goal) == "대동법"
    assert _concept(ContentSource.CHROME_DOM, gyunyeok_body, hist_goal) == "균역법"

    # Two-character nouns ending in 과/와 (e.g., 효과, 결과) must not be falsely split as conjunctions.
    from AI.src.models.screen_activity.goal_match import _split_compound_goal_clauses
    assert _split_compound_goal_clauses("수면 효과와 집중 결과 분석") == ["수면 효과", "집중 결과"]
    assert _split_compound_goal_clauses("수면 효과 정리하기") == []

    # Conjunction-cleaned tokens ending with 도 (e.g., 정확도와 -> 정확도) must not be double-stripped to 정확.
    metrics_goal = _goal("g-metrics", "모델 정확도와 재현율 정리")
    accuracy_body = (
        "분류 모델 성능을 평가할 때 모델 정확도 및 정밀도를 함께 확인하려면 전체 예측 중 맞힌 비율과 "
        "양성 예측의 오탐 비율을 혼동 행렬 지표로 꼼꼼히 비교해야 합니다."
    )
    recall_body = (
        "불균형 분류 데이터셋에서는 재현율 지표를 따로 확인하여 실제 양성 샘플을 놓치지 않고 "
        "얼마나 안정적으로 탐지해 내는지 F1 점수와 함께 평가해야 합니다."
    )
    assert _concept(ContentSource.CHROME_DOM, accuracy_body, metrics_goal) == "모델 정확도"
    assert _concept(ContentSource.CHROME_DOM, recall_body, metrics_goal) == "재현율"
