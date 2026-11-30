import json
import logging
from typing import Any


ALLOWED_METADATA = {
    "request_id",
    "clarity_status",
    "model",
    "latency_ms",
    "retry_count",
    "token_usage",
    "error_code",
    "http_status",
    "path",
    "traceId",
    "durMs",
    "stage1Ms",
    "stage2Ms",
    "timedOut",
    "module",
    "component",
    # Screen-analysis decision trace (#497): codes, lengths and model numbers only.
    "contentSource",
    "extractionStatus",
    "hasBody",
    "titleLen",
    "textLen",
    "screenType",
    "modelLabel",
    "modelTop1",
    "modelTop1Score",
    "modelTop2",
    "modelTop2Score",
    "modelMarginPp",
    "rule",
    "decision",
    "reasonCode",
    "matchStatus",
    "matchedGoalId",
    "jevState",
    "goalE5Max",
    "goalJevMax",
    "jevDifferentStudy",
    "jevStudyMaterial",
    "modelVersion",
}


def configure_logging(level: int = logging.INFO) -> None:
    logging.basicConfig(level=level, format="%(message)s")


def log_event(logger: logging.Logger, event: str, *, level: int = logging.INFO, **metadata: Any) -> None:
    """Log allowlisted operational metadata; user/model text is dropped by design."""

    safe = {key: value for key, value in metadata.items() if key in ALLOWED_METADATA}
    logger.log(level, json.dumps({"event": event, **safe}, ensure_ascii=False, default=str))
