"""Analyze verified Backend input without storing or logging content text."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
from functools import partial
import json
import logging
import re
from time import monotonic, perf_counter
from typing import Annotated, Literal

from fastapi import APIRouter, Header, HTTPException, Request, Security
from fastapi.responses import JSONResponse
from pydantic import Field, ValidationError
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from .auth import BackendAuthenticatedRoute, normalize_trace_id, require_backend
from .reception import (
    REVIEW_CONCEPT_MAX_LENGTH,
    AnalysisDecisionResponse,
    AnalysisReception,
    ReviewEvidence,
)
from .relevance_contract import adapt_screen_request
from .schemas import ErrorResponse, GoalProfile, InternalSchema, SafeInputError
from ..analysis.acquisition_policy import desktop_target_block_reason
from ..preprocessing.adapter import observation_is_current
from ..preprocessing.models import ContentSource, ExtractionStatus
from ..preprocessing.validator import contains_sensitive_data
from ..models.screen_activity.beta_decision import beta_decision
from ..models.screen_activity.deadline_lock import REQUEST_DEADLINE
from ..models.screen_activity.goal_match import (
    GoalMatchOutcome,
    MIN_STAGE_BUDGET_SECONDS,
    _run_locked_budgeted,
    evaluate_goal_match_async,
    goal_terms,
    review_concept,
)
from ..utils.logger import log_event

logger = logging.getLogger(__name__)
MODEL_VERSION = "e5-base-activity-38864"
DECISION_VERSION = "e5-activity-v1-uncalibrated"
MAX_REQUEST_BYTES = 65_536
DEFAULT_ANALYSIS_TOTAL_BUDGET_SECONDS = 4.2
DEFAULT_LEARNING_SUMMARY_TIMEOUT_SECONDS = 18.0
# Isolate blocking summary calls from Starlette's shared threadpool used by /analysis-runs.
_LEARNING_SUMMARY_EXECUTOR = ThreadPoolExecutor(max_workers=8, thread_name_prefix="learning-summary")
router = APIRouter(route_class=BackendAuthenticatedRoute)


def _goal_error_response(
    status_code: int,
    *,
    code: str,
    message: str,
    retryable: bool,
    fallback_allowed: bool = True,
) -> JSONResponse:
    body = ErrorResponse(
        code=code,
        message=message,
        retryable=retryable,
        retry_after_seconds=1 if retryable else None,
        details={"fallbackAllowed": fallback_allowed},
    )
    return JSONResponse(
        status_code=status_code,
        content=body.model_dump(mode="json", by_alias=True, exclude_none=True),
    )


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("DUPLICATE_JSON_KEY")
        result[key] = value
    return result


async def read_payload(request: Request) -> object:
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
        raise HTTPException(415, "JSON_REQUIRED")
    if request.headers.get("content-encoding", "identity").lower() != "identity":
        raise HTTPException(415, "CONTENT_ENCODING_UNSUPPORTED")
    data = bytearray()
    try:
        async for chunk in request.stream():
            if len(data) + len(chunk) > MAX_REQUEST_BYTES:
                raise HTTPException(413, "REQUEST_TOO_LARGE")
            data.extend(chunk)
    except ClientDisconnect:
        raise HTTPException(400, "INCOMPLETE_REQUEST") from None
    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=_unique_object)
    except (ValueError, UnicodeError, RecursionError):
        raise HTTPException(422, "INVALID_INPUT") from None


async def validated_input(request: Request):
    payload = await read_payload(request)
    try:
        envelope = AnalysisReception.parse_safe(payload)
    except (SafeInputError, RecursionError):
        raise HTTPException(422, "INVALID_INPUT") from None
    if envelope.request.guard_status is not None or envelope.context.exclusion_mode.value != "NONE":
        raise HTTPException(409, "GUARD_BLOCKED")
    if envelope.extraction_status is ExtractionStatus.EXCLUDED:
        raise HTTPException(409, "GUARD_BLOCKED")
    try:
        content = adapt_screen_request(envelope.request, envelope.goal, envelope.context,
                                       extraction_status=envelope.extraction_status, ocr=envelope.ocr)
    except ValueError:
        raise HTTPException(422, "OBSERVATION_OR_GOAL_MISMATCH") from None
    if not observation_is_current(content, envelope.context) or not content.is_active_target:
        raise HTTPException(409, "OBSERVATION_NOT_CURRENT")
    if content.content_source is ContentSource.CHROME_VIEWPORT_OCR:
        raise HTTPException(409, "CHROME_OCR_DEFERRED_P1")
    block = desktop_target_block_reason(content.content_source, content.app_name)
    if block:
        raise HTTPException(409, block)
    goals = envelope.request.goals or (envelope.goal,)
    if any(contains_sensitive_data(value) for value in (
            content.text, content.page_title, content.window_title, content.app_name,
            content.url_host, *(term for goal in goals for term in goal_terms(goal)))):
        raise HTTPException(422, "CONTENT_BLOCKED")
    return content, goals, envelope.request.screen_type


@router.post("/internal/v1/analysis-runs", response_model=AnalysisDecisionResponse,
             dependencies=[Security(require_backend)],
             openapi_extra={"requestBody": {"required": True, "content": {
                 "application/json": {"schema": {"$ref": "#/components/schemas/AnalysisReception"}}}}})
async def analyze_relevance(
    request: Request,
    trace_header: Annotated[str | None, Header(alias="X-Trace-Id")] = None,
) -> AnalysisDecisionResponse:
    """Validate the trusted envelope and classify the active screen locally."""
    content, goals, screen_type = await validated_input(request)
    # Backend sends [A-Za-z0-9-]{8,64}; anything else is dropped rather than logged.
    trace_id = normalize_trace_id(trace_header)
    return await run_analysis_async(
        content,
        request.app.state.activity_classifier,
        goals,
        jev_matcher=getattr(request.app.state, "jev_goal_matcher", None),
        activity_lock=request.app.state.activity_lock,
        trace_id=trace_id,
        screen_type=screen_type,
        budget_seconds=getattr(
            request.app.state,
            "analysis_total_budget_seconds",
            DEFAULT_ANALYSIS_TOTAL_BUDGET_SECONDS,
        ),
    )


def _build_payload(content) -> dict:
    return {
        "contentSource": content.content_source.value,
        "metadata": {
            "appName": content.app_name, "pageTitle": content.page_title,
            "windowTitle": content.window_title, "urlHost": content.url_host,
        },
        "contentPayload": {"text": content.text},
    }


def _predict_activity_batch(
    classifier,
    items: list[tuple[dict, ExtractionStatus]],
) -> list[dict]:
    """Batched Stage-1 classification across coalesced concurrent requests."""
    payloads = [payload for payload, _ in items]
    precomputed_views = None
    if hasattr(classifier, "predict_with_embeddings"):
        predictions, precomputed_views = classifier.predict_with_embeddings(payloads)
    else:
        predictions = classifier.predict(payloads)
    outputs: list[dict] = []
    for (payload, extraction_status), prediction in zip(items, predictions, strict=True):
        result = beta_decision(payload, prediction, extraction_status.value)
        ranked = sorted((prediction.get("scores") or {}).items(), key=lambda item: item[1], reverse=True)
        outputs.append(
            {
                "label": result["label"],
                "reasonCode": result["reasonCode"],
                "rule": result["decisionSource"],
                "ranked": ranked[:2],
                "marginPp": prediction.get("marginPp"),
                "precomputedViews": precomputed_views,
            }
        )
    return outputs


def _predict_activity(classifier, payload: dict, extraction_status: ExtractionStatus) -> dict:
    """Classifier output plus the gate that decided it (scores stay internal, never confidence)."""
    return _predict_activity_batch(classifier, [(payload, extraction_status)])[0]


def _extract_review_evidence(classifier, content, payload: dict, goals, goal_id: str | None) -> list[ReviewEvidence]:
    goal = next(item for item in goals if item.goal_id == goal_id)
    concept = review_concept(classifier, content, payload, goal)
    if (concept and len(concept) <= REVIEW_CONCEPT_MAX_LENGTH
            and not re.search(r"(?i)://|www\.", concept) and not contains_sensitive_data(concept)):
        return [ReviewEvidence(conceptLabel=concept, evidenceType="CONCEPT")]
    return []


def goal_decision(outcome: GoalMatchOutcome) -> tuple[str, str, str]:
    """#497: RELATED only with goal evidence; UNRELATED only with evidence it is not study at all."""
    if outcome.status == "MATCHED":
        return "RELATED", "SEMANTIC_GOAL_MATCH", "goal_matched"
    if outcome.status == "FAR":
        # Study of a clearly different subject: kept RELATED/FAR for GOAL_ADD_PROMPT (DR-030).
        return "RELATED", "SEMANTIC_GOAL_MATCH", "goal_far"
    if outcome.not_study:
        return "UNRELATED", "SEMANTIC_GOAL_MISMATCH", "goal_not_study_material"
    if outcome.jev_state == "FAILED":
        return "UNCERTAIN", "ANALYSIS_UNAVAILABLE", "goal_match_failed"
    return "UNCERTAIN", "INSUFFICIENT_CONTEXT", {
        "OK": "goal_evidence_weak",
        "NO_MATCHER": "goal_matcher_off",
        "INPUT_NOT_MATCHABLE": "goal_input_not_matchable",
    }[outcome.jev_state]


def _decision_log_fields(content, activity: dict | None, outcome: GoalMatchOutcome | None,
                         screen_type: str | None) -> dict:
    """Numbers and codes only: no title, URL, body, goal text or concept label."""
    title = content.page_title or content.window_title or ""
    fields = {
        "contentSource": content.content_source.value,
        "extractionStatus": content.extraction_status.value,
        "hasBody": bool(content.text.strip()),
        "titleLen": len(title),
        "textLen": len(content.text),
        "screenType": screen_type,
    }
    if activity is not None:
        ranked = activity["ranked"]
        fields.update(
            modelLabel=activity["label"],
            modelTop1=ranked[0][0] if ranked else None,
            modelTop1Score=round(ranked[0][1], 4) if ranked else None,
            modelTop2=ranked[1][0] if len(ranked) > 1 else None,
            modelTop2Score=round(ranked[1][1], 4) if len(ranked) > 1 else None,
            modelMarginPp=round(activity["marginPp"], 2) if activity["marginPp"] is not None else None,
        )
    if outcome is not None:
        def rounded(value):
            return round(value, 4) if value is not None else None
        fields.update(
            jevState=outcome.jev_state,
            goalE5Max=rounded(outcome.e5_max),
            goalJevMax=rounded(outcome.jev_max),
            jevDifferentStudy=rounded(outcome.different_study),
            jevStudyMaterial=rounded(outcome.study_material),
        )
    return fields


async def run_analysis_async(
    content,
    classifier,
    goals,
    *,
    jev_matcher=None,
    activity_lock=None,
    trace_id: str | None = None,
    screen_type: str | None = None,
    budget_seconds: float | None = None,
) -> AnalysisDecisionResponse:
    budget = DEFAULT_ANALYSIS_TOTAL_BUDGET_SECONDS if budget_seconds is None else max(0.0, budget_seconds)
    started = perf_counter()
    deadline = monotonic() + budget
    # DeadlineLock serves E5 waiters by this deadline so in-flight requests finish first (#558).
    deadline_token = REQUEST_DEADLINE.set(deadline)
    stage1_ms = 0.0
    stage2_ms = 0.0
    timed_out = False
    log_base = {"module": "ai", "component": "screen-analysis", "traceId": trace_id,
                "path": "/internal/v1/analysis-runs"}
    log_event(logger, "ai.call.start", durMs=0, **log_base)
    label, reason, rule = "UNCERTAIN", "ANALYSIS_UNAVAILABLE", "classifier_unavailable"
    goal_id = match_status = None
    activity = outcome = None
    review_evidence: list[ReviewEvidence] = []
    if classifier is None:
        rule = "classifier_not_loaded"
    elif content.extraction_status not in {ExtractionStatus.SUCCESS, ExtractionStatus.PARTIAL}:
        rule = "extraction_status"
    else:
        payload = _build_payload(content)
        stage1_started = perf_counter()
        try:
            if activity_lock is not None and hasattr(activity_lock, "run_batched"):
                activity = await activity_lock.run_batched(
                    deadline,
                    ("stage1", id(classifier)),
                    lambda items: _predict_activity_batch(classifier, items),
                    (payload, content.extraction_status),
                    allow_fast_fail=True,
                )
            else:
                activity = await _run_locked_budgeted(
                    activity_lock,
                    deadline,
                    _predict_activity,
                    classifier,
                    payload,
                    content.extraction_status,
                    allow_fast_fail=True,
                )
        except (TimeoutError, asyncio.TimeoutError):
            timed_out = True
            rule = "stage1_timeout"
            log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_TIMEOUT", traceId=trace_id)
        except Exception:
            # Inference errors may contain input text or local runtime details.
            log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_UNAVAILABLE",
                      traceId=trace_id)
        stage1_ms = round((perf_counter() - stage1_started) * 1000, 1)

        if activity is not None:
            label = {"STUDY": "RELATED", "OFF_TASK": "UNRELATED", "UNCERTAIN": "UNCERTAIN"}[activity["label"]]
            reason, rule = activity["reasonCode"], "classifier_" + activity["rule"]
            # Only study screens go to goal matching (the external transfer scope in DATA_PRIVACY.md).
            if activity["label"] == "STUDY":
                stage2_started = perf_counter()
                remaining = deadline - monotonic()
                if remaining <= 0.1:
                    timed_out = True
                    log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_TIMEOUT",
                              traceId=trace_id)
                    outcome = GoalMatchOutcome(None, "NOT_ENOUGH", "FAILED")
                else:
                    stage2_meta: dict[str, bool] = {}
                    try:
                        outcome = await asyncio.wait_for(
                            evaluate_goal_match_async(
                                classifier,
                                content,
                                payload,
                                goals,
                                jev_matcher=jev_matcher,
                                activity_lock=activity_lock,
                                trace_id=trace_id,
                                short_video=screen_type == "SHORT_VIDEO",
                                budget_seconds=remaining,
                                timings=stage2_meta,
                                precomputed_views=activity.get("precomputedViews"),
                            ),
                            timeout=remaining,
                        )
                        if stage2_meta.get("timedOut"):
                            timed_out = True
                    except (TimeoutError, asyncio.TimeoutError):
                        timed_out = True
                        log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_TIMEOUT",
                                  traceId=trace_id)
                        outcome = GoalMatchOutcome(None, "NOT_ENOUGH", "FAILED")
                    except Exception:
                        log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_UNAVAILABLE",
                                  traceId=trace_id)
                        outcome = GoalMatchOutcome(None, "NOT_ENOUGH", "FAILED")
                stage2_ms = round((perf_counter() - stage2_started) * 1000, 1)
                # Stage 2 timeout without MATCHED/FAR evidence maps to UNCERTAIN / ANALYSIS_UNAVAILABLE (#497).
                label, reason, rule = goal_decision(outcome)
                if label == "RELATED":
                    goal_id, match_status = outcome.goal_id, outcome.status

        if match_status == "MATCHED":
            remaining = deadline - monotonic()
            if remaining > MIN_STAGE_BUDGET_SECONDS:
                try:
                    # review_concept only performs regex/text matching and does not use E5 or activity_lock.
                    review_evidence = await asyncio.wait_for(
                        run_in_threadpool(_extract_review_evidence, classifier, content, payload, goals, goal_id),
                        timeout=remaining,
                    )
                except (TimeoutError, asyncio.TimeoutError):
                    timed_out = True
                    log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_TIMEOUT",
                              traceId=trace_id)
                except Exception:
                    log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_UNAVAILABLE",
                              traceId=trace_id)
            else:
                timed_out = True

    response = AnalysisDecisionResponse(decision=label, confidence=None, reasonCode=reason,
                                        modelVersion=MODEL_VERSION, promptVersion=DECISION_VERSION,
                                        matchedGoalId=goal_id, matchStatus=match_status,
                                        reviewEvidence=review_evidence)
    final_fields = {
        **log_base,
        "durMs": round((perf_counter() - started) * 1000, 1),
        "stage1Ms": stage1_ms,
        "stage2Ms": stage2_ms,
        "timedOut": timed_out,
        **_decision_log_fields(content, activity, outcome, screen_type),
        "rule": rule,
        "decision": label,
        "reasonCode": reason,
        "matchStatus": match_status,
        "matchedGoalId": goal_id,
        "modelVersion": MODEL_VERSION,
    }
    if reason == "ANALYSIS_UNAVAILABLE" or timed_out:
        log_event(
            logger,
            "ai.call.fail",
            level=logging.WARNING,
            error_code="ANALYSIS_TIMEOUT" if timed_out else "ANALYSIS_UNAVAILABLE",
            **final_fields,
        )
    else:
        log_event(logger, "ai.call.ok", **final_fields)
    REQUEST_DEADLINE.reset(deadline_token)
    return response


def run_analysis(content, classifier, goals, *, jev_matcher=None, screen_type=None) -> AnalysisDecisionResponse:
    """Synchronous wrapper for evaluation scripts outside an event loop."""
    import asyncio
    return asyncio.run(run_analysis_async(content, classifier, goals, jev_matcher=jev_matcher,
                                          screen_type=screen_type))


from src.api.goal_routes import get_goal_workflow

class ConfirmedProfileRequest(InternalSchema):
    goal_text: str = Field(alias="goalText", min_length=2, max_length=100, repr=False)
    locale: str = Field(default="ko-KR", min_length=2, max_length=35, pattern=r"^[A-Za-z0-9-]+$")


class ConfirmedProfileResponse(InternalSchema):
    profile: GoalProfile = Field(alias="goalProfile")
    model_config = {"serialize_by_alias": True}


@router.post("/internal/v1/goals/profile", response_model=ConfirmedProfileResponse,
             dependencies=[Security(require_backend)])
async def generate_confirmed_profile(
    request: ConfirmedProfileRequest,
    http_request: Request,
    trace_header: Annotated[str | None, Header(alias="X-Trace-Id")] = None,
) -> ConfirmedProfileResponse:
    from src.api.schemas import GoalClarifyRequest
    from src.config import get_settings
    from src.models.errors import InvalidModelResponseError, ModelConfigurationError, ModelUnavailableError
    from src.models.llm_client import ClaudeGoalGenerationClient

    goal = request.goal_text.strip()
    if len(goal) < 2 or len(goal) > 100 or contains_sensitive_data(goal):
        raise HTTPException(422, "INVALID_GOAL_TEXT")
    app_state = getattr(getattr(http_request, "app", None), "state", None)
    shared_claude = getattr(app_state, "goal_claude_client", None)
    owns_generator = shared_claude is None
    if shared_claude is not None:
        generator = shared_claude
    else:
        settings = get_settings().model_copy(update={"goal_assistance_max_retries": 0})
        generator = ClaudeGoalGenerationClient(settings)
    trace_id = normalize_trace_id(trace_header)
    log_fields = {"module": "ai", "component": "goal-profile", "traceId": trace_id,
                  "path": "/internal/v1/goals/profile"}
    started = perf_counter()
    log_event(logger, "ai.call.start", durMs=0, **log_fields)
    try:
        draft = await generator.generate_profile(GoalClarifyRequest(
            requestId="confirmed-profile", goalText=goal, locale=request.locale, conversationTurn=0))
        profile = GoalProfile.model_validate(draft.model_dump(by_alias=True, mode="json",
            include={"main_topic", "purpose", "core_topics", "supporting_topics", "expected_activities"}))
        if any(contains_sensitive_data(term) for term in (
            profile.main_topic, *profile.core_topics, *profile.supporting_topics, *profile.expected_activities
        )):
            raise ValueError("CONTENT_BLOCKED")
        log_event(logger, "ai.call.ok", durMs=round((perf_counter() - started) * 1000, 1), **log_fields)
        return ConfirmedProfileResponse(goalProfile=profile)
    except (ValidationError, ValueError, InvalidModelResponseError):
        log_event(logger, "ai.call.fail", level=logging.WARNING, error_code="INVALID_MODEL_RESPONSE",
                  durMs=round((perf_counter() - started) * 1000, 1), **log_fields)
        return _goal_error_response(
            502,
            code="INVALID_MODEL_RESPONSE",
            message="AI 응답을 확인하지 못했습니다. 다시 시도해 주세요.",
            retryable=True,
        )
    except ModelUnavailableError:
        log_event(logger, "ai.call.fail", level=logging.WARNING, error_code="AI_UNAVAILABLE",
                  durMs=round((perf_counter() - started) * 1000, 1), **log_fields)
        return _goal_error_response(
            503,
            code="AI_UNAVAILABLE",
            message="AI 서비스를 일시적으로 사용할 수 없습니다.",
            retryable=True,
        )
    except ModelConfigurationError:
        log_event(logger, "ai.call.fail", level=logging.WARNING, error_code="AI_UNAVAILABLE",
                  durMs=round((perf_counter() - started) * 1000, 1), **log_fields)
        return _goal_error_response(
            503,
            code="AI_UNAVAILABLE",
            message="AI 서비스 설정을 확인해야 합니다.",
            retryable=False,
        )
    finally:
        if owns_generator:
            await generator.aclose()


class LearningSummaryEvidenceInput(InternalSchema):
    concept: str = Field(min_length=1, max_length=120, repr=False)
    observation: str | None = Field(default=None, max_length=2_000, repr=False)
    label: Literal["RELATED", "SUPPORTING", "OFF_TASK", "UNCERTAIN", "UNRELATED"] = "RELATED"
    page_type: str = Field(default="DOCUMENTATION", alias="pageType", min_length=1, max_length=64)


class LearningSummaryRequest(InternalSchema):
    session_id: str = Field(alias="sessionId", min_length=1, max_length=128)
    goal_snapshot: str = Field(alias="goalSnapshot", min_length=2, max_length=100, repr=False)
    record_consent: bool = Field(alias="recordConsent")
    review_evidence: list[LearningSummaryEvidenceInput] = Field(alias="reviewEvidence", max_length=30, repr=False)


class LearningSummaryConceptOutput(InternalSchema):
    name: str
    brief_explanation: str = Field(alias="briefExplanation")
    session_evidence: str = Field(alias="sessionEvidence")


class LearningSummaryPayloadOutput(InternalSchema):
    overview: str
    key_concepts: list[LearningSummaryConceptOutput] = Field(alias="keyConcepts")
    next_start_prompt: str = Field(alias="nextStartPrompt")


class LearningSummaryResponse(InternalSchema):
    status: Literal["READY", "INSUFFICIENT_DATA"]
    summary: LearningSummaryPayloadOutput | None = None
    accepted_count: int = Field(alias="acceptedCount")
    failure_codes: list[str] = Field(default_factory=list, alias="failureCodes")
    model_version: str = Field(alias="modelVersion")
    prompt_version: str = Field(alias="promptVersion")
    model_config = {"serialize_by_alias": True}


@router.post("/internal/v1/learning-summaries", response_model=LearningSummaryResponse,
             dependencies=[Security(require_backend)])
async def create_learning_summary(
    body: LearningSummaryRequest,
    request: Request,
    trace_header: Annotated[str | None, Header(alias="X-Trace-Id")] = None,
) -> LearningSummaryResponse:
    """Generate a grounded session learning summary from validated reviewEvidence."""
    from ..learning_summary_demo import DemoEvidence
    from ..learning_summary_openai import (
        PROMPT_VERSION,
        generate_synthetic_evidence_summary,
        resolve_summary_model,
    )

    trace_id = normalize_trace_id(trace_header)
    log_fields = {"module": "ai", "component": "learning-summary", "traceId": trace_id,
                  "path": "/internal/v1/learning-summaries"}
    started = perf_counter()
    log_event(logger, "ai.call.start", durMs=0, **log_fields)

    evidences = [
        DemoEvidence(
            concept=item.concept,
            observation=(item.observation or "").strip(),
            label=item.label,
            page_type=item.page_type,
        )
        for item in body.review_evidence
    ]
    client_factory = getattr(request.app.state, "learning_summary_client_factory", None)
    client = (
        client_factory()
        if client_factory
        else getattr(request.app.state, "learning_summary_client", None)
    )
    timeout_seconds = getattr(
        request.app.state,
        "learning_summary_timeout_seconds",
        DEFAULT_LEARNING_SUMMARY_TIMEOUT_SECONDS,
    )

    executor = getattr(request.app.state, "learning_summary_executor", None) or _LEARNING_SUMMARY_EXECUTOR
    try:
        loop = asyncio.get_running_loop()
        outcome = await asyncio.wait_for(
            loop.run_in_executor(
                executor,
                partial(
                    generate_synthetic_evidence_summary,
                    body.goal_snapshot,
                    evidences,
                    record_consent=body.record_consent,
                    client=client,
                    trace_id=trace_id,
                    budget_seconds=timeout_seconds,
                ),
            ),
            timeout=timeout_seconds,
        )
    except (TimeoutError, asyncio.TimeoutError):
        dur_ms = round((perf_counter() - started) * 1000, 1)
        log_event(
            logger,
            "ai.call.fail",
            level=logging.WARNING,
            error_code="BUDGET_EXHAUSTED",
            durMs=dur_ms,
            **log_fields,
        )
        raise HTTPException(503, "BUDGET_EXHAUSTED") from None
    dur_ms = round((perf_counter() - started) * 1000, 1)

    if outcome.status == "FAILED":
        error_code = outcome.failure_codes[-1] if outcome.failure_codes else "SUMMARY_FAILED"
        log_event(logger, "ai.call.fail", level=logging.WARNING, error_code=error_code,
                  durMs=dur_ms, **log_fields)
        if outcome.failure_codes == ("INVALID_INPUT",):
            raise HTTPException(422, "INVALID_INPUT")
        raise HTTPException(503, error_code)

    log_event(logger, "ai.call.ok", durMs=dur_ms, **log_fields)
    summary_payload = None
    if outcome.summary is not None:
        summary_payload = LearningSummaryPayloadOutput.model_validate(outcome.summary)
    return LearningSummaryResponse(
        status=outcome.status,
        summary=summary_payload,
        acceptedCount=outcome.accepted_count,
        failureCodes=list(outcome.failure_codes),
        modelVersion=resolve_summary_model(client=client),
        promptVersion=PROMPT_VERSION,
    )
