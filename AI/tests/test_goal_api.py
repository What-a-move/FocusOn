import httpx
import pytest
from unittest.mock import AsyncMock, Mock

from src.analysis.goal_analyzer import GoalAssessment, GeneratedResultVerification
from src.api.routes import get_goal_workflow
from src.api.schemas import ClarityStatus
from src.config import Settings
from src.main import create_app
from src.models.errors import ModelConfigurationError, ModelUnavailableError
from src.models.fakes import FakeGoalGenerationClient, FakeJevClient
from src.workflow.goal_assistance import GoalAssistanceWorkflow
from src.api.schemas import GoalClarifyRequest
import src.api.goal_routes as routes


PASS = GeneratedResultVerification(0.95, 0.95, 0.95)


KEY = "local-test-key-only-0123456789abcdef"


async def post(app, payload, token=KEY):
    # ASGITransport does not run lifespan, so set the service key the lifespan would load.
    app.state.backend_api_key = KEY
    headers = {} if token is None else {"Authorization": f"Bearer {token}"}
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        return await client.post("/internal/v1/goals/clarify", json=payload, headers=headers)


@pytest.mark.asyncio
@pytest.mark.parametrize("token", [None, "wrong-key-0123456789abcdef-0123456789"])
async def test_clarify_requires_backend_service_key(token):
    app = create_app(classifier_factory=lambda: None)
    workflow = Mock()
    workflow.run = AsyncMock()
    factory = Mock(return_value=workflow)
    app.dependency_overrides[get_goal_workflow] = factory

    response = await post(app, {"requestId": "req-auth", "originalText": "캐싱 원리 학습"}, token=token)

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    factory.assert_not_called()
    workflow.run.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize(("token", "status"), [(None, 401), ("wrong-key", 401), (KEY, 422)])
async def test_clarify_authenticates_before_parsing_malformed_body(token, status):
    app = create_app(classifier_factory=lambda: None)
    app.state.backend_api_key = KEY
    factory = Mock()
    app.dependency_overrides[get_goal_workflow] = factory
    headers = {"Content-Type": "application/json"}
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post("/internal/v1/goals/clarify", content="{", headers=headers)

    assert response.status_code == status
    if status == 401:
        assert response.headers["www-authenticate"] == "Bearer"
    factory.assert_not_called()


@pytest.mark.asyncio
async def test_api_uses_camel_case_and_never_confirms_automatically():
    app = create_app(classifier_factory=lambda: None)
    workflow = GoalAssistanceWorkflow(
        Settings(),
        FakeJevClient(
            [GoalAssessment(0.9, 0.1, 0.1, 3, 0.9)],
            [PASS],
        ),
        FakeGoalGenerationClient(),
    )
    app.dependency_overrides[get_goal_workflow] = lambda: workflow

    response = await post(app, {"requestId": "req-1", "originalText": "캐싱 원리 학습"})

    assert response.status_code == 200
    body = response.json()["data"]
    assert body["clarityStatus"] == "CLEAR"
    assert body["requiresUserConfirmation"] is True
    assert "goalProfileDraft" in body
    assert "goal_profile_draft" not in body


@pytest.mark.asyncio
async def test_schema_validation_has_common_safe_error_shape():
    app = create_app(classifier_factory=lambda: None)
    response = await post(app, {"requestId": "req-2", "originalText": "   "})

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_ERROR"
    assert response.json()["retryable"] is False
    assert "   " not in response.text


@pytest.mark.asyncio
async def test_dynamic_length_validation_does_not_call_jev():
    app = create_app(classifier_factory=lambda: None)
    jev = FakeJevClient(
        [GoalAssessment(0.9, 0.1, 0.1, 3, 0.9)],
        [PASS],
    )
    workflow = GoalAssistanceWorkflow(
        Settings(goal_text_max_length=5), jev, FakeGoalGenerationClient()
    )
    app.dependency_overrides[get_goal_workflow] = lambda: workflow

    response = await post(app, {"requestId": "req-3", "originalText": "123456"})

    assert response.status_code == 422
    assert jev.assess_calls == 0


@pytest.mark.asyncio
async def test_model_outage_is_503_not_invalid():
    class DownJev:
        async def assess_goal(self, request):
            raise ModelUnavailableError("secret provider detail")

        async def aclose(self):
            return None

    app = create_app(classifier_factory=lambda: None)
    app.dependency_overrides[get_goal_workflow] = lambda: GoalAssistanceWorkflow(
        Settings(), DownJev(), FakeGoalGenerationClient()
    )

    response = await post(app, {"requestId": "req-4", "originalText": "React 학습"})

    assert response.status_code == 503
    body = response.json()
    assert body["code"] == "AI_UNAVAILABLE"
    assert body["retryable"] is True
    assert "secret provider detail" not in response.text


@pytest.mark.asyncio
async def test_missing_model_configuration_is_not_marked_retryable():
    class MisconfiguredJev:
        async def assess_goal(self, request):
            raise ModelConfigurationError("test-only configuration failure")

        async def aclose(self):
            return None

    app = create_app(classifier_factory=lambda: None)
    app.dependency_overrides[get_goal_workflow] = lambda: GoalAssistanceWorkflow(
        Settings(), MisconfiguredJev(), FakeGoalGenerationClient()
    )

    response = await post(app, {"requestId": "req-5", "originalText": "React 학습"})

    assert response.status_code == 503
    body = response.json()
    assert body["code"] == "AI_UNAVAILABLE"
    assert body["retryable"] is False
    assert body["details"]["fallbackAllowed"] is True


@pytest.mark.asyncio
async def test_agreed_fields_accept_answers_without_question_id_and_echo_session():
    app = create_app(classifier_factory=lambda: None)
    jev = FakeJevClient([GoalAssessment(0.9, 0.1, 0.1, 3, 0.9)], [PASS])
    app.dependency_overrides[get_goal_workflow] = lambda: GoalAssistanceWorkflow(
        Settings(), jev, FakeGoalGenerationClient()
    )
    response = await post(app, {
        "requestId": "req-contract",
        "goalText": "캐싱 원리 학습",
        "conversationTurn": 1,
        "clarificationSessionId": "test-dialog-1",
        "previousAnswers": [{"question": "어떤 범위인가요?", "answer": "캐시 갱신"}],
    })
    assert response.status_code == 200
    assert response.json()["data"]["clarificationSessionId"] == "test-dialog-1"
    request = jev.assessed_requests[0]
    assert request.original_text == "캐싱 원리 학습"
    assert request.clarification_answers[0].question_id is None
    serialized = request.model_dump(by_alias=True)
    assert serialized["previousAnswers"] == [{"question": "어떤 범위인가요?", "answer": "캐시 갱신"}]
    assert "goalText" in serialized
    assert "originalText" not in serialized
    assert "clarificationAnswers" not in serialized


@pytest.mark.asyncio
async def test_initial_request_leaves_id_issuance_to_backend():
    app = create_app(classifier_factory=lambda: None)
    app.dependency_overrides[get_goal_workflow] = lambda: GoalAssistanceWorkflow(
        Settings(), FakeJevClient([GoalAssessment(0.9, 0.1, 0.1, 3, 0.9)], [PASS]),
        FakeGoalGenerationClient(),
    )
    response = await post(app, {"requestId": "first", "goalText": "캐시 학습", "conversationTurn": 0, "previousAnswers": []})
    assert response.status_code == 200
    assert response.json()["data"]["clarificationSessionId"] is None


@pytest.mark.asyncio
@pytest.mark.parametrize("changes", [
    {"conversationTurn": -1}, {"conversationTurn": 3}, {"conversationTurn": True},
    {"conversationTurn": 1}, {"clarificationSessionId": " "},
    {"previousAnswers": [{"question": "?", "answer": "a"}] * 3},
    {"previousAnswers": [{"question": " ", "answer": "a"}], "conversationTurn": 1},
])
async def test_invalid_conversation_fields_are_rejected_before_workflow(changes):
    app = create_app(classifier_factory=lambda: None)
    workflow = Mock(run=AsyncMock())
    app.dependency_overrides[get_goal_workflow] = lambda: workflow
    payload = {"requestId": "invalid", "goalText": "캐시 학습", "conversationTurn": 0, "previousAnswers": []}
    response = await post(app, payload | changes)
    assert response.status_code == 422
    workflow.run.assert_not_called()


def test_canonical_requests_require_turn_and_openapi_advertises_new_names():
    from pydantic import ValidationError
    with pytest.raises(ValidationError):
        GoalClarifyRequest.model_validate({"requestId": "missing", "goalText": "캐시 학습"})
    properties = GoalClarifyRequest.model_json_schema()["properties"]
    assert {"goalText", "previousAnswers", "conversationTurn", "clarificationSessionId"} <= properties.keys()
    assert "conversationTurn" in GoalClarifyRequest.model_json_schema()["required"]


@pytest.mark.asyncio
async def test_http_dependency_disables_provider_retries_without_mutating_local_settings(monkeypatch):
    settings = Settings(goal_assistance_max_retries=2)
    jev = Mock(aclose=AsyncMock())
    generator = Mock(aclose=AsyncMock())
    make_jev = Mock(return_value=jev)
    make_generator = Mock(return_value=generator)
    monkeypatch.setattr(routes, "get_settings", lambda: settings)
    monkeypatch.setattr(routes, "TypeSafeJevClient", make_jev)
    monkeypatch.setattr(routes, "ClaudeGoalGenerationClient", make_generator)
    dependency = get_goal_workflow()
    await anext(dependency)
    await dependency.aclose()
    assert make_jev.call_args.args[0].goal_assistance_max_retries == 0
    assert make_generator.call_args.args[0].goal_assistance_max_retries == 0
    assert settings.goal_assistance_max_retries == 2
    jev.aclose.assert_awaited_once()
    generator.aclose.assert_awaited_once()


def test_confirmed_profile_uses_locale_and_does_not_require_goal_assessment(monkeypatch):
    from fastapi.testclient import TestClient
    import src.models.llm_client

    key = "local-test-key-only-0123456789abcdef"
    generator = FakeGoalGenerationClient()
    generator.generate_profile = AsyncMock(wraps=generator.generate_profile)
    generator.aclose = AsyncMock()
    monkeypatch.setattr(src.models.llm_client, "ClaudeGoalGenerationClient", lambda _: generator)
    app = create_app(api_key=key, classifier_factory=lambda: None)
    with TestClient(app) as client:
        path = "/internal/v1/goals/profile"
        payload = {"goalText": "리액트 카운터 만들기", "locale": "ko-KR"}
        assert client.post(path, json=payload).status_code == 401
        response = client.post(path, json=payload, headers={"Authorization": f"Bearer {key}"})

    assert response.status_code == 200
    profile = response.json()["goalProfile"]
    assert profile["mainTopic"] == payload["goalText"]
    assert "originalText" not in profile
    assert generator.generate_profile.await_args.args[0].locale == "ko-KR"


def test_confirmed_profile_enforces_100_char_max_length(monkeypatch):
    from fastapi.testclient import TestClient
    import src.models.llm_client

    key = "local-test-key-only-0123456789abcdef"
    generator = FakeGoalGenerationClient()
    generator.aclose = AsyncMock()
    monkeypatch.setattr(src.models.llm_client, "ClaudeGoalGenerationClient", lambda _: generator)
    app = create_app(api_key=key, classifier_factory=lambda: None)
    headers = {"Authorization": f"Bearer {key}"}
    path = "/internal/v1/goals/profile"

    english_100 = "A" * 100
    english_101 = "A" * 101
    korean_100 = "가" * 100
    korean_101 = "가" * 101

    with TestClient(app) as client:
        assert client.post(path, json={"goalText": english_100, "locale": "ko-KR"}, headers=headers).status_code == 200
        assert client.post(path, json={"goalText": english_101, "locale": "ko-KR"}, headers=headers).status_code == 422
        assert client.post(path, json={"goalText": korean_100, "locale": "ko-KR"}, headers=headers).status_code == 200
        assert client.post(path, json={"goalText": korean_101, "locale": "ko-KR"}, headers=headers).status_code == 422


@pytest.mark.asyncio
async def test_unexpected_validation_error_in_workflow_returns_502_not_500():
    from src.api.schemas import RecommendedGoal, RecommendedGoalBatch

    class BrokenBatchWorkflow:
        async def run(self, request):
            RecommendedGoalBatch(
                goals=[
                    RecommendedGoal(id="a", title="중복 제목", reason="이유1"),
                    RecommendedGoal(id="b", title="중복 제목", reason="이유2"),
                ]
            )

    app = create_app(classifier_factory=lambda: None)
    app.dependency_overrides[get_goal_workflow] = lambda: BrokenBatchWorkflow()

    response = await post(app, {"requestId": "req-dup", "originalText": "자료구조 공부하기"})

    assert response.status_code == 502
    body = response.json()
    assert body["code"] == "INVALID_MODEL_RESPONSE"
    assert body["retryable"] is True
    assert body["details"]["fallbackAllowed"] is True


def test_english_goals_100_flag_defaults_true_and_reads_backend_env(monkeypatch):
    monkeypatch.delenv("FOCUSON_ENGLISH_GOALS_100_ENABLED", raising=False)
    monkeypatch.delenv("ENGLISH_GOALS_100_ENABLED", raising=False)
    assert Settings(_env_file=None).english_goals_100_enabled is True
    monkeypatch.setenv("FOCUSON_ENGLISH_GOALS_100_ENABLED", "false")
    assert Settings(_env_file=None).english_goals_100_enabled is False
    monkeypatch.setenv("FOCUSON_ENGLISH_GOALS_100_ENABLED", "true")
    assert Settings(_env_file=None).english_goals_100_enabled is True
