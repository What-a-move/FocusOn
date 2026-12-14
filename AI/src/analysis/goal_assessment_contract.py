from __future__ import annotations

from typing import Any

from src.api.schemas import GoalClarifyRequest


def build_goal_assessment_state(request: GoalClarifyRequest) -> dict[str, Any]:
    """Build the original minimal state sent to each comparison model."""

    return {
        "goal_text": request.original_text,
        "selected_goal_text": request.selected_goal_text,
        "clarification_answers": [
            answer.model_dump(mode="json", by_alias=False)
            for answer in request.clarification_answers
        ],
    }


def build_goal_assessment_question_specs() -> dict[str, dict[str, Any]]:
    """Return model-neutral typed questions for JEV and Laya comparison."""

    return {
        "is_usable_goal": {
            "type": "noul",
            "instructions": (
                "Determine whether the effective goal in the state is a learning goal "
                "that a user can meaningfully perform or study. Use selected_goal_text "
                "when present, and use clarification_answers as added context."
            ),
            "criteria": {
                "true": "A learnable topic, implementation, practice, assignment, or problem-solving goal",
                "false": "Meaningless text or not a usable learning goal",
            },
        },
        "has_multiple_main_goals": {
            "type": "noul",
            "instructions": (
                "Determine whether the effective goal contains two or more independent "
                "primary learning goals that should not be completed as one session goal."
            ),
            "criteria": {
                "true": (
                    "Two or more distinct subjects or independent tasks joined together "
                    "(e.g., doing task A and task B), even if both relate to software development."
                ),
                "false": "One primary goal, even if it includes subordinate steps",
            },
        },
        "has_unclear_term": {
            "type": "noul",
            "instructions": (
                "Determine whether the effective learning goal contains any unexpanded "
                "abbreviation, shorthand, syllable-clipped Korean contraction, typo, or slang "
                "that has not yet been clarified in clarification_answers."
            ),
            "criteria": {
                "true": (
                    "Contains an unexpanded 2-4 letter shorthand/abbreviation (especially lowercase "
                    "or informal forms such as ds, dp, fe), a Korean syllable-clipped contraction of "
                    "a longer subject name (such as 자구, 컴구, 알고), a typo, or slang "
                    "(even if guessable from surrounding words)."
                ),
                "false": (
                    "All terms are ordinary full Korean or English words (including short common "
                    "English words such as math, code, test, read, book, quiz, tree, heap, sort, "
                    "list, loop, node, graph, solve, study), universally established standard "
                    "technology, tool, or language names (such as Docker, React, SQL, FastAPI, "
                    "PyTorch, JWT, Java, Rust, Go, C, C++), standard uppercase computing acronyms "
                    "used as names (such as DB, OS, UI, API, CSS, HTML, HTTP, TCP, AWS, CI/CD, "
                    "ORM, JPA), or already clarified in clarification_answers."
                ),
            },
        },
        "specificity_level": {
            "type": "score",
            "instructions": (
                "Rate how specific and actionable the effective learning goal is, using "
                "clarification_answers as context."
            ),
            "criteria": [
                "Not interpretable or unusable as a learning goal",
                "Missing essential topic or activity information",
                "Understandable but broad and should be narrowed",
                "A clear, single, actionable learning goal",
            ],
        },
    }
