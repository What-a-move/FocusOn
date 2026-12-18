"""Opt-in OpenAI smoke tests for FocusOn goal clarification.

Run with FOCUSON_OPENAI_GOAL_LIVE=1 and an OPENAI_API_KEY in the shell or
AI/.env. Set FOCUSON_OPENAI_GOAL_ENV_FILE to use a separate local .env file.
"""
import asyncio
import os
from pathlib import Path
from types import SimpleNamespace
from typing import Annotated

import pytest
from dotenv import dotenv_values
from langsmith import tracing_context
from pydantic import Field

from src.analysis.goal_analyzer import GoalAssessment
from src.api.schemas import (
    ClarityStatus,
    ClarificationQuestion,
    GoalClarifyRequest,
    GoalProfileDraft,
    GoalQuestionOption,
    RecommendedGoal,
    RecommendedGoalDrafts,
)
from src.config import Settings
from src.models.fakes import FakeJevClient
from src.models.llm_client import ClaudeGoalGenerationClient
from src.prompts.goal_prompt import (
    HANGUL,
    SYSTEM_PROMPT,
    candidate_prompt,
    goal_language,
    goal_title_length_requirement,
    profile_prompt,
    question_prompt,
)
from src.workflow.goal_assistance import GoalAssistanceWorkflow


pytestmark = pytest.mark.skipif(
    os.getenv("FOCUSON_OPENAI_GOAL_LIVE") != "1",
    reason="OpenAI API calls require FOCUSON_OPENAI_GOAL_LIVE=1",
)
MODEL = "gpt-5-nano"
_VALIDATION_CODES = {
    "Generated goal title is outside the supported length": "title_length",
    "Generated text must be in English": "english_output",
    "Korean output must localize descriptions and retain technical identifiers": "korean_output",
    "Question text must use haeyoche instead of formal hapsyoche": "question_register",
    "Question text must not reference hidden choice options": "question_references_hidden_options",
    "Incomplete OpenAI output": "incomplete_output",
}



# Apply the product title bound during decoding as well as after parsing.
_KOREAN_TITLE_PATTERN = r"^[^\r\n]{2,40}$"
_NON_HANGUL = f"[^{HANGUL.pattern[1:-1]}]"
_ENGLISH_PATTERN = rf"^{_NON_HANGUL}*[A-Za-z]{_NON_HANGUL}*$"
_EnglishText = Annotated[str, Field(pattern=_ENGLISH_PATTERN)]
_EnglishTitle = Annotated[str, Field(min_length=2, max_length=100, pattern=_ENGLISH_PATTERN)]



class OpenAIGoalProfile(GoalProfileDraft):
    interpreted_goal: str = Field(pattern=_KOREAN_TITLE_PATTERN)


class OpenAICandidate(RecommendedGoal):
    title: str = Field(pattern=_KOREAN_TITLE_PATTERN)


class OpenAICandidates(RecommendedGoalDrafts):
    goals: list[OpenAICandidate] = Field(min_length=2, max_length=3)


class OpenAIEnglishProfile(OpenAIGoalProfile):
    interpreted_goal: _EnglishTitle
    main_topic: _EnglishText
    core_topics: list[_EnglishText] = Field(default_factory=list, max_length=5)
    supporting_topics: list[_EnglishText] = Field(default_factory=list, max_length=5)
    expected_activities: list[_EnglishText] = Field(default_factory=list, max_length=5)


class OpenAIEnglishCandidate(OpenAICandidate):
    title: _EnglishTitle
    reason: _EnglishText


class OpenAIEnglishCandidates(OpenAICandidates):
    goals: list[OpenAIEnglishCandidate] = Field(min_length=2, max_length=3)


class OpenAIEnglishOption(GoalQuestionOption):
    label: _EnglishText


class OpenAIEnglishQuestion(ClarificationQuestion):
    text: _EnglishText
    options: list[OpenAIEnglishOption] = Field(min_length=2, max_length=3)


_PROVIDER_SCHEMAS = {
    "English": {
        ClarificationQuestion: OpenAIEnglishQuestion,
        GoalProfileDraft: OpenAIEnglishProfile,
        RecommendedGoalDrafts: OpenAIEnglishCandidates,
    },
    "Korean": {
        GoalProfileDraft: OpenAIGoalProfile,
        RecommendedGoalDrafts: OpenAICandidates,
    },
}


def _api_key() -> str:
    key = os.getenv("OPENAI_API_KEY", "").strip()
    if not key:
        env_file = os.getenv("FOCUSON_OPENAI_GOAL_ENV_FILE") or Path(__file__).resolve().parents[1] / ".env"
        key = (dotenv_values(env_file, interpolate=False).get("OPENAI_API_KEY") or "").strip()
    if not key:
        pytest.fail("OPENAI_API_KEY is required for the live goal tests.", pytrace=False)
    return key


class OpenAIGoalGenerator:
    """Use OpenAI for generation while keeping the production prompts and validator."""

    def __init__(self, client):
        self.client = client
        self.calls = 0

    async def _generate(self, schema, prompt, request):
        from openai import APIError

        language = goal_language(request)
        title_length = goal_title_length_requirement(language)
        instructions = SYSTEM_PROMPT
        if schema is GoalProfileDraft:
            instructions += (
                "\nCopy originalText exactly from context.originalText. For an unchanged clear goal, "
                "keep interpretedGoal identical if the input already fits the title limit. "
                "Otherwise write a shorter title with the same intent. "
                f"{title_length} "
                "For Korean output, include Hangul in each activity and each multi-word topic. "
                "Keep identifiers like useEffect intact within those Korean phrases."
            )
        provider_schema = _PROVIDER_SCHEMAS[language].get(schema, schema)
        if schema is ClarificationQuestion and language == "English":
            instructions += (
                "\nWrite the question and each option label as plain English words. "
                "Use descriptive labels with letters."
            )
        messages = [{"role": "user", "content": prompt}]
        failed_checks = []
        # Cap the whole case, including any fallback requested by the workflow.
        while self.calls < 2:
            self.calls += 1
            try:
                async with asyncio.timeout(30):
                    result = await self.client.responses.parse(
                        model=MODEL,
                        instructions=instructions,
                        input=messages,
                        text_format=provider_schema,
                        max_output_tokens=700,
                        reasoning={"effort": "minimal"},
                        store=False,
                    )
                if result.status != "completed" or result.output_parsed is None:
                    raise ValueError("Incomplete OpenAI output")
                return ClaudeGoalGenerationClient._validated_output(
                    SimpleNamespace(stop_reason="end_turn", parsed_output=result.output_parsed),
                    schema,
                    language,
                    request=request,
                )
            except TimeoutError:
                raise pytest.fail.Exception("OpenAI generation exceeded 30 seconds.", pytrace=False) from None
            except APIError as error:
                status = getattr(error, "status_code", None)
                raise pytest.fail.Exception(
                    f"OpenAI structured generation failed ({type(error).__name__}, HTTP {status or 'unknown'}).",
                    pytrace=False,
                ) from None
            except (TypeError, ValueError) as error:
                failed_checks.append(_VALIDATION_CODES.get(str(error), "schema"))
                if self.calls == 2:
                    break
                messages.append({
                    "role": "user",
                    "content": (
                        f"The previous result failed {failed_checks[-1]}. "
                        f"Return the requested schema in {language}. {title_length} "
                        "For Korean profiles, add Korean wording to any multi-word topic and every activity."
                    ),
                })

        checks = ", ".join(failed_checks) or "request_limit"
        pytest.fail(f"OpenAI did not return a valid {schema.__name__}: {checks}.", pytrace=False)

    async def generate_candidates(self, request, status):
        return await self._generate(RecommendedGoalDrafts, candidate_prompt(request, status), request)

    async def generate_question(self, request, status, on_partial=None):
        return await self._generate(ClarificationQuestion, question_prompt(request, status), request)

    async def generate_profile(self, request):
        return await self._generate(GoalProfileDraft, profile_prompt(request), request)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("goal", "specificity", "expected_status", "language"),
    [
        pytest.param("Learn React hooks", 0.5, ClarityStatus.NEEDS_QUESTION, "English", id="english-question"),
        pytest.param("Learn React hooks", 1.5, ClarityStatus.NEEDS_SUGGESTION, "English", id="english-candidates"),
        pytest.param("Build a login API with Spring", 2.5, ClarityStatus.CLEAR, "English", id="english-profile"),
        pytest.param("이차함수 그래프 문제 5개 풀기", 2.5, ClarityStatus.CLEAR, "Korean", id="korean-profile"),
        pytest.param("useEffect cleanup 공부", 2.5, ClarityStatus.CLEAR, "Korean", id="mixed-profile"),
    ],
)
async def test_goal_clarification_openai(goal, specificity, expected_status, language):
    from openai import AsyncOpenAI

    request = GoalClarifyRequest(requestId="openai-goal-smoke", goalText=goal, conversationTurn=0)
    if goal_language(request) != language:
        pytest.fail("FocusOn selected an unexpected output language.", pytrace=False)
    assessments = [GoalAssessment(0.99, 0.01, 0.01, specificity, 0.99)]
    async with AsyncOpenAI(
        api_key=_api_key(), base_url="https://api.openai.com/v1", timeout=30.0, max_retries=0
    ) as client:
        workflow = GoalAssistanceWorkflow(
            Settings(_env_file=None), FakeJevClient(assessments), OpenAIGoalGenerator(client)
        )
        with tracing_context(enabled=False):
            result = await workflow.run(request)

    if result.clarity_status != expected_status:
        pytest.fail(f"Expected {expected_status.value}, got {result.clarity_status.value}.", pytrace=False)
    if expected_status == ClarityStatus.NEEDS_QUESTION and result.question is None:
        pytest.fail("The response is missing the clarification question.", pytrace=False)
    if expected_status == ClarityStatus.NEEDS_SUGGESTION and not 2 <= len(result.recommended_goals) <= 3:
        pytest.fail("The response has an unexpected number of candidates.", pytrace=False)
    if expected_status == ClarityStatus.CLEAR:
        draft = result.goal_profile_draft
        if draft is None:
            pytest.fail("The response is missing the goal profile.", pytrace=False)
        if draft.original_text != request.original_text:
            pytest.fail("OpenAI changed the original goal in the profile.", pytrace=False)
