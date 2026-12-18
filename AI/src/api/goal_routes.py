from typing import Annotated, AsyncIterator

from fastapi import APIRouter, Depends, Request, Security
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from src.api.auth import BackendAuthenticatedRoute, bearer
from src.api.schemas import (
    ErrorResponse,
    GoalClarifyRequest,
    GoalClarifyResponse,
)
from src.config import Settings, get_settings
from src.models.errors import (
    InputValidationError,
    InvalidModelResponseError,
    ModelConfigurationError,
    ModelUnavailableError,
)
from src.models.jev_client import TypeSafeJevClient
from src.models.llm_client import ClaudeGoalGenerationClient
from src.workflow.goal_assistance import GoalAssistanceWorkflow


router = APIRouter(
    prefix="/internal/v1/goals",
    tags=["goal-assistance"],
    route_class=BackendAuthenticatedRoute,
)


async def get_goal_workflow(request: Request = None) -> AsyncIterator[GoalAssistanceWorkflow]:
    # Backend owns request-level retries; avoid multiplying them in provider SDKs.
    settings = get_settings().model_copy(update={"goal_assistance_max_retries": 0})
    app_state = getattr(getattr(request, "app", None), "state", None)
    shared_jev = getattr(app_state, "goal_jev_client", None)
    shared_claude = getattr(app_state, "goal_claude_client", None)
    owns_jev = shared_jev is None
    owns_claude = shared_claude is None
    judgments = None
    generator = None
    try:
        judgments = shared_jev if shared_jev is not None else TypeSafeJevClient(settings)
        # FastAPI is a synchronous HTTP endpoint with no streaming preview: return fallback immediately
        # once all parallel question attempts have already failed or repeated a prior question.
        generator = (
            shared_claude
            if shared_claude is not None
            else ClaudeGoalGenerationClient(settings, wait_for_fallback_deadline=False)
        )
        yield GoalAssistanceWorkflow(settings, judgments, generator)
    finally:
        if owns_jev and judgments is not None:
            await judgments.aclose()
        if owns_claude and generator is not None:
            await generator.aclose()


WorkflowDependency = Annotated[GoalAssistanceWorkflow, Depends(get_goal_workflow)]


def _error_response(
    status_code: int,
    *,
    code: str,
    message: str,
    retryable: bool,
    fallback_allowed: bool,
    request_id: str,
    details: list[dict[str, object]] | None = None,
) -> JSONResponse:
    error_details: dict[str, object] = {"fallbackAllowed": fallback_allowed}
    if details:
        error_details["violations"] = details
    body = ErrorResponse(
        code=code,
        message=message,
        retryable=retryable,
        retry_after_seconds=1 if retryable else None,
        request_id=request_id,
        details=error_details,
    )
    return JSONResponse(
        status_code=status_code,
        content=body.model_dump(mode="json", by_alias=True, exclude_none=True),
    )


@router.post(
    "/clarify",
    response_model=GoalClarifyResponse,
    dependencies=[Security(bearer)],
    responses={401: {"description": "UNAUTHORIZED"}, 422: {"model": ErrorResponse}, 502: {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
)
async def clarify_goal(
    request: GoalClarifyRequest,
    workflow: WorkflowDependency,
) -> GoalClarifyResponse | JSONResponse:
    try:
        result = await workflow.run(request)
        return GoalClarifyResponse(data=result)
    except InputValidationError as exc:
        return _error_response(
            422,
            code="VALIDATION_ERROR",
            message="요청 값이 올바르지 않습니다.",
            retryable=False,
            fallback_allowed=False,
            request_id=request.request_id,
            details=exc.details,
        )
    except (InvalidModelResponseError, ValidationError):
        return _error_response(
            502,
            code="INVALID_MODEL_RESPONSE",
            message="AI 응답을 확인하지 못했습니다. 다시 시도해 주세요.",
            retryable=True,
            fallback_allowed=True,
            request_id=request.request_id,
        )
    except ModelUnavailableError:
        return _error_response(
            503,
            code="AI_UNAVAILABLE",
            message="AI 서비스를 일시적으로 사용할 수 없습니다.",
            retryable=True,
            fallback_allowed=True,
            request_id=request.request_id,
        )
    except ModelConfigurationError:
        return _error_response(
            503,
            code="AI_UNAVAILABLE",
            message="AI 서비스 설정을 확인해야 합니다.",
            retryable=False,
            fallback_allowed=True,
            request_id=request.request_id,
        )
