"""Three-class screen-activity predictor for a single, prevalidated foreground target."""

from collections import OrderedDict
import hashlib
import json
import os
import threading
import unicodedata
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F
from transformers import AutoModel, AutoTokenizer

from .discovery import features as discovery_features
from .evidence import features as evidence_features
from .looped_moe import OodLoopedMoeRefiner, ood_looped_moe_enabled

ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / "model"
LABELS = ("STUDY", "OFF_TASK", "UNCERTAIN")
MARGIN_PP = 1.0
EMBED_CACHE_MAX = 1024
from ...analysis.acquisition_policy import CHROME_NAMES

EMBED_SUBBATCH_SIZE = 16
NATIVE = {"APP_META", "DESKTOP_APP_OCR"}
SOURCES = NATIVE | {"TAB_META", "CHROME_DOM"}
CODE_NAMES = {"code", "visual studio code", "code - insiders", "visual studio code - insiders"}


def parts(payload):
    metadata = payload.get("metadata") or payload
    title = metadata.get("pageTitle") or metadata.get("windowTitle") or ""
    body = (payload.get("contentPayload") or payload).get("text") or ""
    title, body = (unicodedata.normalize("NFC", text).strip() for text in (title, body))
    while title and (body == title or body.startswith((title + " ", title + "\n"))):
        body = body[len(title) :].strip()
    return title, "\n".join(text for text in (title, body) if text)


def app_identity(payload):
    return (payload.get("metadata") or payload).get("appName", "").strip().casefold()


def native_editor(payload):
    return payload.get("contentSource") in NATIVE and app_identity(payload) in CODE_NAMES


def validate_route(payload):
    source = payload.get("contentSource")
    if payload.get("guardStatus") is not None or source not in SOURCES:
        raise ValueError("분석이 허용된 전경 화면만 입력할 수 있습니다.")
    if source in NATIVE and app_identity(payload) in CHROME_NAMES:
        raise ValueError("Chrome 화면에는 탭 메타데이터 또는 DOM을 사용해 주세요.")


def _configure_cpu_threads():
    """Limit PyTorch CPU thread contention under EC2 single-worker inference."""
    raw = os.environ.get("AI_TORCH_NUM_THREADS", "").strip()
    if raw:
        try:
            threads = max(1, int(raw))
        except ValueError:
            threads = max(1, min(os.cpu_count() or 1, 4))
    else:
        threads = max(1, min(os.cpu_count() or 1, 4))
    torch.set_num_threads(threads)
    try:
        torch.set_num_interop_threads(1)
    except RuntimeError:
        # PyTorch allows setting interop threads only once before parallel work starts.
        pass


def _embed_cache_key(role: str, text: str) -> bytes:
    """Hash role + text into a 32-byte digest so raw screen/goal text is never stored in cache."""
    return hashlib.sha256(f"{role}:{text}".encode("utf-8")).digest()


class TwoBranchHead(nn.Module):
    """Lightweight dense-MLP + sparse-linear head over frozen E5 and n-gram features."""

    def __init__(self, dense_dim: int, sparse_dim: int = 6144, h1: int = 256, h2: int = 128):
        super().__init__()
        self.norm = nn.LayerNorm(dense_dim)
        self.fc1 = nn.Linear(dense_dim, h1)
        self.drop1 = nn.Dropout(0.35)
        self.fc2 = nn.Linear(h1, h2)
        self.drop2 = nn.Dropout(0.20)
        self.fc_out = nn.Linear(h2, 3)
        self.sparse_linear = nn.Linear(sparse_dim, 3, bias=False)

    def forward(self, x_dense: torch.Tensor, x_sparse: torch.Tensor) -> torch.Tensor:
        h = F.gelu(self.fc1(self.norm(x_dense)))
        h = self.drop1(h)
        h = F.gelu(self.fc2(h))
        h = self.drop2(h)
        return self.fc_out(h) + self.sparse_linear(x_sparse)


class ScreenEncoder:
    def __init__(self, directory):
        from sklearn.feature_extraction import FeatureHasher
        from sklearn.feature_extraction.text import HashingVectorizer

        self.device = "mps" if torch.backends.mps.is_available() else "cpu"
        if self.device == "cpu":
            _configure_cpu_threads()
        # transformers 4.57.3 warns about a Mistral regex for any local config saved by
        # 4.57.3. This XLM-R tokenizer uses Metaspace, so the flag only silences that false alarm.
        self.tokenizer = AutoTokenizer.from_pretrained(
            directory, local_files_only=True, fix_mistral_regex=False
        )
        self.model = AutoModel.from_pretrained(directory, local_files_only=True).eval().to(self.device)
        self.words = HashingVectorizer(
            n_features=4096, ngram_range=(1, 2), binary=True, alternate_sign=False, dtype=np.float32
        )
        self.chars = HashingVectorizer(
            analyzer="char", ngram_range=(3, 5), n_features=2048, alternate_sign=False, dtype=np.float32
        )
        self.sources = FeatureHasher(
            n_features=256, input_type="string", alternate_sign=False, dtype=np.float32
        )
        self._embed_cache: OrderedDict[bytes, np.ndarray] = OrderedDict()
        self._cache_lock = threading.Lock()

    def all_cached(self, texts, *, role="passage") -> bool:
        unique = [text for text in dict.fromkeys(texts) if text]
        if not unique:
            return True
        keys = [_embed_cache_key(role, text) for text in unique]
        with self._cache_lock:
            return all(key in self._embed_cache for key in keys)

    @torch.inference_mode()
    def embed(self, texts, *, role="passage"):
        unique = list(dict.fromkeys(text for text in texts if text))
        vectors = {"": np.zeros(self.model.config.hidden_size, dtype=np.float32)}
        if not unique:
            return vectors

        missing: list[tuple[str, bytes]] = []
        with self._cache_lock:
            for text in unique:
                key = _embed_cache_key(role, text)
                cached = self._embed_cache.get(key)
                if cached is not None:
                    self._embed_cache.move_to_end(key)
                    vectors[text] = cached
                else:
                    missing.append((text, key))

        if not missing:
            return vectors

        # Sort by character length when splitting into multiple sub-batches so short titles/queries
        # are not padded to 192 tokens alongside long DOM/OCR bodies.
        ordered = sorted(missing, key=lambda pair: len(pair[0])) if len(missing) > EMBED_SUBBATCH_SIZE else missing
        computed: list[tuple[bytes, np.ndarray]] = []
        for start in range(0, len(ordered), EMBED_SUBBATCH_SIZE):
            chunk = ordered[start : start + EMBED_SUBBATCH_SIZE]
            batch_texts = [pair[0] for pair in chunk]
            tokens = self.tokenizer(
                [f"{role}: {text}" for text in batch_texts],
                padding=True,
                truncation=True,
                max_length=192,
                return_tensors="pt",
            ).to(self.device)
            hidden = self.model(**tokens).last_hidden_state.cpu()
            mask = tokens.attention_mask.cpu().unsqueeze(-1)
            embeddings = F.normalize((hidden * mask).sum(1) / mask.sum(1), dim=1).numpy()
            for (text, key), vec in zip(chunk, embeddings, strict=True):
                vectors[text] = vec
                computed.append((key, vec))

        with self._cache_lock:
            for key, vec in computed:
                self._embed_cache[key] = vec
                self._embed_cache.move_to_end(key)
            while len(self._embed_cache) > EMBED_CACHE_MAX:
                self._embed_cache.popitem(last=False)
        return vectors

    def features(self, payloads, scales, *, return_vectors=False, extended_evidence=None):
        screens = [parts(payload) for payload in payloads]
        titles, texts = zip(*screens)
        long_indices = [i for i, text in enumerate(texts) if len(text) > 720]
        endings = [parts({"text": texts[i][-650:]})[1] for i in long_indices]
        use_middles = len(scales) >= 9 and bool(scales[8])
        mid_indices = [i for i, text in enumerate(texts) if len(text) > 1100] if use_middles else []
        mid_slices = [
            parts({"text": texts[i][(len(texts[i]) - 650) // 2 : (len(texts[i]) + 650) // 2]})[1]
            for i in mid_indices
        ]
        # Encode title, full text, middle window (>1,100 chars), and ending (>720 chars) in one pass.
        to_embed = [text for screen in screens for text in screen]
        if endings:
            to_embed.extend(endings)
        if mid_slices:
            to_embed.extend(mid_slices)
        vectors = self.embed(to_embed)
        full = np.stack([vectors[text] for text in texts])
        tails = np.zeros_like(full)
        if long_indices:
            tails[long_indices] = np.stack([vectors[text] for text in endings])
        inc_ext = (len(scales) >= 9) if extended_evidence is None else bool(extended_evidence)
        blocks = [
            full,
            np.stack([vectors[text] for text in titles]),
            self.words.transform(texts).toarray(),
            self.chars.transform(texts).toarray(),
            self.sources.transform([["source=" + p["contentSource"]] for p in payloads]).toarray(),
            evidence_features(screens, include_extended=inc_ext),
            tails,
            discovery_features(screens),
        ]
        if len(scales) >= 9:
            middles = np.zeros_like(full)
            if mid_indices:
                middles[mid_indices] = np.stack([vectors[text] for text in mid_slices])
            blocks.append(middles)
        matrix = np.concatenate(
            [block * scale for block, scale in zip(blocks, scales, strict=True) if scale], axis=1
        )
        if return_vectors:
            return matrix, vectors
        return matrix


def model_result(values):
    rank = np.argsort(values)[::-1]
    gap = float(100 * (values[rank[0]] - values[rank[1]]))
    raw = LABELS[rank[0]]
    return {
        "label": "UNCERTAIN" if gap <= MARGIN_PP else raw,
        "rawLabel": raw,
        "marginPp": gap,
        "scores": dict(zip(LABELS, map(float, values), strict=True)),
        "decisionSource": "model",
    }


def _resolve_temperature(temperature):
    if temperature is None:
        raw = os.environ.get("AI_ACTIVITY_TEMPERATURE", "").strip()
        temperature = float(raw) if raw else 1.0
    if not (temperature > 0.0):
        raise ValueError("temperature는 0보다 커야 합니다.")
    return float(temperature)


class ActivityClassifier:
    def __init__(self, directory=MODEL_DIR, *, temperature=None):
        self.manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
        for key, filename in (
            ("headSHA256", "activity-head.pt"),
            ("encoderSHA256", "encoder/model.safetensors"),
        ):
            with (directory / filename).open("rb") as handle:
                if hashlib.file_digest(handle, "sha256").hexdigest() != self.manifest[key]:
                    raise ValueError(f"체크포인트 SHA-256이 일치하지 않습니다 ({filename}).")
        self.encoder = ScreenEncoder(directory / "encoder")
        self.head = torch.load(directory / "activity-head.pt", weights_only=True, map_location="cpu")
        self.temperature = _resolve_temperature(temperature)
        self._mlp_head: TwoBranchHead | None = None
        if self.head.get("headType") == "two_branch_mlp":
            d0, d1, d2, d3 = self.head["denseIdx"]
            s0, s1 = self.head["sparseIdx"]
            self._dense_idx = np.r_[d0:d1, d2:d3]
            self._sparse_idx = np.r_[s0:s1]
            mlp = TwoBranchHead(
                dense_dim=len(self._dense_idx),
                sparse_dim=len(self._sparse_idx),
                h1=int(self.head.get("h1", 256)),
                h2=int(self.head.get("h2", 128)),
            )
            mlp.load_state_dict(self.head["stateDict"])
            mlp.eval()
            self._mlp_head = mlp
        self._ood_refiner: OodLoopedMoeRefiner | None = None
        if self.head.get("oodLoopedMoe") and ood_looped_moe_enabled():
            self._ood_refiner = OodLoopedMoeRefiner(self.head["oodLoopedMoe"])

    @torch.inference_mode()
    def _forward_head(
        self, matrix: np.ndarray, *, content_sources: list[str] | None = None
    ) -> torch.Tensor:
        if self._mlp_head is not None:
            xd = torch.from_numpy(matrix[:, self._dense_idx])
            xs = torch.from_numpy(matrix[:, self._sparse_idx])
            logits = self._mlp_head(xd, xs)
        else:
            logits = torch.from_numpy(matrix) @ self.head["weights"].T + self.head["bias"]
        if self._ood_refiner is not None and content_sources is not None:
            logits = self._ood_refiner.refine(logits, matrix, self.head["scales"], content_sources)
        return logits

    def predict_with_embeddings(self, payloads):
        # Validate every observation, including policy shortcuts, before running inference.
        for payload in payloads:
            validate_route(payload)
        rows = []
        positions = []
        for i, payload in enumerate(payloads):
            if native_editor(payload):
                rows.append(
                    {
                        "label": "STUDY",
                        "rawLabel": None,
                        "marginPp": None,
                        "scores": None,
                        "decisionSource": "native_editor_policy",
                    }
                )
            elif not parts(payload)[1]:
                rows.append(
                    {
                        "label": "UNCERTAIN",
                        "rawLabel": None,
                        "marginPp": None,
                        "scores": None,
                        "decisionSource": "empty",
                    }
                )
            else:
                positions.append(i)
                rows.append(None)
        vectors = {}
        if positions:
            active_payloads = [payloads[i] for i in positions]
            matrix, vectors = self.encoder.features(
                active_payloads,
                self.head["scales"],
                return_vectors=True,
                extended_evidence=self.head.get("extendedEvidence"),
            )
            logits = self._forward_head(
                matrix, content_sources=[p["contentSource"] for p in active_payloads]
            )
            if self.temperature != 1.0:
                logits = logits / self.temperature
            for i, values in zip(positions, logits.softmax(dim=1).numpy(), strict=True):
                rows[i] = model_result(values)
        return rows, vectors

    def predict(self, payloads):
        rows, _ = self.predict_with_embeddings(payloads)
        return rows
