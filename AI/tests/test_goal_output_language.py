import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from src.api.schemas import ClarityStatus, GoalClarifyRequest
from src.models.errors import InvalidModelResponseError, ModelUnavailableError
from src.models.llm_client import ClaudeGoalGenerationClient
from src.prompts.goal_prompt import candidate_prompt, profile_prompt, question_prompt, repair_prompt
from src.workflow.goal_assistance import GoalAssistanceWorkflow


def request_for(goal, selected=None, answers=()):
    return GoalClarifyRequest(
        requestId="language-test",
        goalText=goal,
        selectedGoalText=selected,
        previousAnswers=[
            {"question": q, "answer": a} for q, a in answers
        ],
        conversationTurn=len(answers),
    )


def response(payload):
    return SimpleNamespace(stop_reason="end_turn", parsed_output=payload)


def client_for(*results):
    client = ClaudeGoalGenerationClient.__new__(ClaudeGoalGenerationClient)
    client._model = "test-claude"
    client._max_tokens = 1200
    client._client = SimpleNamespace(messages=SimpleNamespace(parse=AsyncMock(side_effect=results)))
    client._question_parallelism = 1
    client._question_deadline_seconds = 1.0
    client._wait_for_fallback_deadline = False
    return client


@pytest.mark.parametrize(("goal", "selected", "expected"), [
    ("Learn React hooks", None, "English"),
    ("Build a login API with Spring", None, "English"),
    ("useEffect cleanup 공부 3!", None, "Korean"),
    ("리액트 개념 review (2)", None, "Korean"),
    ("스프링 시큐리티 JWT", None, "Korean"),
    ("리액트 useEffect", None, "Korean"),
    ("자료구조 B-Tree", None, "Korean"),
    ("리액트 공부", "Practice React hooks", "English"),
    ("React hooks", "React hooks 익히기", "Korean"),
])
def test_generation_prompts_use_the_goal_language(goal, selected, expected):
    request = request_for(goal, selected)
    status = ClarityStatus.NEEDS_SUGGESTION
    prompts = (
        candidate_prompt(request, status),
        profile_prompt(request),
        question_prompt(request, status),
        repair_prompt(request, "goal_profile", {}, ["length"]),
    )
    assert [json.loads(prompt)["outputLanguage"] for prompt in prompts] == [expected] * 4


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "invalid_title", ["a", "A" * 41, "A " * 20 + "B", "A\u00a0" + "A" * 39, "React 훅 연습"],
)
async def test_english_candidate_is_retried_in_english_and_accepts_40_characters(invalid_title):
    good_title = "Practice React hooks with a sample demo."
    assert len(good_title) == 40
    second_candidate = {"id": "g2", "title": "Read the useEffect guide", "reason": "Review one hook."}

    def batch(title):
        return {"goals": [{"id": "g1", "title": title, "reason": "Practice one skill."}, second_candidate]}

    client = client_for(response(batch(invalid_title)), response(batch(good_title)))
    result = await client.generate_candidates(request_for("Learn React hooks"), ClarityStatus.NEEDS_SUGGESTION)
    assert result.goals[0].title == good_title
    parse = client._client.messages.parse
    assert parse.await_count == 2
    repair = parse.await_args.kwargs["messages"][-1]["content"]
    assert "natural-language fields in English" in repair
    assert "including internal spaces" in repair


@pytest.mark.asyncio
async def test_generated_title_whitespace_is_normalized_before_length_check():
    client = client_for(response({"goals": [
        {"id": "g1", "title": "\u00a0" + "A" * 40, "reason": "Practice one skill."},
        {"id": "g2", "title": "Read the useEffect guide", "reason": "Review one hook."},
    ]}))
    result = await client.generate_candidates(request_for("Learn React hooks"), ClarityStatus.NEEDS_SUGGESTION)
    assert result.goals[0].title == "A" * 40


@pytest.mark.asyncio
async def test_english_profile_retries_when_an_activity_is_korean():
    profile = {
        "originalText": "Build a login API with Spring",
        "interpretedGoal": "Build a login API with Spring",
        "mainTopic": "Spring authentication",
        "purpose": "IMPLEMENTATION",
        "coreTopics": ["Login endpoints"],
        "supportingTopics": ["Request validation"],
        "expectedActivities": ["Test the login flow"],
    }
    client = client_for(response({**profile, "expectedActivities": ["로그인 테스트"]}), response(profile))
    result = await client.generate_profile(request_for(profile["originalText"]))
    assert result.model_dump(by_alias=True, include={"interpreted_goal", "main_topic", "core_topics",
                                                     "supporting_topics", "expected_activities"}) == {
        key: value for key, value in profile.items() if key not in {"originalText", "purpose"}
    }
    assert client._client.messages.parse.await_count == 2


@pytest.mark.asyncio
async def test_overlong_synthesized_final_goal_is_not_returned_after_retry():
    qa_request = request_for(
        "Study React",
        answers=[("What do you want to focus on?", "Practice React hooks with sample app")],
    )
    invalid_profile = {
        "originalText": "Study React",
        "interpretedGoal": "Practice React hooks with a sample app and notes",
        "mainTopic": "React hooks",
        "purpose": "IMPLEMENTATION",
    }
    client = client_for(response(invalid_profile), response(invalid_profile))
    with pytest.raises(InvalidModelResponseError):
        await client.generate_profile(qa_request)
    assert client._client.messages.parse.await_count == 2


@pytest.mark.asyncio
async def test_english_question_and_local_fallback_keep_question_and_options_in_english():
    question = {
        "id": "scope",
        "text": "Which React hook would you like to practice?",
        "options": [{"id": "state", "label": "State"}, {"id": "effect", "label": "Effects"}],
    }
    bad_question = {**question, "options": [question["options"][0], {"id": "effect", "label": "효과"}]}
    client = client_for(response(bad_question), response(question), ModelUnavailableError("mock provider failure"))
    request = request_for("Learn React hooks")
    result = await client.generate_question(request, ClarityStatus.NEEDS_QUESTION)
    assert result.text == question["text"]
    assert [option.label for option in result.options] == ["State", "Effects"]
    fallback = await client.generate_question(request, ClarityStatus.UNRECOGNIZED_TERM)
    assert fallback.text == "What does the term in your goal mean?"
    assert [option.label for option in fallback.options] == ["Technology or tool", "Learning activity"]


@pytest.mark.asyncio
async def test_korean_question_retries_english_option_labels():
    question = {
        "id": "scope", "text": "React에서 무엇을 연습할까요?",
        "options": [{"id": "state", "label": "useState 연습"}, {"id": "effect", "label": "useEffect 연습"}],
    }
    bad_question = {
        **question,
        "options": [{"id": "state", "label": "Read the guide"}, {"id": "effect", "label": "Build an example"}],
    }
    client = client_for(response(bad_question), response(question))
    result = await client.generate_question(request_for("React hooks 공부"), ClarityStatus.NEEDS_QUESTION)
    assert [option.label for option in result.options] == ["useState 연습", "useEffect 연습"]
    assert client._client.messages.parse.await_count == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(("field", "invalid_value"), [
    ("expectedActivities", ["Build a demo"]),
    ("mainTopic", "Ways to keep track of what went wrong in detail"),
    ("coreTopics", ["Keep track of errors across multiple layers"]),
    ("supportingTopics", ["Learn the recovery methods in detail now"]),
])
async def test_korean_profile_localizes_long_descriptions_and_keeps_tech_names(field, invalid_value):
    profile = {
        "originalText": "스프링 시큐리티 JWT",
        "interpretedGoal": "스프링 시큐리티 JWT",
        "mainTopic": "Spring Security JWT",
        "purpose": "IMPLEMENTATION",
        "coreTopics": ["Spring Security", "JWT 토큰 검증"],
        "supportingTopics": ["OncePerRequestFilter"],
        "expectedActivities": ["JWT 필터 구현하기"],
    }
    bad_profile = {**profile, field: invalid_value}
    client = client_for(response(bad_profile), response(profile))
    result = await client.generate_profile(request_for(profile["originalText"]))
    assert result.main_topic == "Spring Security JWT"
    assert result.core_topics == profile["coreTopics"]
    assert result.expected_activities == profile["expectedActivities"]
    assert client._client.messages.parse.await_count == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(("language", "wrong_language"), [
    ("English", "어떤 범위를 다룰까요?"),
    ("English", "What part of React フック do you want to practice?"),
    ("English", "Какой раздел вы хотите изучить?"),
    ("Korean", "What would you like to learn?"),
])
async def test_stream_does_not_emit_wrong_language_preview(language, wrong_language):
    class Stream:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def __aiter__(self):
            yield SimpleNamespace(
                type="content_block_delta",
                delta=SimpleNamespace(type="text_delta", text='{"text":"' + wrong_language),
            )

        async def get_final_message(self):
            return response({
                "id": "scope", "text": wrong_language,
                "options": [{"id": "state", "label": "상태"}, {"id": "effect", "label": "효과"}],
            })

    client = client_for()
    client._client.messages.stream = lambda **_kwargs: Stream()
    previews = []
    with pytest.raises(InvalidModelResponseError):
        await client._stream_question("prompt", previews.append, language)
    assert previews == []


@pytest.mark.asyncio
async def test_english_invalid_goal_guidance_is_localized():
    result = await GoalAssistanceWorkflow._build_invalid_response(
        None, {"request": request_for("not a learning goal")}
    )
    assert result["response"].invalid_reason == "Please revise this so it describes a learning goal."


def test_question_text_allows_ordinary_sql_select_from_and_rejects_choice_lists():
    from src.models.llm_client import _validate_question_text

    _validate_question_text("What data do you want to select from the table?")
    for bad in (
        "Which option do you want to select from the list?",
        "Choose from the following options to focus on.",
    ):
        with pytest.raises(ValueError):
            _validate_question_text(bad)


@pytest.mark.asyncio
@pytest.mark.parametrize(("field", "invalid_value"), [
    ("mainTopic", "React フック"),
    ("coreTopics", ["React состояние"]),
    ("supportingTopics", ["React 狀態"]),
])
async def test_english_profile_retries_non_latin_topics_and_preserves_original(field, invalid_value):
    goal = "Learn React hooks"
    profile = {
        "originalText": "Rewritten by the provider",
        "interpretedGoal": goal,
        "mainTopic": "React hooks",
        "purpose": "IMPLEMENTATION",
        "coreTopics": ["React state"],
        "supportingTopics": ["Café app", "Éà"],
        "expectedActivities": ["Build a demo"],
    }
    invalid_profile = {**profile, field: invalid_value}
    client = client_for(response(invalid_profile), response(profile))

    result = await client.generate_profile(request_for(goal))

    assert result.original_text == goal
    assert result.interpreted_goal == goal
    assert result.supporting_topics == ["Café app", "Éà"]
    assert client._client.messages.parse.await_count == 2


@pytest.mark.asyncio
async def test_english_stream_and_final_output_accept_the_same_latin_letters():
    question = "Éà?"

    class Stream:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def __aiter__(self):
            yield SimpleNamespace(
                type="content_block_delta",
                delta=SimpleNamespace(type="text_delta", text='{"text":"' + question + '"}'),
            )

        async def get_final_message(self):
            return response({
                "id": "scope", "text": question,
                "options": [{"id": "scope", "label": "Scope"}, {"id": "result", "label": "Result"}],
            })

    client = client_for()
    client._client.messages.stream = lambda **_kwargs: Stream()
    previews = []
    result = await client._stream_question("prompt", previews.append, "English")

    assert result.text == question
    assert previews == [question]
