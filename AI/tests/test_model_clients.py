import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from anthropic import APIConnectionError

from src.api.schemas import (
    ClarityStatus,
    ClarificationQuestion,
    GoalClarifyRequest,
    GoalQuestionOption,
    RecommendedGoal,
)
from src.analysis.goal_analyzer import GoalAssessment
from src.analysis.goal_assessment_contract import (
    build_goal_assessment_question_specs,
    build_goal_assessment_state,
)
from src.config import Settings
from src.models.jev_client import TypeSafeJevClient
from src.models.laya_client import LayaComparisonClient
from src.models.langsmith_tracing import (
    RAW_GOAL_TEXT_ENV,
    summarize_goal_request,
    trace_goal_assessment_outputs,
)
from src.models.errors import (
    InvalidModelResponseError,
    ModelConfigurationError,
    ModelUnavailableError,
)
from src.models.llm_client import ClaudeGoalGenerationClient
from src.prompts.goal_prompt import (
    SYSTEM_PROMPT,
    candidate_prompt,
    profile_prompt,
    question_prompt,
    repair_prompt,
)


class CapturingSystemOne:
    def __init__(self, response):
        self.response = response
        self.calls = []

    async def system_one(self, **kwargs):
        self.calls.append(kwargs)
        return self.response


def noul(value):
    return SimpleNamespace(noul=value)


def test_langsmith_goal_trace_is_redacted_by_default(monkeypatch):
    monkeypatch.delenv(RAW_GOAL_TEXT_ENV, raising=False)
    request = GoalClarifyRequest(
        request_id="req-trace",
        original_text="React Query 캐시 무효화 구현하기",
    )

    trace_input = summarize_goal_request(request)

    assert trace_input["traceInputMode"] == "redacted"
    assert "originalText" not in trace_input


def test_langsmith_goal_trace_can_include_raw_local_test_input(monkeypatch):
    monkeypatch.setenv(RAW_GOAL_TEXT_ENV, "true")
    request = GoalClarifyRequest.model_validate(
        {
            "requestId": "req-trace",
            "originalText": "React Query 캐시 무효화 구현하기",
            "selectedGoalText": "React Query staleTime 학습",
            "clarificationAnswers": [
                {
                    "questionId": "scope",
                    "question": "무엇을 구현하나요?",
                    "answer": "invalidateQueries 호출 흐름",
                }
            ],
        }
    )

    trace_input = summarize_goal_request(request)

    assert trace_input["traceInputMode"] == "raw_goal_text"
    assert trace_input["originalText"] == request.original_text
    assert trace_input["selectedGoalText"] == request.selected_goal_text
    assert trace_input["clarificationAnswers"][0]["answer"] == "invalidateQueries 호출 흐름"


def test_langsmith_goal_trace_includes_the_router_status():
    trace_output = trace_goal_assessment_outputs(
        GoalAssessment(0.9, 0.1, 0.1, 2.0, 0.9)
    )

    assert trace_output["routerStatus"] == ClarityStatus.CLEAR


def test_direct_provider_keys_configure_official_clients():
    settings = Settings(
        _env_file=None,
        typesafe_api_key="direct-typesafe-test-key",
        ANTHROPIC_API_KEY="direct-claude-test-key",
    )

    jev = TypeSafeJevClient(settings)
    generator = ClaudeGoalGenerationClient(settings)

    assert jev._client is not None
    assert jev._client._config.base_url == "https://api.typesafe.ai"
    assert jev._client._config.default_model == "jev-latest"
    assert jev._client._config.api_key == "direct-typesafe-test-key"
    assert generator._client is not None
    assert str(generator._client.base_url) == "https://api.anthropic.com"
    assert generator._client.api_key == "direct-claude-test-key"
    assert generator._model == "claude-haiku-4-5-20251001"
    assert generator._max_tokens == 1200


def test_claude_key_alias_and_standard_key_precedence(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setenv("CLAUDE_API_KEY", "alias-test-key")
    assert Settings(_env_file=None).anthropic_api_key.get_secret_value() == "alias-test-key"
    monkeypatch.setenv("ANTHROPIC_API_KEY", "standard-test-key")
    assert Settings(_env_file=None).anthropic_api_key.get_secret_value() == "standard-test-key"


def test_rule_based_question_window_is_at_least_ten_seconds(monkeypatch):
    monkeypatch.delenv("CLAUDE_QUESTION_DEADLINE_SECONDS", raising=False)
    assert Settings(_env_file=None).claude_question_deadline_seconds == 10
    with pytest.raises(ValueError):
        Settings(_env_file=None, claude_question_deadline_seconds=9.9)


@pytest.mark.asyncio
async def test_initial_jev_assessment_sends_four_typed_questions_in_one_call():
    response = SimpleNamespace(
        answers={
            "is_usable_goal": noul(0.9),
            "has_multiple_main_goals": noul(0.1),
            "has_unclear_term": noul(0.2),
            "specificity_level": SimpleNamespace(score=2, confidence=0.8),
        },
    )
    transport = CapturingSystemOne(response)
    client = TypeSafeJevClient.__new__(TypeSafeJevClient)
    client._client = transport

    result = await client.assess_goal(
        GoalClarifyRequest(request_id="req", original_text="rq 캐싱")
    )

    assert result.is_usable_goal == 0.9
    assert len(transport.calls) == 1
    request = GoalClarifyRequest(request_id="req", original_text="rq 캐싱")
    assert transport.calls[0]["state"] == build_goal_assessment_state(request)
    assert set(transport.calls[0]["questions"]) == {
        "is_usable_goal", "has_multiple_main_goals", "has_unclear_term", "specificity_level"
    }
    unclear_term_question = transport.calls[0]["questions"]["has_unclear_term"]
    assert "abbreviation, shorthand" in unclear_term_question.instructions
    assert "typo, or slang" in unclear_term_question.instructions
    assert "컴네" in unclear_term_question.criteria["true"]
    assert "운체" in unclear_term_question.criteria["true"]
    assert "SQLD" in unclear_term_question.criteria["false"]
    assert "ADsP" in unclear_term_question.criteria["false"]
    assert "코테" in unclear_term_question.criteria["false"]
    specificity_question = transport.calls[0]["questions"]["specificity_level"]
    assert "specific and actionable" in specificity_question.instructions
    assert "Missing essential topic" in specificity_question.criteria[1]
    assert "generic verb" in specificity_question.criteria[2]
    assert "specific subtopic" in specificity_question.criteria[3]
    usable_question = transport.calls[0]["questions"]["is_usable_goal"]
    assert "meaningfully perform or study" in usable_question.instructions
    assert "spreadsheet/Excel" in usable_question.instructions
    assert "everyday cooking recipes" in usable_question.instructions
    assert "A learnable topic" in usable_question.criteria["true"]
    assert "컴퓨터활용능력" in usable_question.criteria["true"]
    assert "developer resume" in usable_question.criteria["true"]
    assert "non-IT school or humanities" in usable_question.criteria["false"]
    assert "pure math or statistics" in usable_question.criteria["false"]
    assert "foreign language study" in usable_question.criteria["false"]
    assert "recipes" in usable_question.criteria["false"]
    assert "YouTube watching" in usable_question.criteria["false"]
    assert "video game" in usable_question.criteria["false"]


def test_laya_uses_the_same_state_and_question_contract_as_jev(monkeypatch):
    class Agent:
        def __init__(self):
            self.state = None
            self.questions = None

        def predict(self, state, questions):
            self.state = state
            self.questions = questions
            return {
                "answers": {
                    "is_usable_goal": {"noul": 0.91},
                    "has_multiple_main_goals": {"noul": 0.08},
                    "has_unclear_term": {"noul": 0.05},
                    "specificity_level": {"score": 2.0, "confidence": 0.72},
                }
            }

    agent = Agent()
    monkeypatch.setattr(
        LayaComparisonClient,
        "_load_agent",
        staticmethod(lambda _model: agent),
    )
    request = GoalClarifyRequest(request_id="req-laya", original_text="상태 관리 공부")

    result = LayaComparisonClient(Settings()).assess_goal(request)

    assert agent.state == build_goal_assessment_state(request)
    assert agent.questions == build_goal_assessment_question_specs()
    assert result.specificity_confidence == 0.72


@pytest.mark.asyncio
async def test_generated_result_verification_uses_three_noul_questions_together():
    response = SimpleNamespace(
        answers={
            "preserves_user_intent": noul(0.9),
            "contains_one_goal": noul(0.8),
            "is_specific_enough": noul(0.7),
        }
    )
    transport = CapturingSystemOne(response)
    client = TypeSafeJevClient.__new__(TypeSafeJevClient)
    client._client = transport

    result = await client.verify_generated_result(
        GoalClarifyRequest(request_id="req", original_text="캐싱 학습"),
        {"title": "React Query 캐싱 학습"},
        "recommended_goal",
    )

    assert result.is_specific_enough == 0.7
    assert len(transport.calls) == 1
    assert set(transport.calls[0]["questions"]) == {
        "preserves_user_intent", "contains_one_goal", "is_specific_enough"
    }
    assert "preserve the user's intended learning topic" in transport.calls[0]["questions"]["preserves_user_intent"].instructions


def test_profile_prompt_requires_the_latest_answer_to_refine_the_goal():
    request = GoalClarifyRequest.model_validate(
        {
            "requestId": "req-answer",
            "originalText": "상태 관리",
            "clarificationAnswers": [
                {
                    "questionId": "scope",
                    "question": "어떤 상태 관리를 할까요?",
                    "answer": "React Context API로 전역 상태 구현",
                }
            ],
        }
    )

    payload = json.loads(profile_prompt(request))

    assert payload["context"]["clarificationAnswers"][0]["answer"] == (
        "React Context API로 전역 상태 구현"
    )
    assert any("latest clarification answer" in item for item in payload["requirements"])

    candidate_payload = json.loads(
        candidate_prompt(request, ClarityStatus.NEEDS_SUGGESTION)
    )
    assert any(
        "latest clarification answer" in item
        for item in candidate_payload["requirements"]
    )


@pytest.mark.asyncio
async def test_claude_schema_failure_is_repaired_at_most_once():
    class Structured:
        def __init__(self):
            self.calls = 0

        async def parse(self, **kwargs):
            assert kwargs["output_format"] is RecommendedGoal
            assert kwargs["model"] == "test-claude"
            assert kwargs["max_tokens"] == 1200
            self.calls += 1
            if self.calls == 1:
                result = {"id": "missing-required-fields"}
            else:
                result = {"id": "goal-1", "title": "캐싱 학습", "reason": "범위를 명확히 함"}
                assert len(kwargs["messages"]) == 2
            return SimpleNamespace(stop_reason="end_turn", parsed_output=result)

    structured = Structured()
    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._client = SimpleNamespace(messages=structured)
    client._model = "test-claude"
    client._max_tokens = 1200

    result = await client._generate(RecommendedGoal, "safe prompt")

    assert result.title == "캐싱 학습"
    assert structured.calls == 2


@pytest.mark.asyncio
async def test_claude_official_sdk_sends_schema_and_validates_response():
    from anthropic import AsyncAnthropic

    def respond(request):
        payload = json.loads(request.content)
        assert request.url.host == "api.anthropic.com"
        assert request.url.path == "/v1/messages"
        assert request.headers["x-api-key"] == "fake-key"
        assert payload["output_config"]["format"]["type"] == "json_schema"
        assert payload["system"]
        return httpx.Response(200, json={
            "id": "msg-test", "type": "message", "role": "assistant",
            "model": "test-claude", "stop_reason": "end_turn", "stop_sequence": None,
            "content": [{"type": "text", "text": json.dumps({
                "id": "goal-1", "title": "캐싱 학습", "reason": "범위를 명확히 함",
            })}],
            "usage": {"input_tokens": 10, "output_tokens": 20},
        })

    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._model = "test-claude"
    client._max_tokens = 1200
    client._client = AsyncAnthropic(
        api_key="fake-key", max_retries=0,
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(respond)),
    )
    transport = client._client
    try:
        assert (await client._generate(RecommendedGoal, "safe prompt")).id == "goal-1"
    finally:
        await client.aclose()
    assert transport.is_closed()


@pytest.mark.asyncio
@pytest.mark.parametrize("status, expected", [
    (400, ModelConfigurationError), (401, ModelConfigurationError),
    (402, ModelConfigurationError), (403, ModelConfigurationError),
    (404, ModelConfigurationError), (429, ModelUnavailableError),
    (500, ModelUnavailableError), (529, ModelUnavailableError),
])
async def test_claude_provider_failures_keep_safe_retry_semantics(status, expected):
    from anthropic import AsyncAnthropic

    def respond(_request):
        return httpx.Response(status, json={
            "type": "error", "error": {"type": "api_error", "message": "private-provider-body"},
        })

    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._model = "test-claude"
    client._max_tokens = 1200
    client._client = AsyncAnthropic(
        api_key="fake-key", max_retries=0,
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(respond)),
    )
    try:
        with pytest.raises(expected) as error:
            await client._generate(RecommendedGoal, "safe prompt")
        assert "private-provider-body" not in str(error.value)
    finally:
        await client.aclose()


@pytest.mark.asyncio
@pytest.mark.parametrize("stop_reason", ["max_tokens", "refusal"])
async def test_claude_rejects_incomplete_results_after_one_repair(stop_reason):
    parse = AsyncMock(return_value=SimpleNamespace(
        stop_reason=stop_reason,
        parsed_output={"id": "goal-1", "title": "캐싱 학습", "reason": "범위 확인"},
    ))
    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._model = "test-claude"
    client._max_tokens = 1200
    client._client = SimpleNamespace(messages=SimpleNamespace(parse=parse))
    with pytest.raises(InvalidModelResponseError):
        await client._generate(RecommendedGoal, "safe prompt")
    assert parse.await_count == 2


@pytest.mark.asyncio
async def test_claude_missing_key_does_not_fall_back_to_revoked_openai_key(monkeypatch):
    for name in ("ANTHROPIC_API_KEY", "CLAUDE_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("OPENAI_API_KEY", "revoked-test-key")
    client = ClaudeGoalGenerationClient(Settings(_env_file=None))
    with pytest.raises(ModelConfigurationError):
        await client._generate(RecommendedGoal, "safe prompt")
    assert client._client is None


@pytest.mark.asyncio
async def test_claude_connection_failure_is_retryable_and_client_can_close_twice():
    parse = AsyncMock(side_effect=APIConnectionError(
        request=httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    ))
    transport = SimpleNamespace(messages=SimpleNamespace(parse=parse), close=AsyncMock())
    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._model = "test-claude"
    client._max_tokens = 1200
    client._client = transport
    with pytest.raises(ModelUnavailableError):
        await client._generate(RecommendedGoal, "safe prompt")
    await client.aclose()
    await client.aclose()
    transport.close.assert_awaited_once()


def question(text: str) -> ClarificationQuestion:
    return ClarificationQuestion(
        id="scope",
        text=text,
        options=[
            GoalQuestionOption(id="concept", label="개념 학습"),
            GoalQuestionOption(id="practice", label="직접 구현"),
        ],
    )


@pytest.mark.asyncio
async def test_parallel_question_generation_returns_first_valid_result():
    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._client = object()
    client._question_parallelism = 2
    client._question_deadline_seconds = 10.0
    calls = 0
    cancelled = []

    async def generate(_schema, _prompt, _language="Korean"):
        nonlocal calls
        calls += 1
        call_number = calls
        try:
            await asyncio.sleep(0.01 if call_number == 1 else 1)
            return question(f"질문 {call_number}")
        except asyncio.CancelledError:
            cancelled.append(call_number)
            raise

    client._generate = generate

    result = await client.generate_question(
        GoalClarifyRequest(request_id="req", original_text="React Query 학습"),
        ClarityStatus.NEEDS_QUESTION,
    )

    assert calls == 2
    assert result.text == "질문 1"
    assert cancelled == [2]


@pytest.mark.asyncio
async def test_parallel_question_generation_skips_previously_answered_question():
    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._client = object()
    client._question_parallelism = 2
    client._question_deadline_seconds = 10.0
    calls = 0

    async def generate(_schema, _prompt, _language="Korean"):
        nonlocal calls
        calls += 1
        call_number = calls
        await asyncio.sleep(0.01 * call_number)
        return question(
            "무엇을 만들까요?" if call_number == 1 else "어떤 범위를 다룰까요?"
        )

    client._generate = generate
    request = GoalClarifyRequest.model_validate(
        {
            "requestId": "req",
            "originalText": "React Query 학습",
            "clarificationAnswers": [
                {
                    "questionId": "previous",
                    "question": "무엇을 만들까요?",
                    "answer": "캐시 무효화",
                }
            ],
        }
    )

    result = await client.generate_question(request, ClarityStatus.NEEDS_QUESTION)

    assert result.text == "어떤 범위를 다룰까요?"


@pytest.mark.asyncio
async def test_parallel_question_generation_falls_back_if_both_repeat_prior_question():
    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._client = object()
    client._question_parallelism = 2
    client._question_deadline_seconds = 0.03

    async def generate(_schema, _prompt, _language="Korean"):
        return question("무엇을 만들까요?")

    client._generate = generate
    request = GoalClarifyRequest.model_validate(
        {
            "requestId": "req",
            "originalText": "React Query 학습",
            "clarificationAnswers": [
                {
                    "questionId": "previous",
                    "question": "무엇을 만들까요?",
                    "answer": "캐시 무효화",
                }
            ],
        }
    )

    started = asyncio.get_running_loop().time()
    result = await client.generate_question(request, ClarityStatus.NEEDS_QUESTION)

    assert result.id == "fallback-2"
    assert result.text != "무엇을 만들까요?"
    assert asyncio.get_running_loop().time() - started >= 0.03


@pytest.mark.asyncio
async def test_streamed_question_emits_text_before_validated_result():
    class Stream:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def __aiter__(self):
            yield SimpleNamespace(
                type="content_block_delta",
                delta=SimpleNamespace(type="text_delta", text='{"id":"scope","text":"어떤'),
            )
            yield SimpleNamespace(
                type="content_block_delta",
                delta=SimpleNamespace(type="text_delta", text=' 범위를 다룰까요?","options":[]}'),
            )

        async def get_final_message(self):
            return SimpleNamespace(stop_reason="end_turn", parsed_output=question("어떤 범위를 다룰까요?"))

    class Messages:
        def stream(self, **kwargs):
            assert kwargs["output_format"] is ClarificationQuestion
            assert kwargs["model"] == "test-claude"
            return Stream()

    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._client = SimpleNamespace(messages=Messages())
    client._model = "test-claude"
    client._max_tokens = 1200
    previews = []

    result = await client._stream_question("safe prompt", previews.append)

    assert previews == ["어떤", "어떤 범위를 다룰까요?"]
    assert result.text == "어떤 범위를 다룰까요?"


@pytest.mark.asyncio
async def test_question_returns_local_fallback_after_deadline():
    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._client = object()
    client._question_parallelism = 2
    client._question_deadline_seconds = 0.02

    async def slow_generate(_schema, _prompt, _language="Korean"):
        await asyncio.sleep(1)
        return question("늦은 질문")

    client._generate = slow_generate
    result = await client.generate_question(
        GoalClarifyRequest(request_id="req", original_text="React Query 학습"),
        ClarityStatus.NEEDS_QUESTION,
    )

    assert result.id == "fallback-1"
    assert result.allow_custom_answer is True
    assert len(result.options) == 2


@pytest.mark.asyncio
async def test_question_returns_local_fallback_when_provider_is_unavailable():
    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._client = object()
    client._question_parallelism = 2
    client._question_deadline_seconds = 0.03

    async def unavailable_generate(_schema, _prompt, _language="Korean"):
        raise ModelUnavailableError("테스트 연결 실패")

    client._generate = unavailable_generate
    started = asyncio.get_running_loop().time()
    result = await client.generate_question(
        GoalClarifyRequest(request_id="req", original_text="React Query 학습"),
        ClarityStatus.NEEDS_QUESTION,
    )

    assert result.id == "fallback-1"
    assert asyncio.get_running_loop().time() - started >= 0.03


def test_question_prompt_enforces_haeyoche_and_forbids_choice_references():
    request = GoalClarifyRequest(request_id="req", original_text="ds 힙 정리하기")

    assert "haeyoche" in SYSTEM_PROMPT
    assert "~습니다" in SYSTEM_PROMPT

    term_payload = json.loads(question_prompt(request, ClarityStatus.UNRECOGNIZED_TERM))
    term_reqs = " ".join(term_payload["requirements"])
    assert "다음 중" in term_reqs
    assert "haeyoche" in term_reqs
    assert "yes/no" in term_reqs

    scope_payload = json.loads(question_prompt(request, ClarityStatus.NEEDS_QUESTION))
    scope_reqs = " ".join(scope_payload["requirements"])
    assert "다음 중" in scope_reqs
    assert "open-ended" in scope_reqs


def test_repair_prompt_includes_existing_titles_when_supplied():
    request = GoalClarifyRequest(request_id="req", original_text="자료구조 공부하기")
    candidate_payload = json.loads(
        candidate_prompt(request, ClarityStatus.NEEDS_SUGGESTION)
    )
    candidate_reqs = " ".join(candidate_payload["requirements"])
    assert "2 to 40 characters" in candidate_reqs
    assert "haeyoche" in candidate_reqs
    assert "clearly different" in candidate_reqs

    payload = json.loads(
        repair_prompt(
            request,
            "recommended_goal",
            {"id": "g1", "title": "자료구조 정리", "reason": "범위 확인"},
            ["is_specific_enough"],
            existing_titles=["자료구조 스택 개념 정리하기"],
        )
    )

    assert payload["existingTitles"] == ["자료구조 스택 개념 정리하기"]
    assert any("existingTitles" in item for item in payload["requirements"])


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bad_text",
    [
        "다음 중 어떤 것을 정리하려고 하시나요?",
        "'ds 힙'이 무엇을 의미하는지 확인하고 싶습니다.",
        "'ds 힙'은 어떤 뜻입니까?",
        "어떤 범위를 공부하십니까?",
        "구체적인 범위를 알려주시기 바랍니다.",
    ],
)
async def test_claude_rejects_choice_reference_and_formal_question_then_repairs(bad_text):
    class Structured:
        def __init__(self):
            self.calls = 0

        async def parse(self, **kwargs):
            self.calls += 1
            text = bad_text if self.calls == 1 else "'ds 힙'은 자료구조의 힙(Heap)을 뜻하는 게 맞나요?"
            return SimpleNamespace(
                stop_reason="end_turn",
                parsed_output={
                    "id": "term-1",
                    "text": text,
                    "options": [
                        {"id": "yes", "label": "맞아요"},
                        {"id": "no", "label": "아니에요"},
                    ],
                    "allowCustomAnswer": True,
                },
            )

    structured = Structured()
    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._client = SimpleNamespace(messages=structured)
    client._model = "test-claude"
    client._max_tokens = 1200

    result = await client._generate(ClarificationQuestion, "safe prompt")

    assert structured.calls == 2
    assert result.text == "'ds 힙'은 자료구조의 힙(Heap)을 뜻하는 게 맞나요?"


@pytest.mark.asyncio
async def test_streamed_question_rejects_formal_and_choice_reference_text():
    class Stream:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def __aiter__(self):
            if False:
                yield None

        async def get_final_message(self):
            return SimpleNamespace(
                stop_reason="end_turn",
                parsed_output=question("'ds 힙'은 어떤 뜻입니까?"),
            )

    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._client = SimpleNamespace(messages=SimpleNamespace(stream=lambda **_kwargs: Stream()))
    client._model = "test-claude"
    client._max_tokens = 1200

    with pytest.raises(InvalidModelResponseError):
        await client._stream_question("safe prompt", lambda _preview: None)


def test_fallback_questions_comply_with_haeyoche_and_standalone_rules():
    from src.models.llm_client import _validate_question_text

    base_request = GoalClarifyRequest(request_id="req", original_text="ds 힙 정리하기")
    for status in (ClarityStatus.UNRECOGNIZED_TERM, ClarityStatus.NEEDS_QUESTION):
        first = ClaudeGoalGenerationClient._fallback_question(base_request, status)
        _validate_question_text(first.text)
        second_request = GoalClarifyRequest.model_validate(
            {
                "requestId": "req-2",
                "originalText": "ds 힙 정리하기",
                "clarificationAnswers": [{"question": first.text, "answer": "자료구조"}],
            }
        )
        second = ClaudeGoalGenerationClient._fallback_question(second_request, status)
        _validate_question_text(second.text)
        third_request = GoalClarifyRequest.model_validate(
            {
                "requestId": "req-3",
                "originalText": "ds 힙 정리하기",
                "clarificationAnswers": [
                    {"question": first.text, "answer": "자료구조"},
                    {"question": second.text, "answer": "힙"},
                ],
            }
        )
        third = ClaudeGoalGenerationClient._fallback_question(third_request, status)
        _validate_question_text(third.text)


def test_unclear_term_criteria_accept_common_acronyms_and_flag_shorthand():
    """Regression for #427 + developer policy: standard acronyms/certs/코테 pass; informal shorthands ask."""
    from src.analysis.goal_assessment_contract import build_goal_assessment_question_specs

    import re

    criteria = build_goal_assessment_question_specs()["has_unclear_term"]["criteria"]

    def names(term, text):
        return re.search(rf"(?<![\w]){re.escape(term)}(?![\w])", text) is not None

    for acronym in ("DB", "OS", "UI", "API", "CSS", "HTTP", "AWS", "ORM", "JPA", "SQLD", "ADsP", "DP", "BFS", "DFS", "코테"):
        assert names(acronym, criteria["false"])
        assert not names(acronym, criteria["true"])
    for shorthand in ("ds", "rq", "fe", "be", "자구", "컴구", "컴네", "운체", "알고"):
        assert names(shorthand, criteria["true"])
        assert not names(shorthand, criteria["false"])
