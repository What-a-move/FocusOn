"""Offline integrity and encoder setup tests for the combined_v12 e5-base checkpoint."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import torch

from AI.src.models.screen_activity import setup_encoder

MODEL_DIR = Path(__file__).resolve().parents[1] / "src" / "models" / "screen_activity" / "model"


def test_screen_activity_manifest_and_head_integrity():
    manifest = json.loads((MODEL_DIR / "manifest.json").read_text(encoding="utf-8"))
    head_path = MODEL_DIR / "activity-head.pt"
    with head_path.open("rb") as handle:
        head_sha = hashlib.file_digest(handle, "sha256").hexdigest()

    assert manifest["baseEncoder"] == setup_encoder.REPO == "intfloat/multilingual-e5-base"
    assert manifest["rows"] == 39019
    assert manifest["realRows"] == 30812
    assert manifest["realRatio"] == 0.7897
    assert manifest["realMacosDesktopOcrRows"] == 284
    assert manifest["realMacosAppMetaRows"] == 52
    assert manifest["usesGoal"] is False
    assert manifest["headSHA256"] == head_sha
    assert manifest["encoderSHA256"] == setup_encoder.WEIGHTS_SHA256

    head = torch.load(head_path, weights_only=True, map_location="cpu")
    assert tuple(head["weights"].shape) == (3, 8758)
    assert tuple(head["bias"].shape) == (3,)
    assert len(head["scales"]) == 8


def test_setup_encoder_replaces_stale_files_from_verified_snapshot(tmp_path, monkeypatch):
    model_dir = tmp_path / "model"
    encoder_dir = model_dir / "encoder"
    encoder_dir.mkdir(parents=True)
    (encoder_dir / "stale_e5_small.txt").write_text("stale", encoding="utf-8")

    snapshot_dir = tmp_path / "hf_snapshot"
    snapshot_dir.mkdir()
    expected = {**setup_encoder.TOKENIZER_FILES, "model.safetensors": setup_encoder.WEIGHTS_SHA256}
    patched_tokenizer = {}
    weights_sha = None
    for idx, name in enumerate(expected):
        raw = f"dummy-{name}-{idx}".encode("utf-8")
        (snapshot_dir / name).write_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()
        if name == "model.safetensors":
            weights_sha = digest
        else:
            patched_tokenizer[name] = digest

    (model_dir / "manifest.json").write_text(json.dumps({"encoderSHA256": weights_sha}), encoding="utf-8")
    monkeypatch.setattr(setup_encoder, "ENCODER", encoder_dir)
    monkeypatch.setattr(setup_encoder, "TOKENIZER_FILES", patched_tokenizer)
    monkeypatch.setattr(setup_encoder, "WEIGHTS_SHA256", weights_sha)
    monkeypatch.setattr(setup_encoder, "snapshot_download", lambda **kwargs: str(snapshot_dir))

    setup_encoder.main()

    assert not (encoder_dir / "stale_e5_small.txt").exists()
    for name in expected:
        assert (encoder_dir / name).read_bytes() == (snapshot_dir / name).read_bytes()


def test_beta_decision_asymmetric_off_task_threshold():
    from AI.src.models.screen_activity.beta_decision import beta_decision

    payload = {
        "contentSource": "CHROME_DOM",
        "metadata": {"appName": "Google Chrome", "pageTitle": "테스트"},
        "contentPayload": {"text": "본문"},
    }
    off_mid = {
        "label": "OFF_TASK",
        "rawLabel": "OFF_TASK",
        "marginPp": 50.0,
        "scores": {"STUDY": 0.15, "OFF_TASK": 0.75, "UNCERTAIN": 0.10},
        "decisionSource": "model",
    }
    study_mid = {
        "label": "STUDY",
        "rawLabel": "STUDY",
        "marginPp": 50.0,
        "scores": {"STUDY": 0.75, "OFF_TASK": 0.15, "UNCERTAIN": 0.10},
        "decisionSource": "model",
    }
    # Default 0.60 preserves v12 baseline; optional asymmetric override raises OFF_TASK only.
    assert beta_decision(payload, off_mid)["label"] == "OFF_TASK"
    assert beta_decision(payload, off_mid, off_task_threshold=0.80)["label"] == "UNCERTAIN"
    assert beta_decision(payload, study_mid, off_task_threshold=0.80)["label"] == "STUDY"


def test_activity_temperature_resolver_validation(monkeypatch):
    import pytest

    from AI.src.models.screen_activity.activity import _resolve_temperature

    monkeypatch.delenv("AI_ACTIVITY_TEMPERATURE", raising=False)
    assert _resolve_temperature(None) == 1.0
    monkeypatch.setenv("AI_ACTIVITY_TEMPERATURE", "1.7")
    assert _resolve_temperature(None) == 1.7
    with pytest.raises(ValueError):
        _resolve_temperature(0.0)
