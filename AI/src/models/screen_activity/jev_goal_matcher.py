"""Parallel JEV goal-matching client replacing the static topic bank."""
from __future__ import annotations

import asyncio
from dataclasses import dataclass
import logging
import math
import time
from typing import Any, Protocol, Sequence

from typesafe_sdk import (
    AsyncTypeSafeClient,
    Noul,
    RetryPolicy,
    TypeSafeAPIResponseValidationError,
    TypeSafeAuthenticationError,
    TypeSafeBadRequestError,
    TypeSafeError,
    TypeSafePermissionDeniedError,
    TypeSafeUnprocessableEntityError,
)

from ...config import Settings
from .cloud_sanitizer import SanitizedMatchPayload, sanitize_goal_match_payload
from ..errors import (
    InvalidModelResponseError,
    ModelConfigurationError,
    ModelUnavailableError,
)

# Backend AnalysisAiClient waits 5 seconds for the whole analysis request, so one JEV
# attempt plus its retry must finish well inside that (observed JEV latency ~0.2s).
DEFAULT_JEV_MATCH_TIMEOUT_SECONDS = 1.5
DEFAULT_JEV_TOTAL_BUDGET_SECONDS = 3.0
DEFAULT_JEV_MIN_RETRY_REMAINING_SECONDS = 0.8
DEFAULT_JEV_MAX_BODY_CHARS = 2_000


@dataclass(frozen=True, slots=True)
class JevGoalMatchResult:
    """Typed System-1 probabilities for each session goal and off-target study.

    study_material is the probability that the main content is study or work material at all
    (NaN when the answer is missing). A low value is the only evidence that turns a screen the
    activity classifier calls study into UNRELATED (#497).
    """

    goal_scores: dict[str, float]
    different_study_topic: float
    study_material: float = math.nan


class GoalMatchJudge(Protocol):
    async def judge(
        self,
        *,
        title: str,
        body: str,
        content_source: str,
        goals: Sequence[Any],
    ) -> JevGoalMatchResult: ...

    async def aclose(self) -> None: ...


def build_goal_match_state(
    *,
    title: str,
    body: str,
    content_source: str,
    goals: Sequence[Any],
    max_body_chars: int = DEFAULT_JEV_MAX_BODY_CHARS,
    sanitized: SanitizedMatchPayload | None = None,
) -> dict[str, Any]:
    """Build sanitized JEV state containing screen title/body and all session goals."""
    if sanitized is None:
        sanitized = sanitize_goal_match_payload(
            title=title,
            body=body,
            goals=goals,
            max_body_chars=max_body_chars,
        )
    if sanitized.blocked:
        raise ModelUnavailableError(f"JEV_CLOUD_SANITIZATION_BLOCKED:{sanitized.reason}")
    goal_items = [
        {
            "goal_id": goal.goal_id,
            "text": goal.text,
            "main_topic": goal.main_topic,
            "core_topics": list(goal.core_topics),
        }
        for goal in sanitized.goals
    ]
    return {
        "screen": {
            "title": sanitized.title,
            "body": sanitized.body,
            "content_source": content_source,
        },
        "goals": goal_items,
    }


def build_goal_match_questions(goals: Sequence[Any], *, metadata_only: bool = False) -> dict[str, Noul]:
    """Create per-goal direct relevance questions plus one off-target study question."""
    questions: dict[str, Noul] = {}
    for goal in goals:
        if metadata_only:
            instructions = (
                f"Determine whether the browser tab title clearly and specifically identifies the goal "
                f"'{goal.text}' (goal_id={goal.goal_id}). Only the title is provided (no body text)."
            )
            criteria = {
                "true": (
                    "The page title explicitly names the specific topic, API, or concept of this goal "
                    "(do not reject solely because body text is omitted for TAB_META)."
                ),
                "false": (
                    "The title is too generic (e.g., only a broad framework/home page), or refers to "
                    "a different subtopic or unrelated technology."
                ),
            }
        else:
            instructions = (
                f"Determine whether the screen content directly studies or practices the goal "
                f"'{goal.text}' (goal_id={goal.goal_id}). For an implementation goal, assess "
                "whether the screen explains how the specific behavior or component works, "
                "even if it is reference documentation and does not show the user's own code."
            )
            criteria = {
                "true": (
                    "The screen directly addresses the specific topic, concept, or operation "
                    "of this goal. Reference documentation for the exact API, component, "
                    "or execution flow needed to implement the goal is direct study."
                ),
                "false": (
                    "The screen is about a different subtopic, a neighbouring technology in the "
                    "same broad domain, or lacks sufficient context. A shared framework or "
                    "a passing mention of the technology alone is insufficient."
                ),
            }
        questions[f"match_{goal.goal_id}"] = Noul(instructions=instructions, criteria=criteria)
    questions["is_different_study_topic"] = Noul(
        instructions=(
            "Determine whether the screen is genuine educational or technical study material "
            "for a clearly different technology, subject, or domain from all listed goals "
            "(not an adjacent or related subtopic within the same technology or subject)."
        ),
        criteria={
            "true": (
                "The screen clearly studies a different technology, framework, or academic subject "
                "unrelated to any listed goal (e.g., Django or Git while the goal is React)."
            ),
            "false": (
                "The screen matches a listed goal, covers an adjacent or sibling subtopic within "
                "the same technology or subject (e.g., React props for a React hooks goal, Git stash "
                "for a Git branch goal, positional encoding for a multi-head attention goal), "
                "is not study material, or lacks enough context."
            ),
        },
    )
    questions["is_study_material"] = Noul(
        instructions=(
            "Determine whether the main content of the screen (judge by its title and main text, not by "
            "recommendation lists, ads or comments) is study or work material: it teaches, explains or "
            "documents an academic, professional or technical subject, or is code, documentation, a paper, "
            "a lecture or a tutorial."
        ),
        criteria={
            "true": "The main content teaches, explains or documents an academic, professional or technical subject.",
            "false": (
                "The main content is entertainment or leisure: gameplay or game strategy guides (even when "
                "called a lecture or 강의), sports, music or idol videos, vlogs, comedy, food or mukbang, pets, "
                "celebrities, movies or dramas, shopping, or a feed of such videos."
            ),
        },
    )
    return questions


class TypeSafeJevGoalMatcher:
    """Async JEV matcher with 1.5s per-attempt timeout and budgeted single retry."""

    def __init__(
        self,
        settings: Settings,
        *,
        timeout_seconds: float = DEFAULT_JEV_MATCH_TIMEOUT_SECONDS,
        max_retries: int = 1,
        min_retry_remaining_seconds: float = DEFAULT_JEV_MIN_RETRY_REMAINING_SECONDS,
    ) -> None:
        self._timeout_seconds = timeout_seconds
        self._max_retries = max_retries
        self._total_budget_seconds = max(timeout_seconds, DEFAULT_JEV_TOTAL_BUDGET_SECONDS)
        self._min_retry_remaining_seconds = min_retry_remaining_seconds
        # TYPESAFE_LOG_LEVEL=debug makes the SDK log full request bodies (screen text and
        # goals). Never allow that level for this client.
        sdk_logger = logging.getLogger("typesafe_sdk")
        if sdk_logger.getEffectiveLevel() < logging.INFO:
            sdk_logger.setLevel(logging.INFO)
        api_key = settings.typesafe_api_key
        if api_key is None:
            self._client = None
        else:
            self._client = AsyncTypeSafeClient(
                api_key=api_key.get_secret_value(),
                model=settings.typesafe_default_model,
                retry=RetryPolicy(max_retries=0, timeout=timeout_seconds),
                timeout=timeout_seconds,
            )

    async def judge(
        self,
        *,
        title: str,
        body: str,
        content_source: str,
        goals: Sequence[Any],
        budget_seconds: float | None = None,
    ) -> JevGoalMatchResult:
        if self._client is None:
            raise ModelConfigurationError("TypeSafe API 설정을 사용할 수 없습니다.")
        if not goals:
            raise ValueError("GOALS_REQUIRED")

        sanitized = sanitize_goal_match_payload(
            title=title,
            body=body,
            goals=goals,
            max_body_chars=DEFAULT_JEV_MAX_BODY_CHARS,
        )
        if sanitized.blocked:
            raise ModelUnavailableError(f"JEV_CLOUD_SANITIZATION_BLOCKED:{sanitized.reason}")

        state = build_goal_match_state(
            title=title,
            body=body,
            content_source=content_source,
            goals=goals,
            sanitized=sanitized,
        )
        questions = build_goal_match_questions(sanitized.goals, metadata_only=(content_source == "TAB_META"))

        last_exc: Exception | None = None
        effective_budget = (
            self._total_budget_seconds
            if budget_seconds is None
            else min(self._total_budget_seconds, max(0.0, budget_seconds))
        )
        deadline = time.monotonic() + effective_budget
        for attempt in range(self._max_retries + 1):
            remaining = deadline - time.monotonic()
            min_required = 0.1 if attempt == 0 else self._min_retry_remaining_seconds
            if remaining < min_required:
                if last_exc is not None:
                    raise last_exc
                timeout_exc = ModelUnavailableError("JEV 호출 시간 예산을 초과했습니다.")
                timeout_exc.timed_out = True  # type: ignore[attr-defined]
                raise timeout_exc
            try:
                response = await asyncio.wait_for(
                    self._client.system_one(state=state, questions=questions),
                    timeout=min(self._timeout_seconds, remaining),
                )
                answers = response.answers
                goal_scores = {
                    goal.goal_id: float(answers[f"match_{goal.goal_id}"].noul)
                    for goal in goals
                }
                different_study = float(answers["is_different_study_topic"].noul)
                try:
                    study_material = float(answers["is_study_material"].noul)
                except (KeyError, TypeError, ValueError, AttributeError):
                    # Missing evidence only disables the UNRELATED path; matching still works.
                    study_material = math.nan
                return JevGoalMatchResult(
                    goal_scores=goal_scores,
                    different_study_topic=different_study,
                    study_material=study_material,
                )
            except (
                TypeSafeAuthenticationError,
                TypeSafePermissionDeniedError,
                TypeSafeBadRequestError,
                TypeSafeUnprocessableEntityError,
            ) as exc:
                raise ModelConfigurationError(
                    "TypeSafe API Key 또는 JEV 모델 설정이 올바르지 않습니다."
                ) from exc
            except (KeyError, TypeError, ValueError, AttributeError, TypeSafeAPIResponseValidationError) as exc:
                last_exc = InvalidModelResponseError("JEV 응답 형식이 올바르지 않습니다.")
                if attempt >= self._max_retries:
                    raise last_exc from exc
            except (TimeoutError, asyncio.TimeoutError) as exc:
                timeout_exc = ModelUnavailableError("JEV 호출이 시간 초과되었습니다.")
                timeout_exc.timed_out = True  # type: ignore[attr-defined]
                last_exc = timeout_exc
                if attempt >= self._max_retries:
                    raise last_exc from exc
            except TypeSafeError as exc:
                last_exc = ModelUnavailableError("JEV 호출이 일시적으로 실패했습니다.")
                if attempt >= self._max_retries:
                    raise last_exc from exc

        assert last_exc is not None
        raise last_exc

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()
