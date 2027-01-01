"""Offline integrity and encoder setup tests for the combined_v12 e5-base checkpoint."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import torch

from AI.src.models.screen_activity import setup_encoder

MODEL_DIR = Path(__file__).resolve().parents[1] / "src" / "models" / "screen_activity" / "model"


def test_screen_activity_manifest_and_head_integrity():
    from AI.src.models.screen_activity.activity import TwoBranchHead

    manifest = json.loads((MODEL_DIR / "manifest.json").read_text(encoding="utf-8"))
    head_path = MODEL_DIR / "activity-head.pt"
    with head_path.open("rb") as handle:
        head_sha = hashlib.file_digest(handle, "sha256").hexdigest()

    assert manifest["baseEncoder"] == setup_encoder.REPO == "intfloat/multilingual-e5-base"
    assert manifest["rows"] == 38864
    assert manifest["realRows"] == 30657
    assert manifest["realRatio"] == 0.7888
    assert manifest["realMacosDesktopOcrRows"] == 284
    assert manifest["realMacosAppMetaRows"] == 52
    assert manifest["eval600OverlapRows"] == 0
    assert manifest["usesGoal"] is False
    assert manifest["headSHA256"] == head_sha
    assert manifest["encoderSHA256"] == setup_encoder.WEIGHTS_SHA256

    head = torch.load(head_path, weights_only=True, map_location="cpu")
    assert head["headType"] == "two_branch_mlp"
    assert head["denseIdx"] == [0, 1536, 7680, 9530]
    assert head["sparseIdx"] == [1536, 7680]
    assert len(head["scales"]) == 9
    mlp = TwoBranchHead(dense_dim=3386, sparse_dim=6144, h1=head["h1"], h2=head["h2"])
    mlp.load_state_dict(head["stateDict"])
    mlp.eval()
    logits = mlp(torch.zeros((2, 3386)), torch.zeros((2, 6144)))
    assert tuple(logits.shape) == (2, 3)

    # Verify bundled S7z OOD Looped MoE refiner loads cleanly under weights_only=True
    from AI.src.models.screen_activity.looped_moe import OodLoopedMoeRefiner

    assert "oodLoopedMoe" in head
    refiner = OodLoopedMoeRefiner(head["oodLoopedMoe"])
    assert len(refiner.experts) >= 3
    assert refiner.it_study_centroid.shape == (768,)
    dummy_mat = torch.zeros((2, 9530)).numpy()
    refined = refiner.refine(logits, dummy_mat, head["scales"], ["CHROME_DOM", "TAB_META"])
    assert tuple(refined.shape) == (2, 3)


def test_ood_looped_moe_preserves_in_distribution_it_logits_and_supports_rollback(monkeypatch):
    import numpy as np

    from AI.src.models.screen_activity.looped_moe import (
        OodLoopedMoeRefiner,
        ood_looped_moe_enabled,
    )

    monkeypatch.delenv("AI_OOD_LOOPED_MOE_ENABLED", raising=False)
    assert ood_looped_moe_enabled() is True
    monkeypatch.setenv("AI_OOD_LOOPED_MOE_ENABLED", "false")
    assert ood_looped_moe_enabled() is False
    monkeypatch.delenv("AI_OOD_LOOPED_MOE_ENABLED", raising=False)

    head = torch.load(MODEL_DIR / "activity-head.pt", weights_only=True, map_location="cpu")
    refiner = OodLoopedMoeRefiner(head["oodLoopedMoe"])
    scales = list(head["scales"])
    base_logits = torch.tensor([[2.5, -1.5, -0.5]], dtype=torch.float32)

    # Exact IT centroid => non_it == 0.0 => fast-path must return v13 logits bit-identically.
    mat_it = np.zeros((1, 9530), dtype=np.float32)
    mat_it[0, 0:768] = refiner.it_study_centroid * float(scales[0])
    out_it = refiner.refine(base_logits, mat_it, scales, ["CHROME_DOM"])
    assert torch.equal(out_it, base_logits)

    # Orthogonal vector => non_it == 1.0 => refiner activates and shifts logits.
    ortho = np.zeros(768, dtype=np.float32)
    idx = int(np.argmin(np.abs(refiner.it_study_centroid)))
    ortho[idx] = 1.0
    ortho = ortho - float(ortho @ refiner.it_study_centroid) * refiner.it_study_centroid
    ortho /= float(np.linalg.norm(ortho))
    mat_ood = np.zeros((1, 9530), dtype=np.float32)
    mat_ood[0, 0:768] = ortho * float(scales[0])
    out_ood = refiner.refine(base_logits, mat_ood, scales, ["CHROME_DOM"])
    assert not torch.allclose(out_ood, base_logits)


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


def test_extended_evidence_disambiguation_and_interior_conflict_signals():
    from AI.src.models.screen_activity.evidence import features as evidence_features

    disambig_screen = (
        "1945 - 위키백과, 우리 모두의 백과사전",
        "1945 - 위키백과, 우리 모두의 백과사전 1945는 다음을 의미한다. 자연수 1945 드라마 영화 동음이의어 문서",
    )
    study_outer = (
        "Python asyncio 이벤트 루프 튜토리얼 공식 문서 구현 예제 def run_loop(): assert True " * 12
    )
    needle_mid = (
        " 타임세일 지금 바로 구매하기 및 장바구니 담기 결제하기 무료배송 쿠폰 적용! " * 3
    )
    mixed_long_screen = (
        "Python asyncio 튜토리얼",
        f"Python asyncio 튜토리얼\n{study_outer}\n{needle_mid}\n{study_outer}",
    )
    tech_control_mid = (
        " 전자상거래 주문 도메인에서 장바구니 재고 락 경합과 트랜잭션 격리 수준 단위 테스트를 검증한다. " * 3
    )
    tech_control_screen = (
        "Python asyncio 튜토리얼",
        f"Python asyncio 튜토리얼\n{study_outer}\n{tech_control_mid}\n{study_outer}",
    )

    legacy = evidence_features([disambig_screen], include_extended=False)
    assert legacy.shape == (1, 28)

    ext = evidence_features(
        [disambig_screen, mixed_long_screen, tech_control_screen],
        include_extended=True,
    )
    assert ext.shape == (3, 32)
    # Disambiguation body cue (col 29) fires on disambiguation page, not on technical control.
    assert ext[0, 29] > 0.0
    assert ext[2, 29] == 0.0
    # Interior leisure burst & study-conflict cues (cols 30, 31) fire on needle_mid, NOT on tech noun "장바구니 재고 락".
    assert ext[1, 30] > 0.0 and ext[1, 31] > 0.0
    assert ext[2, 30] == 0.0 and ext[2, 31] == 0.0


def test_embed_cache_key_stores_sha256_digest_never_raw_text():
    from AI.src.models.screen_activity.activity import _embed_cache_key

    secret_text = "민감할 수 있는 화면 원문 텍스트입니다"
    key = _embed_cache_key("passage", secret_text)
    assert isinstance(key, bytes) and len(key) == 32
    assert secret_text.encode("utf-8") not in key
    assert key != _embed_cache_key("query", secret_text)
