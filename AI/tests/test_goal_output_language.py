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
    ("React 状態", None, "English"),
])
def test_generation_prompts_use_the_goal_language(goal, selected, expected):
    request = request_for(goal, selected)
    status = ClarityStatus.NEEDS_SUGGESTION
    # Default rollout flag (False) caps generated prompts at 40 chars until Backend enables 100.
    prompts_default = (
        candidate_prompt(request, status),
        profile_prompt(request),
        question_prompt(request, status),
        repair_prompt(request, "goal_profile", {}, ["length"]),
    )
    assert [json.loads(prompt)["outputLanguage"] for prompt in prompts_default] == [expected] * 4
    for prompt in (prompts_default[0], prompts_default[1], prompts_default[3]):
        assert any("2 to 40 characters" in item for item in json.loads(prompt)["requirements"])

    prompts_100 = (
        candidate_prompt(request, status, english_100_enabled=True),
        profile_prompt(request, english_100_enabled=True),
        question_prompt(request, status),
        repair_prompt(request, "goal_profile", {}, ["length"], english_100_enabled=True),
    )
    for prompt in (prompts_100[0], prompts_100[1], prompts_100[3]):
        maximum = 100 if expected == "English" else 40
        assert any(f"2 to {maximum} characters" in item for item in json.loads(prompt)["requirements"])


@pytest.mark.asyncio
async def test_english_candidate_respects_rollout_flag_before_returning_over_40_characters():
    long_english = "Practice React hooks with a sample demo app"  # 43 chars
    short_english = "Practice React hooks with a sample demo."  # 40 chars
    second_candidate = {"id": "g2", "title": "Read the useEffect guide", "reason": "Review one hook."}

    def batch(title):
        return {"goals": [{"id": "g1", "title": title, "reason": "Practice one skill."}, second_candidate]}

    # With rollout flag False (default), 43-char English candidate is retried to <= 40 chars.
    client_40 = client_for(response(batch(long_english)), response(batch(short_english)))
    res_40 = await client_40.generate_candidates(request_for("Learn React hooks"), ClarityStatus.NEEDS_SUGGESTION)
    assert res_40.goals[0].title == short_english
    assert client_40._client.messages.parse.await_count == 2
    assert "2 to 40 characters" in client_40._client.messages.parse.await_args.kwargs["messages"][-1]["content"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "invalid_title",
    ["a", "A" * 101, "A " * 50 + "B", "A\u00a0" + "A" * 99, "React 훅 연습"],
)
async def test_english_candidate_is_retried_in_english_and_accepts_100_characters(invalid_title):
    good_title = (
        "Practice React useEffect cleanup and dependency arrays by building a small interactive sample demo.."
    )
    assert len(good_title) == 100
    second_candidate = {"id": "g2", "title": "Read the useEffect guide", "reason": "Review one hook."}

    def batch(title):
        return {"goals": [{"id": "g1", "title": title, "reason": "Practice one skill."}, second_candidate]}

    client = client_for(response(batch(invalid_title)), response(batch(good_title)))
    client._english_goals_100_enabled = True
    result = await client.generate_candidates(request_for("Learn React hooks"), ClarityStatus.NEEDS_SUGGESTION)
    assert result.goals[0].title == good_title
    parse = client._client.messages.parse
    assert parse.await_count == 2
    repair = parse.await_args.kwargs["messages"][-1]["content"]
    assert "natural-language fields in English" in repair
    assert "2 to 100 characters" in repair
    assert "including internal spaces" in repair


@pytest.mark.asyncio
@pytest.mark.parametrize("goal", ["리액트 공부하기", "React 훅 공부하기"])
async def test_korean_and_mixed_candidates_enforce_40_character_limit(goal):
    valid_korean = "React 훅 " + "가" * 32
    overlong_korean = valid_korean + "기"
    assert len(valid_korean) == 40
    assert len(overlong_korean) == 41
    second_candidate = {"id": "g2", "title": "리액트 훅 정리하기", "reason": "핵심 개념을 정리해요."}

    def batch(title):
        return {"goals": [{"id": "g1", "title": title, "reason": "하나의 범위에 집중해요."}, second_candidate]}

    client = client_for(response(batch(overlong_korean)), response(batch(valid_korean)))
    result = await client.generate_candidates(request_for(goal), ClarityStatus.NEEDS_SUGGESTION)
    assert result.goals[0].title == valid_korean
    parse = client._client.messages.parse
    assert parse.await_count == 2
    repair = parse.await_args.kwargs["messages"][-1]["content"]
    assert "2 to 40 characters" in repair


@pytest.mark.asyncio
async def test_generated_title_whitespace_is_normalized_before_length_check():
    client = client_for(response({"goals": [
        {"id": "g1", "title": "\u00a0" + "A" * 100, "reason": "Practice one skill."},
        {"id": "g2", "title": "Read the useEffect guide", "reason": "Review one hook."},
    ]}))
    client._english_goals_100_enabled = True
    result = await client.generate_candidates(request_for("Learn React hooks"), ClarityStatus.NEEDS_SUGGESTION)
    assert result.goals[0].title == "A" * 100


@pytest.mark.parametrize(("title", "maximum", "short_title", "topic", "activity"), [
    ("가" * 40, 40, "리액트 훅 정리하기", "리액트 훅", "예제 코드 실행하기"),
    ("React " + "가" * 34, 40, "React 훅 정리하기", "React 훅", "예제 코드 실행하기"),
    ("A" * 100, 100, "Study React hooks", "React hooks", "Build an example"),
])
@pytest.mark.asyncio
async def test_direct_profile_preserves_valid_title_and_shortens_overlong_title(
    title, maximum, short_title, topic, activity,
):
    profile = {
        "originalText": title,
        "interpretedGoal": short_title,
        "mainTopic": topic,
        "purpose": "CONCEPT_LEARNING",
        "coreTopics": [topic],
        "expectedActivities": [activity],
    }
    valid_request = request_for(title)
    assert len(title) == maximum
    assert "exact confirmed user goal text" in profile_prompt(valid_request, english_100_enabled=True)
    valid_client = client_for(response(profile))
    valid_client._english_goals_100_enabled = True
    valid = await valid_client.generate_profile(valid_request)
    assert valid.interpreted_goal == title

    overlong = title + title[-1]
    overlong_request = request_for(overlong)
    assert "write a concise interpretedGoal" in profile_prompt(overlong_request)
    assert "exact confirmed user goal text" not in profile_prompt(overlong_request)
    accepted = await client_for(response(profile)).generate_profile(overlong_request)
    assert accepted.interpreted_goal == short_title
    assert accepted.original_text == overlong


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
    valid_long_english_goal = "Practice React hooks with a sample app and notes on useEffect cleanup"
    assert 40 < len(valid_long_english_goal) <= 100
    valid_profile = {
        "originalText": "Study React",
        "interpretedGoal": valid_long_english_goal,
        "mainTopic": "React hooks",
        "purpose": "IMPLEMENTATION",
        "coreTopics": ["useEffect cleanup"],
        "supportingTopics": ["Dependency arrays"],
        "expectedActivities": ["Build a small sample app"],
    }
    valid_client = client_for(response(valid_profile))
    valid_client._english_goals_100_enabled = True
    accepted = await valid_client.generate_profile(qa_request)
    assert accepted.interpreted_goal == valid_long_english_goal

    overlong_english = (
        "Practice React hooks and state management by building a complete multi-page sample application with notes"
    )
    assert len(overlong_english) > 100
    invalid_profile = {
        **valid_profile,
        "interpretedGoal": overlong_english,
    }
    client = client_for(response(invalid_profile), response(invalid_profile))
    client._english_goals_100_enabled = True
    with pytest.raises(InvalidModelResponseError):
        await client.generate_profile(qa_request)
    assert client._client.messages.parse.await_count == 2

    korean_qa = request_for(
        "리액트 공부",
        answers=[("어떤 부분을 공부할까요?", "useEffect 클린업")],
    )
    overlong_korean_profile = {
        "originalText": "리액트 공부",
        "interpretedGoal": "리액트 " + "가" * 37,
        "mainTopic": "React useEffect",
        "purpose": "CONCEPT_LEARNING",
        "coreTopics": ["useEffect 클린업"],
        "supportingTopics": ["의존성 배열"],
        "expectedActivities": ["예제 코드 실행하기"],
    }
    assert len(overlong_korean_profile["interpretedGoal"]) == 41
    accepted = await client_for(response({
        **overlong_korean_profile, "interpretedGoal": overlong_korean_profile["interpretedGoal"][:-1],
    })).generate_profile(korean_qa)
    assert len(accepted.interpreted_goal) == 40
    korean_client = client_for(response(overlong_korean_profile), response(overlong_korean_profile))
    with pytest.raises(InvalidModelResponseError):
        await korean_client.generate_profile(korean_qa)
    assert korean_client._client.messages.parse.await_count == 2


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
    english = await GoalAssistanceWorkflow._build_invalid_response(
        None, {"request": request_for("not a learning goal")}
    )
    assert (
        english["response"].invalid_reason
        == "Please revise this so it describes a software development or CS learning goal."
    )
    korean = await GoalAssistanceWorkflow._build_invalid_response(
        None, {"request": request_for("수능 한국사 정리")}
    )
    assert (
        korean["response"].invalid_reason
        == "개발·CS 학습 목표로 해석하기 어려워 내용을 수정해 주세요."
    )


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
