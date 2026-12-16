"""Loop-engineering benchmark comparing PyTorch FP32 vs ONNX Runtime FP32/INT8 for E5."""
from __future__ import annotations

import argparse
from collections import Counter
import json
import os
from pathlib import Path
import resource
import subprocess
import sys
import time
import zipfile

import numpy as np

DEFAULT_ZIP = Path(
    "/Users/kshi3430/what-a-move/FocusOn/AI/evaluation/dev-v12-benchmark/focuson-combined-v12-eval-600.zip"
)
WORK_ROOT = Path(__file__).resolve().parents[1]
MODEL_DIR = WORK_ROOT / "src" / "models" / "screen_activity" / "model"
BENCH_DIR = Path("/tmp/focuson-onnx-bench")
LABELS = ("STUDY", "OFF_TASK", "UNCERTAIN")


def _peak_rss_mib() -> float:
    usage = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    if sys.platform == "darwin":
        return round(usage / (1024 * 1024), 1)
    return round(usage / 1024, 1)


def _dir_size_mb(path: Path) -> float:
    if path.is_file():
        return round(path.stat().st_size / (1024 * 1024), 2)
    total = sum(p.stat().st_size for p in path.rglob("*") if p.is_file())
    return round(total / (1024 * 1024), 2)


def load_eval_600(zip_path: Path) -> list[dict]:
    rows: list[dict] = []
    with zipfile.ZipFile(zip_path) as zf:
        names = sorted(
            name
            for name in zf.namelist()
            if name.startswith("eval/eval-") and name.endswith(".jsonl")
        )
        for name in names:
            with zf.open(name) as handle:
                for line in handle:
                    if line.strip():
                        rows.append(json.loads(line))
    expected_counts = Counter(row["expectedLabel"] for row in rows)
    if len(rows) != 600 or expected_counts != {"STUDY": 300, "OFF_TASK": 150, "UNCERTAIN": 150}:
        raise ValueError(f"Unexpected 600-case eval distribution: len={len(rows)}, {expected_counts}")
    return rows


def _macro_f1(pairs: list[tuple[str, str]]) -> float:
    f1s: list[float] = []
    for label in LABELS:
        tp = sum(1 for y, p in pairs if y == label and p == label)
        fp = sum(1 for y, p in pairs if y != label and p == label)
        fn = sum(1 for y, p in pairs if y == label and p != label)
        prec = tp / (tp + fp) if (tp + fp) else 0.0
        rec = tp / (tp + fn) if (tp + fn) else 0.0
        f1s.append((2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0)
    return round(100.0 * sum(f1s) / len(LABELS), 4)


def _confusion(pairs: list[tuple[str, str]]) -> dict[str, dict[str, int]]:
    matrix: dict[str, dict[str, int]] = {y: {p: 0 for p in LABELS} for y in LABELS}
    for y, p in pairs:
        matrix[y][p] += 1
    return matrix


def prepare_onnx_artifacts(out_dir: Path, *, force: bool = False) -> dict[str, str]:
    import torch
    from transformers import AutoModel, AutoTokenizer
    from onnxruntime.quantization import QuantType, quantize_dynamic
    from onnxruntime.quantization.shape_inference import quant_pre_process

    out_dir.mkdir(parents=True, exist_ok=True)
    fp32_path = out_dir / "e5_fp32.onnx"
    pre_path = out_dir / "e5_fp32_pre.onnx"
    int8_path = out_dir / "e5_int8.onnx"
    int8_matmul_path = out_dir / "e5_int8_matmul.onnx"

    encoder_dir = MODEL_DIR / "encoder"
    if force or not fp32_path.exists():
        torch.set_num_threads(2)
        tokenizer = AutoTokenizer.from_pretrained(encoder_dir, local_files_only=True, fix_mistral_regex=False)
        model = AutoModel.from_pretrained(encoder_dir, local_files_only=True).eval().to("cpu")

        class _NormalizedE5Wrapper(torch.nn.Module):
            def __init__(self, inner):
                super().__init__()
                self.inner = inner

            def forward(self, input_ids: torch.Tensor, attention_mask: torch.Tensor) -> torch.Tensor:
                hidden = self.inner(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
                mask = attention_mask.unsqueeze(-1).to(hidden.dtype)
                pooled = (hidden * mask).sum(dim=1) / torch.clamp(mask.sum(dim=1), min=1e-9)
                return torch.nn.functional.normalize(pooled, p=2, dim=1)

        wrapper = _NormalizedE5Wrapper(model).eval()
        sample = tokenizer(
            ["passage: FocusOn ONNX export probe", "passage: short"],
            padding=True,
            truncation=True,
            max_length=192,
            return_tensors="pt",
        )
        with torch.inference_mode():
            torch.onnx.export(
                wrapper,
                (sample["input_ids"], sample["attention_mask"]),
                str(fp32_path),
                input_names=["input_ids", "attention_mask"],
                output_names=["embeddings"],
                dynamic_axes={
                    "input_ids": {0: "batch", 1: "seq"},
                    "attention_mask": {0: "batch", 1: "seq"},
                    "embeddings": {0: "batch"},
                },
                opset_version=17,
                do_constant_folding=True,
                dynamo=False,
            )

    if force or not pre_path.exists():
        quant_pre_process(str(fp32_path), str(pre_path), skip_symbolic_shape=False)

    if force or not int8_path.exists():
        quantize_dynamic(
            model_input=str(pre_path),
            model_output=str(int8_path),
            weight_type=QuantType.QInt8,
        )

    if force or not int8_matmul_path.exists():
        quantize_dynamic(
            model_input=str(pre_path),
            model_output=str(int8_matmul_path),
            op_types_to_quantize=["MatMul"],
            per_channel=True,
            weight_type=QuantType.QInt8,
        )

    return {
        "fp32": str(fp32_path),
        "int8": str(int8_path),
        "int8_matmul": str(int8_matmul_path),
    }


def _patch_onnx_encoder(clf, onnx_path: Path, *, threads: int = 2):
    import onnxruntime as ort

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = threads
    opts.inter_op_num_threads = 1
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    session = ort.InferenceSession(
        str(onnx_path), sess_options=opts, providers=["CPUExecutionProvider"]
    )
    encoder = clf.encoder
    hidden_size = encoder.model.config.hidden_size
    encoder.device = "cpu"
    encoder.model = None

    def onnx_embed(texts, *, role="passage"):
        from src.models.screen_activity.activity import EMBED_CACHE_MAX, EMBED_SUBBATCH_SIZE, _embed_cache_key

        unique = list(dict.fromkeys(text for text in texts if text))
        vectors = {"": np.zeros(hidden_size, dtype=np.float32)}
        if not unique:
            return vectors

        missing = []
        with encoder._cache_lock:
            for text in unique:
                key = _embed_cache_key(role, text)
                cached = encoder._embed_cache.get(key)
                if cached is not None:
                    encoder._embed_cache.move_to_end(key)
                    vectors[text] = cached
                else:
                    missing.append((text, key))

        if not missing:
            return vectors

        ordered = (
            sorted(missing, key=lambda pair: len(pair[0]))
            if len(missing) > EMBED_SUBBATCH_SIZE
            else missing
        )
        computed = []
        for start in range(0, len(ordered), EMBED_SUBBATCH_SIZE):
            chunk = ordered[start : start + EMBED_SUBBATCH_SIZE]
            batch_texts = [pair[0] for pair in chunk]
            tokens = encoder.tokenizer(
                [f"{role}: {text}" for text in batch_texts],
                padding=True,
                truncation=True,
                max_length=192,
                return_tensors="np",
            )
            ort_inputs = {
                "input_ids": tokens["input_ids"].astype(np.int64, copy=False),
                "attention_mask": tokens["attention_mask"].astype(np.int64, copy=False),
            }
            embeddings = session.run(["embeddings"], ort_inputs)[0].astype(np.float32, copy=False)
            for (text, key), vec in zip(chunk, embeddings, strict=True):
                vectors[text] = vec
                computed.append((key, vec))

        with encoder._cache_lock:
            for key, vec in computed:
                encoder._embed_cache[key] = vec
                encoder._embed_cache.move_to_end(key)
            while len(encoder._embed_cache) > EMBED_CACHE_MAX:
                encoder._embed_cache.popitem(last=False)
        return vectors

    encoder.embed = onnx_embed
    return session


def _latency_buckets(rows: list[dict]) -> dict[str, list[dict]]:
    tab_meta = next(
        row["input"]
        for row in rows
        if row["input"].get("contentSource") == "TAB_META"
        and row["input"].get("metadata", {}).get("pageTitle")
    )
    dom_rows = [
        row["input"]
        for row in rows
        if row["input"].get("contentSource") == "CHROME_DOM"
        and (row["input"].get("contentPayload") or {}).get("text")
    ]
    short_dom = next(
        inp for inp in dom_rows if 120 <= len((inp.get("contentPayload") or {}).get("text", "")) <= 450
    )
    long_doms = [
        inp for inp in dom_rows if len((inp.get("contentPayload") or {}).get("text", "")) > 1200
    ]
    if len(long_doms) < 4:
        long_doms = sorted(
            dom_rows,
            key=lambda inp: len((inp.get("contentPayload") or {}).get("text", "")),
            reverse=True,
        )[:4]
    return {
        "tab_meta_b1": [tab_meta],
        "short_dom_b1": [short_dom],
        "long_dom_b1": [long_doms[0]],
        "long_dom_b4": long_doms[:4],
    }


def _measure_latency(clf, payloads: list[dict], *, warmup: int = 3, runs: int = 20) -> dict[str, float]:
    for _ in range(warmup):
        clf.encoder._embed_cache.clear()
        clf.predict(payloads)
    samples_ms: list[float] = []
    for _ in range(runs):
        clf.encoder._embed_cache.clear()
        started = time.perf_counter()
        clf.predict(payloads)
        samples_ms.append((time.perf_counter() - started) * 1000.0)
    arr = np.array(samples_ms, dtype=np.float64)
    return {
        "p50Ms": round(float(np.percentile(arr, 50)), 2),
        "p95Ms": round(float(np.percentile(arr, 95)), 2),
        "meanMs": round(float(np.mean(arr)), 2),
    }


def run_variant(variant: str, zip_path: Path, out_dir: Path, *, threads: int = 2) -> dict:
    os.environ["AI_TORCH_NUM_THREADS"] = str(threads)
    os.environ["OMP_NUM_THREADS"] = str(threads)
    os.environ["MKL_NUM_THREADS"] = str(threads)
    os.environ["OPENBLAS_NUM_THREADS"] = str(threads)
    sys.path.insert(0, str(WORK_ROOT))

    import torch
    from src.models.screen_activity.activity import ActivityClassifier, parts

    torch.set_num_threads(threads)
    try:
        torch.set_num_interop_threads(1)
    except RuntimeError:
        pass

    load_started = time.perf_counter()
    clf = ActivityClassifier(MODEL_DIR)
    clf.encoder.device = "cpu"
    if clf.encoder.model is not None:
        clf.encoder.model.to("cpu")

    if variant == "pytorch_fp32":
        model_size_mb = _dir_size_mb(MODEL_DIR / "encoder" / "model.safetensors")
    else:
        path_map = {
            "onnx_fp32": out_dir / "e5_fp32.onnx",
            "onnx_int8": out_dir / "e5_int8.onnx",
            "onnx_int8_matmul": out_dir / "e5_int8_matmul.onnx",
        }
        model_path = path_map[variant]
        _patch_onnx_encoder(clf, model_path, threads=threads)
        model_size_mb = _dir_size_mb(model_path)

    clf.predict([{"contentSource": "TAB_META", "metadata": {"pageTitle": "FocusOn warmup"}}])
    load_ms = round((time.perf_counter() - load_started) * 1000.0, 1)

    rows = load_eval_600(zip_path)
    payloads = [row["input"] for row in rows]

    clf.encoder._embed_cache.clear()
    eval_started = time.perf_counter()
    preds, vectors = clf.predict_with_embeddings(payloads)
    eval_ms = round((time.perf_counter() - eval_started) * 1000.0, 1)

    pairs = [(row["expectedLabel"], pred["label"]) for row, pred in zip(rows, preds, strict=True)]
    confusion = _confusion(pairs)
    correct = sum(1 for y, p in pairs if y == p)
    accuracy = round(100.0 * correct / len(rows), 4)
    macro_f1 = _macro_f1(pairs)

    unique_texts = [parts(inp)[1] for inp in payloads]
    emb_matrix = np.stack([vectors[text] for text in unique_texts]).astype(np.float32)
    emb_path = out_dir / f"{variant}_embeddings.npy"
    np.save(emb_path, emb_matrix)

    buckets = _latency_buckets(rows)
    latency = {name: _measure_latency(clf, batch) for name, batch in buckets.items()}

    result = {
        "variant": variant,
        "threads": threads,
        "loadAndWarmupMs": load_ms,
        "eval600Ms": eval_ms,
        "modelDiskMb": model_size_mb,
        "peakRssMib": _peak_rss_mib(),
        "accuracyPct": accuracy,
        "correctCount": correct,
        "totalCount": len(rows),
        "macroF1Pct": macro_f1,
        "studyToOffTask": confusion["STUDY"]["OFF_TASK"],
        "uncertainToOffTask": confusion["UNCERTAIN"]["OFF_TASK"],
        "confusion": confusion,
        "latency": latency,
        "predictions": [
            {
                "caseId": row["caseId"],
                "expected": row["expectedLabel"],
                "label": pred["label"],
                "rawLabel": pred["rawLabel"],
                "marginPp": pred["marginPp"],
                "scores": pred["scores"],
            }
            for row, pred in zip(rows, preds, strict=True)
        ],
    }
    (out_dir / f"{variant}.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return result


def _compare_to_baseline(base: dict, cand: dict, out_dir: Path) -> dict:
    base_emb = np.load(out_dir / f"{base['variant']}_embeddings.npy")
    cand_emb = np.load(out_dir / f"{cand['variant']}_embeddings.npy")
    cos = np.sum(base_emb * cand_emb, axis=1)

    flips: list[dict] = []
    max_prob_diffs: list[float] = []
    for b_row, c_row in zip(base["predictions"], cand["predictions"], strict=True):
        if b_row["scores"] and c_row["scores"]:
            diff = max(abs(b_row["scores"][lbl] - c_row["scores"][lbl]) for lbl in LABELS)
            max_prob_diffs.append(diff)
        if b_row["label"] != c_row["label"]:
            flips.append(
                {
                    "caseId": b_row["caseId"],
                    "expected": b_row["expected"],
                    "baseline": b_row["label"],
                    "candidate": c_row["label"],
                    "baselineMarginPp": b_row["marginPp"],
                    "candidateMarginPp": c_row["marginPp"],
                }
            )

    b_p95 = base["latency"]["long_dom_b4"]["p95Ms"]
    c_p95 = cand["latency"]["long_dom_b4"]["p95Ms"]
    p95_reduction_pct = round(100.0 * (b_p95 - c_p95) / b_p95, 2) if b_p95 else 0.0

    gates = {
        "studyToOffTaskNoIncrease": cand["studyToOffTask"] <= base["studyToOffTask"],
        "uncertainToOffTaskNoIncrease": cand["uncertainToOffTask"] <= base["uncertainToOffTask"],
        "accuracyNoDrop": cand["accuracyPct"] >= base["accuracyPct"],
        "macroF1NoDrop": cand["macroF1Pct"] >= base["macroF1Pct"],
        "longDomBatch4P95Speedup20Pct": p95_reduction_pct >= 20.0,
    }
    return {
        "cosineMean": round(float(np.mean(cos)), 6),
        "cosineP05": round(float(np.percentile(cos, 5)), 6),
        "cosineMin": round(float(np.min(cos)), 6),
        "maxProbDiffMean": round(float(np.mean(max_prob_diffs)), 6) if max_prob_diffs else 0.0,
        "maxProbDiffMax": round(float(np.max(max_prob_diffs)), 6) if max_prob_diffs else 0.0,
        "flipCount": len(flips),
        "flips": flips,
        "longDomB4P95ReductionPct": p95_reduction_pct,
        "gates": gates,
        "allGatesPassed": all(gates.values()),
    }


def _run_subprocess_variant(variant: str, zip_path: Path, out_dir: Path, threads: int) -> dict:
    cmd = [
        sys.executable,
        str(Path(__file__).resolve()),
        "--run-variant",
        variant,
        "--zip-path",
        str(zip_path),
        "--out-dir",
        str(out_dir),
        "--threads",
        str(threads),
    ]
    subprocess.run(cmd, check=True)
    return json.loads((out_dir / f"{variant}.json").read_text(encoding="utf-8"))


def run_loop(zip_path: Path, out_dir: Path, *, threads: int = 2) -> dict:
    prepare_onnx_artifacts(out_dir)

    candidates = [
        ("Iteration 0 (Baseline)", "pytorch_fp32"),
        ("Iteration 1 (ONNX FP32)", "onnx_fp32"),
        ("Iteration 2 (ONNX INT8 dynamic)", "onnx_int8"),
        ("Iteration 3 (ONNX INT8 MatMul-only per-channel)", "onnx_int8_matmul"),
    ]

    iterations: list[dict] = []
    baseline = _run_subprocess_variant("pytorch_fp32", zip_path, out_dir, threads)
    baseline_cmp = {
        "cosineMean": 1.0,
        "cosineP05": 1.0,
        "cosineMin": 1.0,
        "maxProbDiffMean": 0.0,
        "maxProbDiffMax": 0.0,
        "flipCount": 0,
        "flips": [],
        "longDomB4P95ReductionPct": 0.0,
        "gates": {},
        "allGatesPassed": False,
    }
    iterations.append({"iteration": "Iteration 0 (Baseline)", "metrics": baseline, "comparison": baseline_cmp})

    best_passing_variant = None
    best_p95 = baseline["latency"]["long_dom_b4"]["p95Ms"]
    consecutive_no_improve = 0

    for label, variant in candidates[1:]:
        cand = _run_subprocess_variant(variant, zip_path, out_dir, threads)
        cmp = _compare_to_baseline(baseline, cand, out_dir)
        regressed_quality = not (
            cmp["gates"]["studyToOffTaskNoIncrease"]
            and cmp["gates"]["uncertainToOffTaskNoIncrease"]
            and cmp["gates"]["accuracyNoDrop"]
            and cmp["gates"]["macroF1NoDrop"]
        )
        improved = cmp["allGatesPassed"] and cand["latency"]["long_dom_b4"]["p95Ms"] < best_p95
        if improved:
            best_passing_variant = variant
            best_p95 = cand["latency"]["long_dom_b4"]["p95Ms"]
            consecutive_no_improve = 0
            decision = "PASS_AND_BEST"
        elif cmp["allGatesPassed"]:
            consecutive_no_improve += 1
            decision = "PASS_NO_SPEED_IMPROVEMENT"
        elif regressed_quality:
            consecutive_no_improve += 1
            decision = "ROLLBACK_QUALITY_REGRESSION"
        else:
            consecutive_no_improve += 1
            decision = "ROLLBACK_SPEED_GATE_MISSED"

        iterations.append(
            {
                "iteration": label,
                "decision": decision,
                "consecutiveNoImprove": consecutive_no_improve,
                "metrics": {k: v for k, v in cand.items() if k != "predictions"},
                "comparison": cmp,
            }
        )
        if consecutive_no_improve >= 2:
            break

    # Strip verbose predictions from baseline before writing loop summary.
    iterations[0]["metrics"] = {k: v for k, v in baseline.items() if k != "predictions"}
    iterations[0]["decision"] = "BASELINE"
    iterations[0]["consecutiveNoImprove"] = 0

    summary = {
        "threads": threads,
        "zipPath": str(zip_path),
        "adoptedVariant": best_passing_variant or "pytorch_fp32 (keep_baseline)",
        "adopted": best_passing_variant is not None,
        "earlyStopped": consecutive_no_improve >= 2,
        "iterations": iterations,
    }
    (out_dir / "loop_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return summary


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--zip-path", type=Path, default=DEFAULT_ZIP)
    parser.add_argument("--out-dir", type=Path, default=BENCH_DIR)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--prepare-onnx", action="store_true")
    parser.add_argument("--run-variant", choices=("pytorch_fp32", "onnx_fp32", "onnx_int8", "onnx_int8_matmul"))
    parser.add_argument("--loop", action="store_true")
    args = parser.parse_args()

    if args.prepare_onnx:
        artifacts = prepare_onnx_artifacts(args.out_dir)
        print(json.dumps(artifacts, indent=2))
    elif args.run_variant:
        res = run_variant(args.run_variant, args.zip_path, args.out_dir, threads=args.threads)
        compact = {k: v for k, v in res.items() if k != "predictions"}
        print(json.dumps(compact, ensure_ascii=False, indent=2))
    elif args.loop:
        summary = run_loop(args.zip_path, args.out_dir, threads=args.threads)
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
