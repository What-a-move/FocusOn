from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from src.analysis.goal_analyzer import GoalAssessment
from src.analysis.goal_assessment_contract import build_goal_assessment_question_specs
from src.api import goal_routes, routes as analysis_routes
from src.api.schemas import (
    ClarityStatus,
    ConfirmedGoal,
    ContentInput,
    ExclusionMode,
    GoalClarifyRequest,
    GoalProfile,
    SessionStatus,
)
from src.config import Settings
from src.main import create_app
from src.models.errors import InvalidModelResponseError, ModelConfigurationError, ModelUnavailableError
from src.models.fakes import FakeGoalGenerationClient, FakeJevClient
from src.models.llm_client import ClaudeGoalGenerationClient
from src.models.screen_activity.goal_match import match_goal_async, review_concept
from src.preprocessing.models import ContentSource, ExtractionStatus
from src.workflow.goal_assistance import GoalAssistanceWorkflow


KEY = "a" * 32
HEADERS = {"Authorization": f"Bearer {KEY}"}


def _clear_assessment() -> GoalAssessment:
    return GoalAssessment(
        is_usable_goal=0.95,
        has_multiple_main_goals=0.05,
        has_unclear_term=0.04,
        specificity_level=2.6,
        specificity_confidence=0.92,
    )


def _broad_assessment() -> GoalAssessment:
    return GoalAssessment(
        is_usable_goal=0.88,
        has_multiple_main_goals=0.05,
        has_unclear_term=0.04,
        specificity_level=0.75,
        specificity_confidence=0.85,
    )


def _suggestion_assessment() -> GoalAssessment:
    return GoalAssessment(
        is_usable_goal=0.88,
        has_multiple_main_goals=0.05,
        has_unclear_term=0.04,
        specificity_level=1.4,
        specificity_confidence=0.85,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("goal_text", [
    "이차함수 그래프 문제 5개 풀기",
    "Solve 5 quadratic graph problems",
    "Review Spring Security JWT authentication filter lifecycle and exception handling",
    "스프링 시큐리티 JWT 인증 필터 구현하기",
])
async def test_direct_jev_clear_goal_preserves_exact_user_text_despite_llm_paraphrase(goal_text):
    class ParaphrasingGenerator(FakeGoalGenerationClient):
        async def generate_profile(self, request):
            draft = await super().generate_profile(request)
            return draft.model_copy(
                update={
                    "original_text": "changed",
                    "interpreted_goal": "AI가 마음대로 바꾼 아주 긴 목표 문장입니다 40자 넘게 작성됨!",
                }
            )

    workflow = GoalAssistanceWorkflow(
        Settings(_env_file=None),
        FakeJevClient([_clear_assessment()]),
        ParaphrasingGenerator(),
    )
    req = GoalClarifyRequest(requestId="direct-clear", goalText=goal_text, conversationTurn=0)
    res = await workflow.run(req)

    assert res.clarity_status is ClarityStatus.CLEAR
    assert res.interpreted_goal == goal_text
    assert res.goal_profile_draft is not None
    assert res.goal_profile_draft.original_text == goal_text
    assert res.goal_profile_draft.interpreted_goal == goal_text


@pytest.mark.asyncio
async def test_selected_candidate_and_edited_vague_goal_preserve_text_while_qa_synthesizes():
    # 1) Selected candidate from vague goal preserves selectedGoalText verbatim
    class ParaphrasingGenerator(FakeGoalGenerationClient):
        async def generate_profile(self, request):
            draft = await super().generate_profile(request)
            return draft.model_copy(update={"interpreted_goal": "LLM이 바꾼 문구"})

    workflow_sel = GoalAssistanceWorkflow(
        Settings(_env_file=None),
        FakeJevClient([_suggestion_assessment()]),
        ParaphrasingGenerator(),
    )
    selected_req = GoalClarifyRequest(
        requestId="select-1",
        goalText="수학 공부",
        selectedGoalText="이차함수 꼭짓점 문제 5개 풀기",
        conversationTurn=0,
    )
    selected_res = await workflow_sel.run(selected_req)
    assert selected_res.clarity_status is ClarityStatus.CLEAR
    assert selected_res.interpreted_goal == "이차함수 꼭짓점 문제 5개 풀기"

    # 2) Vague goal -> NEEDS_QUESTION, then user edits sentence -> turn=0 JEV re-evaluation -> CLEAR verbatim
    class RoutingJev:
        def __init__(self):
            self.seen_goals: list[str] = []

        async def assess_goal(self, request):
            self.seen_goals.append(request.original_text)
            if request.original_text == "수학 공부":
                return _broad_assessment()
            return _clear_assessment()

        async def verify_generated_result(self, *_args, **_kwargs):
            raise AssertionError("not called")

        async def aclose(self):
            return None

    jev = RoutingJev()
    workflow_edit = GoalAssistanceWorkflow(Settings(_env_file=None), jev, ParaphrasingGenerator())
    first = await workflow_edit.run(GoalClarifyRequest(requestId="edit-1", goalText="수학 공부", conversationTurn=0))
    assert first.clarity_status is ClarityStatus.NEEDS_QUESTION

    edited = await workflow_edit.run(
        GoalClarifyRequest(requestId="edit-2", goalText="이차함수 그래프 문제 5개 풀기", conversationTurn=0)
    )
    assert jev.seen_goals == ["수학 공부", "이차함수 그래프 문제 5개 풀기"]
    assert edited.clarity_status is ClarityStatus.CLEAR
    assert edited.interpreted_goal == "이차함수 그래프 문제 5개 풀기"

    # 3) Q&A synthesis (previousAnswers non-empty, selectedGoalText None) uses LLM's synthesized goal
    class SynthesizingGenerator(FakeGoalGenerationClient):
        async def generate_profile(self, request):
            draft = await super().generate_profile(request)
            return draft.model_copy(update={"interpreted_goal": "이차함수 대칭축 문제 풀기"})

    workflow_qa = GoalAssistanceWorkflow(
        Settings(_env_file=None),
        FakeJevClient([_clear_assessment()]),
        SynthesizingGenerator(),
    )
    qa_req = GoalClarifyRequest(
        requestId="qa-1",
        goalText="수학 공부",
        conversationTurn=1,
        previousAnswers=[{"question": "어떤 단원을 공부할까요?", "answer": "이차함수 대칭축 문제 풀기"}],
    )
    qa_res = await workflow_qa.run(qa_req)
    assert qa_res.clarity_status is ClarityStatus.CLEAR
    assert qa_res.interpreted_goal == "이차함수 대칭축 문제 풀기"


@pytest.mark.parametrize("error_cls", [
    ModelUnavailableError,
    ModelConfigurationError,
    InvalidModelResponseError,
])
def test_clarify_route_returns_clear_with_direct_input_profile_when_claude_profile_fails(
    monkeypatch, error_cls,
):
    settings = Settings(
        _env_file=None,
        typesafe_api_key="test-jev-key",
        anthropic_api_key="test-claude-key",
    )
    monkeypatch.setattr(goal_routes, "get_settings", lambda: settings)

    class _ClearJevClient:
        def __init__(self, _settings):
            pass

        async def assess_goal(self, _request):
            return _clear_assessment()

        async def aclose(self):
            return None

    async def _failing_profile(self, _request):
        raise error_cls("simulated claude failure")

    monkeypatch.setattr(goal_routes, "TypeSafeJevClient", _ClearJevClient)
    monkeypatch.setattr(ClaudeGoalGenerationClient, "generate_profile", _failing_profile)

    app = create_app(api_key=KEY, classifier_factory=lambda: None, jev_goal_matcher_factory=lambda: None)
    with TestClient(app) as client:
        response = client.post(
            "/internal/v1/goals/clarify",
            headers={"Authorization": f"Bearer {KEY}"},
            json={
                "requestId": "req-fallback-profile",
                "goalText": "이차함수 그래프 문제 5개 풀기",
                "conversationTurn": 0,
                "previousAnswers": [],
            },
        )
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["clarityStatus"] == "CLEAR"
    assert data["interpretedGoal"] == "이차함수 그래프 문제 5개 풀기"
    draft = data["goalProfileDraft"]
    assert draft["originalText"] == "이차함수 그래프 문제 5개 풀기"
    assert draft["interpretedGoal"] == "이차함수 그래프 문제 5개 풀기"
    assert draft["mainTopic"] == "이차함수 그래프 문제 5개 풀기"
    assert draft["purpose"] == "OTHER"
    assert draft["coreTopics"] == ["이차함수 그래프 문제 5개 풀기"]
    assert draft["profileSource"] == "DIRECT_INPUT"


def test_confirmed_profile_endpoint_keeps_english_even_when_backend_sends_ko_locale(monkeypatch):
    settings = Settings(_env_file=None, anthropic_api_key="test-claude-key")
    monkeypatch.setattr("src.config.get_settings", lambda: settings)

    english_payload = {
        "originalText": "Solve 5 quadratic graph problems",
        "interpretedGoal": "Solve 5 quadratic graph problems",
        "mainTopic": "Quadratic function graphs",
        "purpose": "PROBLEM_SOLVING",
        "coreTopics": ["Quadratic vertex", "Axis of symmetry"],
        "supportingTopics": ["Parabola intercepts"],
        "expectedActivities": ["Solve five quadratic graph exercises"],
    }
    captured: dict[str, str] = {}

    async def _fake_parse(self, **kwargs):
        captured["prompt"] = kwargs["messages"][-1]["content"]
        return SimpleNamespace(stop_reason="end_turn", parsed_output=english_payload)

    monkeypatch.setattr("anthropic.resources.messages.AsyncMessages.parse", _fake_parse)

    app = create_app(api_key=KEY, classifier_factory=lambda: None, jev_goal_matcher_factory=lambda: None)
    with TestClient(app) as client:
        res = client.post(
            "/internal/v1/goals/profile",
            headers=HEADERS,
            json={"goalText": "Solve 5 quadratic graph problems", "locale": "ko-KR"},
        )
    assert res.status_code == 200
    assert '"outputLanguage": "English"' in captured["prompt"]
    profile = res.json()["goalProfile"]
    assert profile["mainTopic"] == "Quadratic function graphs"
    assert profile["coreTopics"] == ["Quadratic vertex", "Axis of symmetry"]


def test_jev_unclear_term_criteria_treats_ordinary_english_words_as_full_words():
    specs = build_goal_assessment_question_specs()
    false_criteria = specs["has_unclear_term"]["criteria"]["false"]
    for word in ("math", "code", "tree", "heap", "sort", "graph", "study"):
        assert word in false_criteria


def test_confirmed_korean_and_english_goals_match_relevant_study_screens():
    import numpy as np
    from src.models.screen_activity.jev_goal_matcher import JevGoalMatchResult

    class FakeEncoder:
        def __init__(self, similarities: dict[str, float]):
            self.similarities = similarities

        def embed(self, texts, *, role="passage"):
            if role == "query":
                out = {}
                for text in texts:
                    sim = self.similarities.get(text, 0.2)
                    out[text] = np.array([sim, np.sqrt(max(0.0, 1.0 - sim * sim)), 0.0], dtype=np.float32)
                return out
            return {text: np.array([1.0, 0.0, 0.0], dtype=np.float32) for text in texts}

    class FakeClassifier:
        def __init__(self, scores: dict[str, float]):
            self.encoder = FakeEncoder(scores)

        def predict(self, payloads):
            return [{"label": "STUDY", "scores": {"STUDY": 0.9, "OFF_TASK": 0.05, "UNCERTAIN": 0.05}, "decisionSource": "model"} for _ in payloads]

    class FakeJevJudge:
        def __init__(self, scores: dict[str, float], different_study: float):
            self.result = JevGoalMatchResult(scores, different_study, 0.96)

        async def judge(self, *, title, body, content_source, goals):
            return self.result

    goal_ko = ConfirmedGoal(
        goalId="g-math",
        goalVersion=1,
        text="이차함수 그래프 문제 5개 풀기",
        confirmed=True,
        goalProfile=GoalProfile(
            mainTopic="이차함수 그래프",
            purpose="PROBLEM_SOLVING",
            coreTopics=["꼭짓점 좌표", "대칭축"],
            expectedActivities=["이차함수 문제 풀이"],
        ),
    )
    body_math = (
        "이차함수 그래프에서 꼭짓점 좌표를 구한 뒤 대칭축 방정식을 세워 문제 5개를 차례로 풀어 봅니다. "
        "포물선의 볼록한 방향과 x절편을 함께 확인해 답을 검산합니다."
    )
    content_math = ContentInput(
        sessionId="s1",
        runId="r1",
        goalId="g-math",
        goalVersion=1,
        clientRunId="c1",
        sequence=1,
        navigationId="n1",
        observedAt=datetime(2026, 12, 8, 0, 0, tzinfo=timezone.utc),
        contentSource=ContentSource.CHROME_DOM,
        isActiveTarget=True,
        sessionStatus=SessionStatus.RUNNING,
        exclusionMode=ExclusionMode.NONE,
        contentType="DOCUMENT",
        pageTitle="이차함수 그래프 문제집",
        text=body_math,
        extractionStatus=ExtractionStatus.SUCCESS,
        isSensitive=False,
        isExcluded=False,
    )
    payload_math = {
        "contentSource": "CHROME_DOM",
        "metadata": {"pageTitle": "이차함수 그래프 문제집"},
        "contentPayload": {"text": body_math},
    }
    res_math = asyncio.run(
        match_goal_async(
            FakeClassifier({"이차함수 그래프 문제 5개 풀기": 0.91, "이차함수 그래프": 0.90}),
            content_math,
            payload_math,
            [goal_ko],
            jev_matcher=FakeJevJudge({"g-math": 0.93}, 0.05),
        )
    )
    assert res_math == ("g-math", "MATCHED")
    assert review_concept(FakeClassifier({}), content_math, payload_math, goal_ko) == "꼭짓점 좌표"


@pytest.mark.asyncio
async def test_profile_fallback_logs_warning_without_leaking_goal_and_preserves_clarifications(caplog):
    import logging

    class FailingProfileGenerator(FakeGoalGenerationClient):
        async def generate_profile(self, request):
            raise ModelConfigurationError("credit balance too low")

    # 1) Direct CLEAR outage logs WARNING without leaking goalText
    secret_goal = "이차함수 그래프 문제 5개 풀기"
    workflow1 = GoalAssistanceWorkflow(
        Settings(_env_file=None),
        FakeJevClient([_clear_assessment()]),
        FailingProfileGenerator(),
    )
    with caplog.at_level(logging.WARNING):
        res1 = await workflow1.run(GoalClarifyRequest(requestId="log-check", goalText=secret_goal, conversationTurn=0))
    assert res1.clarity_status is ClarityStatus.CLEAR
    assert res1.interpreted_goal == secret_goal
    assert any("ai.call.fail" in rec.message and "ModelConfigurationError" in rec.message for rec in caplog.records)
    assert all(secret_goal not in rec.message for rec in caplog.records)

    # 2) Fallback preserves original goal core alongside clarification answer when combined > max_len
    workflow2 = GoalAssistanceWorkflow(
        Settings(_env_file=None, english_goals_100_enabled=True),
        FakeJevClient([_clear_assessment(), _clear_assessment(), _clear_assessment()]),
        FailingProfileGenerator(),
    )
    res2 = await workflow2.run(
        GoalClarifyRequest(
            requestId="clarify-long",
            goalText="Study React",
            previousAnswers=[{"question": "Focus?", "answer": "Practice React hooks with sample app"}],
            conversationTurn=1,
        )
    )
    assert res2.interpreted_goal == "Study React - Practice React hooks with sample app"

    res2_en_over100 = await workflow2.run(
        GoalClarifyRequest(
            requestId="clarify-en-over100",
            goalText="Study Spring Security authentication filter chain architecture",
            previousAnswers=[{"question": "Focus?", "answer": "Implement JWT token validation and refresh logic"}],
            conversationTurn=1,
        )
    )
    assert len(res2_en_over100.interpreted_goal) <= 100
    assert res2_en_over100.interpreted_goal.startswith("Study Spring Security")
    assert "Implement JWT token validation and refresh logic" in res2_en_over100.interpreted_goal

    res2_ko_over40 = await workflow2.run(
        GoalClarifyRequest(
            requestId="clarify-ko-over40",
            goalText="리액트 상태 관리 공부하기",
            previousAnswers=[{"question": "범위?", "answer": "Context API로 전역 상태 관리 구현하기"}],
            conversationTurn=1,
        )
    )
    assert len(res2_ko_over40.interpreted_goal) <= 40
    assert res2_ko_over40.interpreted_goal.startswith("리액트 상태 관리 공부하기 - ")
    assert "Context API" in res2_ko_over40.interpreted_goal

    # 3) Multi-turn history + short-goal recovery on outage
    workflow3 = GoalAssistanceWorkflow(
        Settings(_env_file=None, english_goals_100_enabled=True),
        FakeJevClient([_clear_assessment(), _clear_assessment()]),
        FailingProfileGenerator(),
    )
    res3 = await workflow3.run(
        GoalClarifyRequest(
            requestId="multi-ans",
            goalText="Study programming",
            previousAnswers=[
                {"question": "Topic?", "answer": "React hooks"},
                {"question": "Activity?", "answer": "Build a demo"},
            ],
            conversationTurn=2,
        )
    )
    assert res3.interpreted_goal == "Study programming - React hooks - Build a demo"

    # When rollout flag is False (default), Q&A fallback caps at 40 chars while preserving original goal core
    workflow2_default = GoalAssistanceWorkflow(
        Settings(_env_file=None, english_goals_100_enabled=False),
        FakeJevClient([_clear_assessment()]),
        FailingProfileGenerator(),
    )
    res2_default = await workflow2_default.run(
        GoalClarifyRequest(
            requestId="clarify-default-40",
            goalText="Study React hooks",
            previousAnswers=[{"question": "Focus?", "answer": "Practice useEffect cleanup with sample app"}],
            conversationTurn=1,
        )
    )
    assert len(res2_default.interpreted_goal) <= 40
    assert res2_default.interpreted_goal.startswith("Study React hooks - ")

    res4 = await workflow3.run(
        GoalClarifyRequest(
            requestId="short-recover",
            goalText="C",
            previousAnswers=[
                {"question": "Topic?", "answer": "포인터 실습"},
                {"question": "Confirm?", "answer": "네"},
            ],
            conversationTurn=2,
        )
    )
    assert res4.interpreted_goal == "C - 포인터 실습"

    # 4) Multiline direct input normalizes newlines instead of discarding generated profile
    class ValidatingGenerator(FakeGoalGenerationClient):
        async def generate_profile(self, request):
            draft = await super().generate_profile(request)
            from src.prompts.goal_prompt import confirmed_user_goal_text
            from src.models.llm_client import _validate_goal_title
            title = _validate_goal_title(confirmed_user_goal_text(request))
            return draft.model_copy(update={"interpreted_goal": title, "profile_source": "EXPANDED"})

    workflow5 = GoalAssistanceWorkflow(
        Settings(_env_file=None),
        FakeJevClient([_clear_assessment()]),
        ValidatingGenerator(),
    )
    res5 = await workflow5.run(GoalClarifyRequest(requestId="newline-norm", goalText="React hooks\n실습", conversationTurn=0))
    assert res5.interpreted_goal == "React hooks 실습"
