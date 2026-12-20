from __future__ import annotations

import asyncio
import logging
import re
from typing import Any, Callable, Literal, TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import ValidationError

from src.analysis.goal_analyzer import GoalAssessment, route_goal_assessment
from src.api.schemas import (
    ClarityStatus,
    ClarificationQuestion,
    GoalClarifyData,
    GoalClarifyRequest,
    GoalProfileDraft,
    GoalPurpose,
    ProfileSource,
    RecommendedGoal,
    RecommendedGoalBatch,
    RecommendedGoalDrafts,
)
from src.config import Settings
from src.models.errors import (
    InputValidationError,
    InvalidModelResponseError,
    ModelConfigurationError,
    ModelUnavailableError,
)
from src.models.jev_client import GoalJudgmentClient
from src.models.llm_client import GoalGenerationClient, _validate_goal_title
from src.prompts.goal_prompt import (
    HANGUL,
    confirmed_user_goal_text,
    goal_language,
    goal_title_max_length,
    is_direct_user_goal,
    preservable_user_goal_text,
)
from src.utils.logger import log_event

logger = logging.getLogger(__name__)


# GoalClarifyRequest allows at most two answered questions (conversationTurn <= 2).
MAX_QUESTION_TURNS = 2
_AFFIRMATION_ANSWERS = frozenset(
    {"맞아요", "네", "예", "응", "맞습니다", "yes", "correct", "yep", "yeah"}
)


_CONTROL_WS = re.compile(r"[\r\n\t]+")


def _trim_words(text: str, limit: int) -> str:
    if limit <= 0:
        return ""
    if len(text) <= limit:
        return text
    cut = text[:limit].rstrip(" -.,")
    if " " in cut:
        word_cut = cut.rsplit(" ", 1)[0].rstrip(" -.,")
        if sum(not char.isspace() for char in word_cut) >= 2:
            return word_cut
    return cut


def _fit_base_and_answers(base: str, substantive: list[str], max_len: int) -> str | None:
    """Keep the core of the original goal alongside clarification answers within max_len."""
    if not base or not substantive:
        return None
    sep = " - "
    ans = substantive[-1]
    budget = max_len - len(sep)
    if budget < 4:
        return None
    base_half = min(len(base), max(2, budget // 2))
    ans_target = min(len(ans), budget - base_half)
    base_target = min(len(base), budget - ans_target)
    base_part = _trim_words(base, base_target)
    ans_part = _trim_words(ans, budget - len(base_part))
    if (
        sum(not char.isspace() for char in base_part) >= 2
        and sum(not char.isspace() for char in ans_part) >= 2
    ):
        return f"{base_part}{sep}{ans_part}"
    return None


def _fallback_profile(
    request: GoalClarifyRequest, *, english_100_enabled: bool = False
) -> GoalProfileDraft:
    """Build a deterministic GoalProfileDraft when JEV CLEAR succeeded but LLM failed."""
    base = confirmed_user_goal_text(request)
    lang = goal_language(request)
    direct = is_direct_user_goal(request)
    max_len = goal_title_max_length(lang, english_100_enabled=english_100_enabled or direct)
    candidates_list: list[str] = []
    if not direct and request.clarification_answers:
        substantive = [
            cleaned
            for item in request.clarification_answers
            if (cleaned := _CONTROL_WS.sub(" ", item.answer).strip())
            and cleaned.casefold() not in _AFFIRMATION_ANSWERS
            and not (lang == "English" and HANGUL.search(cleaned))
        ]
        if substantive:
            full_joined = " - ".join([part for part in (base, *substantive) if part])
            ans_joined = " - ".join(substantive)
            fitted = _fit_base_and_answers(base, substantive, max_len)
            candidates_list.extend([
                full_joined,
                f"{base} - {substantive[-1]}" if len(substantive) > 1 and base else "",
                fitted or "",
                full_joined[:max_len].rstrip(" -"),
                ans_joined,
                substantive[-1],
                substantive[0],
            ])
    candidates_list.extend([base, _trim_words(base, max_len)])

    chosen = next(
        (
            cand
            for cand in candidates_list
            if cand
            and len(cand) <= max_len
            and sum(not char.isspace() for char in cand) >= 2
            and not any(char in "\r\n\t" for char in cand)
        ),
        "",
    )
    try:
        final_goal = _validate_goal_title(
            chosen, lang, english_100_enabled=english_100_enabled or direct
        )
    except ValueError as exc:
        raise InvalidModelResponseError("확정할 목표 문장 길이가 올바르지 않습니다.") from exc
    return GoalProfileDraft(
        original_text=request.original_text,
        interpreted_goal=final_goal,
        main_topic=final_goal,
        purpose=GoalPurpose.OTHER,
        core_topics=[final_goal],
        supporting_topics=[],
        expected_activities=[],
        profile_source=ProfileSource.DIRECT_INPUT,
    )


def _normalize_title(title: str) -> str:
    return " ".join(title.casefold().split())


def _dedupe_candidates(
    candidates: list[RecommendedGoal],
    preferred_indices: set[int] | None = None,
) -> list[RecommendedGoal]:
    """Keep unique candidate titles, preferring already-verified items on collision."""
    preferred = preferred_indices or set()
    kept_indices: set[int] = set()
    seen_titles: set[str] = set()
    ordered = [
        *(index for index in range(len(candidates)) if index in preferred),
        *(index for index in range(len(candidates)) if index not in preferred),
    ]
    for index in ordered:
        key = _normalize_title(candidates[index].title)
        if key in seen_titles:
            continue
        seen_titles.add(key)
        kept_indices.add(index)
    return [candidates[index] for index in range(len(candidates)) if index in kept_indices]


class GoalAssistanceState(TypedDict, total=False):
    request: GoalClarifyRequest
    assessment: GoalAssessment
    clarity_status: ClarityStatus
    candidates: RecommendedGoalBatch | RecommendedGoalDrafts | None
    profile: GoalProfileDraft
    question: ClarificationQuestion
    failed_checks: list[str]
    candidate_failures: dict[int, list[str]]
    repair_count: int
    response: GoalClarifyData


class GoalAssistanceWorkflow:
    """One-request graph. No checkpoint or conversation text is persisted."""

    def __init__(
        self,
        settings: Settings,
        judgments: GoalJudgmentClient,
        generator: GoalGenerationClient,
        question_progress: Callable[[str], None] | None = None,
    ) -> None:
        self._settings = settings
        self._judgments = judgments
        self._generator = generator
        self._question_progress = question_progress
        self._graph = self._build_graph()

    def _build_graph(self):
        graph = StateGraph(GoalAssistanceState)
        graph.add_node("validate_input", self._validate_input)
        graph.add_node("assess_with_jev", self._assess_with_jev)
        graph.add_node("generate_profile", self._generate_profile)
        graph.add_node("generate_candidates", self._generate_candidates)
        graph.add_node("validate_candidates", self._validate_candidates)
        graph.add_node("generate_question", self._generate_question)
        graph.add_node("generate_fallback_question", self._generate_fallback_question)
        graph.add_node("finalize_as_clear", self._finalize_as_clear)
        graph.add_node("build_generated_response", self._build_generated_response)
        graph.add_node("build_question_response", self._build_question_response)
        graph.add_node("build_invalid_response", self._build_invalid_response)

        graph.add_edge(START, "validate_input")
        graph.add_edge("validate_input", "assess_with_jev")
        graph.add_conditional_edges(
            "assess_with_jev",
            self._route_clarity,
            {
                "profile": "generate_profile",
                "candidates": "generate_candidates",
                "question": "generate_question",
                "final": "finalize_as_clear",
                "invalid": "build_invalid_response",
            },
        )
        graph.add_edge("generate_profile", "build_generated_response")
        graph.add_edge("generate_candidates", "validate_candidates")
        graph.add_edge("generate_question", "build_question_response")
        graph.add_conditional_edges(
            "validate_candidates",
            self._route_candidate_validation,
            {
                "pass": "build_generated_response",
                "fallback": "generate_fallback_question",
                "final": "finalize_as_clear",
            },
        )
        graph.add_edge("generate_fallback_question", "build_question_response")
        graph.add_edge("finalize_as_clear", "generate_profile")
        graph.add_edge("build_generated_response", END)
        graph.add_edge("build_question_response", END)
        graph.add_edge("build_invalid_response", END)
        return graph.compile()

    async def run(self, request: GoalClarifyRequest) -> GoalClarifyData:
        assessment, clarity_status = await self.assess(request)
        return await self.run_after_assessment(request, assessment, clarity_status)

    async def assess(
        self, request: GoalClarifyRequest
    ) -> tuple[GoalAssessment, ClarityStatus]:
        """Run only the initial JEV assessment before any display-text generation."""

        self._validate_request(request)
        assessment = await self._judgments.assess_goal(request)
        clarity_status = route_goal_assessment(assessment, self._settings)
        if (
            clarity_status is ClarityStatus.NEEDS_SUGGESTION
            and request.selected_goal_text is not None
        ):
            # The user explicitly selected either a recommended or original broad goal.
            # Generate a final profile without pretending JEV reclassified its breadth.
            clarity_status = ClarityStatus.CLEAR
        return assessment, clarity_status

    async def run_after_assessment(
        self,
        request: GoalClarifyRequest,
        assessment: GoalAssessment,
        clarity_status: ClarityStatus,
    ) -> GoalClarifyData:
        """Generate the response from a confirmed JEV assessment without reassessing."""

        self._validate_request(request)
        state = await self._graph.ainvoke(
            {
                "request": request,
                "assessment": assessment,
                "clarity_status": clarity_status,
                "repair_count": 0,
            }
        )
        return state["response"].model_copy(
            update={"clarification_session_id": request.clarification_session_id}
        )

    def _validate_request(self, request: GoalClarifyRequest) -> None:
        details: list[dict[str, object]] = []
        if len(request.original_text) > self._settings.goal_text_max_length:
            details.append({"field": "goalText", "reason": "length_exceeded"})
        if (
            request.selected_goal_text is not None
            and len(request.selected_goal_text) > self._settings.goal_text_max_length
        ):
            details.append({"field": "selectedGoalText", "reason": "length_exceeded"})
        if (
            len(request.clarification_answers)
            > self._settings.clarification_answers_max_count
        ):
            details.append(
                {"field": "previousAnswers", "reason": "count_exceeded"}
            )
        for index, answer in enumerate(request.clarification_answers):
            if len(answer.answer) > self._settings.clarification_answer_max_length:
                details.append(
                    {
                        "field": f"previousAnswers.{index}.answer",
                        "reason": "length_exceeded",
                    }
                )
        if details:
            raise InputValidationError(details)

    async def _validate_input(self, state: GoalAssistanceState) -> dict[str, Any]:
        self._validate_request(state["request"])
        return {}

    async def _assess_with_jev(self, state: GoalAssistanceState) -> dict[str, Any]:
        if "assessment" in state and "clarity_status" in state:
            return {}
        assessment = await self._judgments.assess_goal(state["request"])
        return {
            "assessment": assessment,
            "clarity_status": route_goal_assessment(assessment, self._settings),
        }

    def _route_clarity(
        self, state: GoalAssistanceState
    ) -> Literal["profile", "candidates", "question", "final", "invalid"]:
        status = state["clarity_status"]
        if status is ClarityStatus.CLEAR:
            return "profile"
        if status in {
            ClarityStatus.NEEDS_SELECTION,
            ClarityStatus.NEEDS_SUGGESTION,
        }:
            return "candidates"
        if status is ClarityStatus.INVALID:
            return "invalid"
        if self._questions_exhausted(state):
            return "final"
        return "question"

    @staticmethod
    def _questions_exhausted(state: GoalAssistanceState) -> bool:
        return state["request"].conversation_turn >= MAX_QUESTION_TURNS

    async def _finalize_as_clear(self, state: GoalAssistanceState) -> dict[str, Any]:
        """After the last allowed answer, finish with a profile the user confirms.

        Returning NEEDS_QUESTION without a question left clients with nothing to show.
        The profile prompt applies every clarification answer.
        """
        return {"clarity_status": ClarityStatus.CLEAR, "candidates": None}

    async def _generate_profile(self, state: GoalAssistanceState) -> dict[str, Any]:
        request = state["request"]
        try:
            profile = await self._generator.generate_profile(request)
        except (
            ModelUnavailableError,
            ModelConfigurationError,
            InvalidModelResponseError,
            ValidationError,
        ) as exc:
            log_event(
                logger,
                "ai.call.fail",
                level=logging.WARNING,
                module="ai",
                component="goal-assistance-profile",
                error_code=type(exc).__name__,
                requestId=request.request_id,
            )
            return {
                "profile": _fallback_profile(
                    request, english_100_enabled=self._settings.english_goals_100_enabled
                )
            }

        updates: dict[str, Any] = {"original_text": request.original_text}
        confirmed = preservable_user_goal_text(
            request,
            goal_language(request),
            english_100_enabled=self._settings.english_goals_100_enabled,
        )
        if confirmed is not None:
            updates["interpreted_goal"] = confirmed
        return {"profile": profile.model_copy(update=updates)}

    async def _generate_candidates(self, state: GoalAssistanceState) -> dict[str, Any]:
        return {
            "candidates": await self._generator.generate_candidates(
                state["request"], state["clarity_status"]
            )
        }

    async def _generate_question(self, state: GoalAssistanceState) -> dict[str, Any]:
        return {
            "question": await self._generator.generate_question(
                state["request"], state["clarity_status"], self._question_progress
            )
        }

    async def _validate_candidates(self, state: GoalAssistanceState) -> dict[str, Any]:
        """Deterministically deduplicate generated candidates without JEV post-verification.

        JEV's preserves_user_intent check conflicts with both narrowing a broad goal
        (NEEDS_SUGGESTION) and splitting multi-goal inputs (NEEDS_SELECTION), causing
        valid candidates to be rejected and demoted into slow NEEDS_QUESTION fallbacks.
        """
        batch = state.get("candidates")
        if batch is None:
            return {"candidates": None, "failed_checks": ["missing_candidates"]}
        unique_candidates = _dedupe_candidates(list(batch.goals))
        if len(unique_candidates) >= 2:
            return {
                "candidates": RecommendedGoalBatch(goals=unique_candidates),
                "failed_checks": [],
            }
        return {
            "candidates": None,
            "failed_checks": ["duplicate_candidate_titles"],
        }

    def _route_candidate_validation(
        self, state: GoalAssistanceState
    ) -> Literal["pass", "fallback", "final"]:
        if state.get("candidates") is not None and not state.get("failed_checks"):
            return "pass"
        if self._questions_exhausted(state):
            return "final"
        return "fallback"

    async def _generate_fallback_question(
        self, state: GoalAssistanceState
    ) -> dict[str, Any]:
        return {
            "clarity_status": ClarityStatus.NEEDS_QUESTION,
            "question": await self._generator.generate_question(
                state["request"], ClarityStatus.NEEDS_QUESTION, self._question_progress
            ),
        }

    async def _build_generated_response(
        self, state: GoalAssistanceState
    ) -> dict[str, Any]:
        profile = state.get("profile")
        candidates = state.get("candidates")
        return {
            "response": GoalClarifyData(
                clarity_status=state["clarity_status"],
                interpreted_goal=profile.interpreted_goal if profile else None,
                recommended_goals=candidates.goals if candidates else [],
                goal_profile_draft=profile,
                requires_user_confirmation=True,
                fallback_allowed=True,
            )
        }

    async def _build_question_response(
        self, state: GoalAssistanceState
    ) -> dict[str, Any]:
        return {
            "response": GoalClarifyData(
                clarity_status=state["clarity_status"],
                question=state.get("question"),
                requires_user_confirmation=True,
                fallback_allowed=True,
            )
        }

    async def _build_invalid_response(
        self, state: GoalAssistanceState
    ) -> dict[str, Any]:
        return {
            "response": GoalClarifyData(
                clarity_status=ClarityStatus.INVALID,
                invalid_reason=(
                    "Please revise this so it describes a software development or CS learning goal."
                    if goal_language(state["request"]) == "English"
                    else "개발·CS 학습 목표로 해석하기 어려워 내용을 수정해 주세요."
                ),
                requires_user_confirmation=True,
                fallback_allowed=False,
            )
        }
