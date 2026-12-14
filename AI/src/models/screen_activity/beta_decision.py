"""Decision gates shared by the local pilot and manual evaluation, after ingress validation."""

import os

from .activity import native_editor, validate_route

STUDY_CONFIDENCE_MIN = 0.60
DEFAULT_OFF_TASK_CONFIDENCE_MIN = 0.60


def _resolve_off_task_threshold(off_task_threshold: float | None) -> float:
    if off_task_threshold is not None:
        return float(off_task_threshold)
    raw = os.environ.get("AI_OFF_TASK_CONFIDENCE_MIN", "").strip()
    if raw:
        try:
            value = float(raw)
            if 0.0 <= value <= 1.0:
                return value
        except ValueError:
            pass
    return DEFAULT_OFF_TASK_CONFIDENCE_MIN


def beta_decision(payload, result, extraction_status="SUCCESS", *, off_task_threshold: float | None = None):
    validate_route(payload)
    if extraction_status == "EXCLUDED":
        raise ValueError("분석 제외 화면입니다.")
    decision = {
        "label": "UNCERTAIN",
        "confidence": None,
        "reasonCode": "INSUFFICIENT_CONTEXT",
        "decisionSource": "empty",
    }
    if extraction_status not in {"SUCCESS", "PARTIAL"}:
        return {**decision, "reasonCode": "ANALYSIS_UNAVAILABLE", "decisionSource": "extraction_status"}

    source = result["decisionSource"]
    label = result["label"]
    decision["decisionSource"] = source
    if source == "native_editor_policy" and native_editor(payload):
        return {**decision, "label": "STUDY", "reasonCode": "SEMANTIC_GOAL_MATCH"}
    if label == "OFF_TASK" and payload["contentSource"] in {"APP_META", "TAB_META"}:
        return {**decision, "decisionSource": "metadata_needs_content"}
    if label == "UNCERTAIN":
        if result["scores"]:
            decision["reasonCode"] = "AMBIGUOUS_CONTEXT"
        return decision
    confidence = (result["scores"] or {}).get(label)
    threshold = _resolve_off_task_threshold(off_task_threshold) if label == "OFF_TASK" else STUDY_CONFIDENCE_MIN
    if confidence is None or confidence < threshold:
        return {**decision, "decisionSource": "low_confidence"}
    reason = {"STUDY": "SEMANTIC_GOAL_MATCH", "OFF_TASK": "SEMANTIC_GOAL_MISMATCH"}[label]
    return {**decision, "label": label, "confidence": confidence, "reasonCode": reason}
