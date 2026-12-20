"""Run from the repository root: python3 -m uvicorn AI.src.main:app --http h11."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
import inspect
import os
from pathlib import Path
import logging
import re
import subprocess
from time import perf_counter

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .api.reception import AnalysisReception
from .api.routes import DEFAULT_ANALYSIS_TOTAL_BUDGET_SECONDS, router
from .learning_summary_openai import build_summary_client
from src.api.goal_routes import router as goal_router
from src.api.schemas import ErrorResponse
from src.models.llm_client import ClaudeGoalGenerationClient as _DefaultClaudeGoalClient
from src.utils.logger import configure_logging, log_event
from .models.screen_activity.activity import ActivityClassifier
from .models.screen_activity.deadline_lock import DeadlineLock
from .models.screen_activity.jev_goal_matcher import TypeSafeJevGoalMatcher

logger = logging.getLogger(__name__)
_COMMIT_SHA_RE = re.compile(r"^[A-Za-z0-9._-]{4,40}$")


def _resolve_commit_sha() -> str | None:
    configured = os.environ.get("APP_COMMIT_SHA", "").strip()
    if configured and _COMMIT_SHA_RE.fullmatch(configured):
        return configured
    try:
        result = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=Path(__file__).resolve().parents[1],
            capture_output=True,
            text=True,
            timeout=1.0,
            check=False,
        )
    except Exception:
        return None
    sha = result.stdout.strip() if result.returncode == 0 else ""
    return sha if sha and _COMMIT_SHA_RE.fullmatch(sha) else None


def load_activity_classifier():
    classifier = ActivityClassifier()
    # Warm the same inference path before accepting Backend traffic.
    classifier.predict([{"contentSource": "TAB_META", "metadata": {"pageTitle": "FocusOn readiness probe"}}])
    return classifier


def load_jev_goal_matcher():
    from src.config import get_settings

    settings = get_settings()
    if not settings.screen_jev_transfer_enabled:
        # Screen text never leaves the server; matching answers NOT_ENOUGH.
        return None
    return TypeSafeJevGoalMatcher(settings)


def _resolve_goal_settings():
    from src import config as config_module
    from src.api import goal_routes

    config_gs = config_module.get_settings
    goal_gs = goal_routes.get_settings
    # Some tests monkeypatch goal_routes.get_settings instead of src.config.get_settings.
    settings_fn = (
        goal_gs
        if hasattr(config_gs, "cache_clear") and not hasattr(goal_gs, "cache_clear")
        else config_gs
    )
    return settings_fn().model_copy(update={"goal_assistance_max_retries": 0})


def load_goal_jev_client():
    from src.api import goal_routes

    return goal_routes.TypeSafeJevClient(_resolve_goal_settings())


def load_goal_claude_client():
    from src.api import goal_routes
    from src.models import llm_client as llm_client_module

    settings = _resolve_goal_settings()
    # Respect monkeypatches on either goal_routes or src.models.llm_client.
    client_cls = (
        goal_routes.ClaudeGoalGenerationClient
        if goal_routes.ClaudeGoalGenerationClient is not _DefaultClaudeGoalClient
        else llm_client_module.ClaudeGoalGenerationClient
    )
    try:
        return client_cls(settings, wait_for_fallback_deadline=False)
    except TypeError:
        # Some tests substitute a 1-arg factory such as `lambda _: fake_client`.
        return client_cls(settings)


def load_learning_summary_client():
    return build_summary_client()


async def _close_state_client(application: FastAPI, attr: str, *, async_close: bool) -> None:
    client = getattr(application.state, attr, None)
    setattr(application.state, attr, None)
    if client is None:
        return
    method_name = "aclose" if async_close else "close"
    closer = getattr(client, method_name, None)
    if closer is None:
        return
    try:
        result = closer()
        if inspect.isawaitable(result):
            await result
    except Exception:
        log_event(
            logger,
            "request.fail",
            level=logging.WARNING,
            error_code="CLIENT_CLOSE_FAILED",
            path="/health",
        )


def _env_flag(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def create_app(
    *,
    api_key: str | None = None,
    classifier_factory=load_activity_classifier,
    jev_goal_matcher_factory=load_jev_goal_matcher,
    goal_jev_client_factory=load_goal_jev_client,
    goal_claude_client_factory=load_goal_claude_client,
    learning_summary_client_factory=load_learning_summary_client,
    analysis_total_budget_seconds: float | None = None,
    learning_summary_timeout_seconds: float | None = None,
    docs_enabled: bool | None = None,
) -> FastAPI:
    @asynccontextmanager
    async def lifespan(application: FastAPI):
        key = api_key if api_key is not None else os.environ.get("FOCUSON_AI_API_KEY", "")
        if not 32 <= len(key.encode()) <= 1024 or key.strip() != key:
            raise RuntimeError("FOCUSON_AI_API_KEY_REQUIRED_MIN_32_BYTES")
        application.state.backend_api_key = key
        application.state.activity_lock = DeadlineLock()
        application.state.learning_summary_executor = ThreadPoolExecutor(
            max_workers=8, thread_name_prefix="learning-summary"
        )
        application.state.commit_sha = _resolve_commit_sha()
        if learning_summary_timeout_seconds is not None:
            application.state.learning_summary_timeout_seconds = learning_summary_timeout_seconds
        if analysis_total_budget_seconds is not None:
            application.state.analysis_total_budget_seconds = analysis_total_budget_seconds
        else:
            try:
                from src.config import get_settings
                application.state.analysis_total_budget_seconds = get_settings().analysis_total_budget_seconds
            except Exception:
                application.state.analysis_total_budget_seconds = DEFAULT_ANALYSIS_TOTAL_BUDGET_SECONDS
        started = perf_counter()
        try:
            application.state.activity_classifier = await run_in_threadpool(classifier_factory)
        except Exception:
            application.state.activity_classifier = None
            log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_UNAVAILABLE", path="/health")
        try:
            application.state.jev_goal_matcher = jev_goal_matcher_factory() if jev_goal_matcher_factory else None
        except Exception:
            application.state.jev_goal_matcher = None
            log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_UNAVAILABLE", path="/health")
        for attr, factory in (
            ("goal_jev_client", goal_jev_client_factory),
            ("goal_claude_client", goal_claude_client_factory),
            ("learning_summary_client", learning_summary_client_factory),
        ):
            try:
                setattr(application.state, attr, factory() if factory else None)
            except Exception:
                setattr(application.state, attr, None)
                log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_UNAVAILABLE", path="/health")
        application.state.model_load_ms = round((perf_counter() - started) * 1000, 1)
        try:
            yield
        finally:
            await _close_state_client(application, "goal_jev_client", async_close=True)
            await _close_state_client(application, "goal_claude_client", async_close=True)
            await _close_state_client(application, "learning_summary_client", async_close=False)
            await _close_state_client(application, "jev_goal_matcher", async_close=True)
            executor = getattr(application.state, "learning_summary_executor", None)
            if executor is not None:
                executor.shutdown(wait=False, cancel_futures=True)
                application.state.learning_summary_executor = None
            application.state.activity_classifier = None
            application.state.backend_api_key = ""

    configure_logging()
    enable_docs = _env_flag("AI_DOCS_ENABLED", False) if docs_enabled is None else docs_enabled
    application = FastAPI(
        title="FocusOn AI reception",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs" if enable_docs else None,
        redoc_url="/redoc" if enable_docs else None,
        openapi_url="/openapi.json" if enable_docs else None,
    )
    application.include_router(router)
    application.include_router(goal_router)

    @application.get("/health")
    async def health():
        commit_sha = getattr(application.state, "commit_sha", None)
        goal_jev = getattr(application.state, "goal_jev_client", None)
        goal_llm = getattr(application.state, "goal_claude_client", None)
        summary_llm = getattr(application.state, "learning_summary_client", None)
        modules = {
            "jev": goal_jev is not None and getattr(goal_jev, "_client", None) is not None,
            "goalLlm": goal_llm is not None and getattr(goal_llm, "_client", None) is not None,
            "summaryLlm": summary_llm is not None,
        }
        if application.state.activity_classifier is None:
            return JSONResponse(status_code=503, content={
                "status": "unavailable", "analysisEnabled": False,
                "modelConnected": False, "reasonCode": "ANALYSIS_UNAVAILABLE",
                "commitSha": commit_sha,
                "modules": modules,
            })
        return {"status": "ready", "mode": "analysis", "analysisEnabled": True,
                "decisionMode": "candidate", "modelConnected": True,
                "modelProbeMs": application.state.model_load_ms,
                "commitSha": commit_sha,
                "modules": modules}

    @application.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, exc: RequestValidationError):
        if request.url.path.startswith("/internal/v1/goals/"):
            return await goal_validation_error(request, exc)
        return JSONResponse(status_code=422, content={"detail": "INVALID_INPUT"})

    async def goal_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        request_id: str | None = None
        try:
            body = await request.json()
            if isinstance(body, dict) and isinstance(body.get("requestId"), str):
                request_id = body["requestId"][:100]
        except Exception:
            request_id = None
        violations = [
            {
                "field": ".".join(str(part) for part in error.get("loc", [])[1:]),
                "reason": error.get("type", "validation_error"),
            }
            for error in exc.errors()
        ]
        response = ErrorResponse(
            code="VALIDATION_ERROR",
            message="요청 값이 올바르지 않습니다.",
            retryable=False,
            request_id=request_id,
            details={"fallbackAllowed": False, "violations": violations},
        )
        return JSONResponse(
            status_code=422,
            content=response.model_dump(mode="json", by_alias=True, exclude_none=True),
        )


    original_openapi = application.openapi

    def openapi():
        schema = original_openapi()
        envelope = AnalysisReception.model_json_schema(ref_template="#/components/schemas/{model}")
        definitions = envelope.pop("$defs", {})
        schema.setdefault("components", {}).setdefault("schemas", {}).update(definitions)
        schema["components"]["schemas"]["AnalysisReception"] = envelope
        schema["paths"]["/internal/v1/analysis-runs"]["post"]["requestBody"]["content"]["application/json"]["schema"] = {
            "$ref": "#/components/schemas/AnalysisReception"}
        return schema

    application.openapi = openapi
    return application


app = create_app()
