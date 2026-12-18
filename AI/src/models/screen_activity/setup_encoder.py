"""Install the pinned E5 encoder for the screen activity model."""

import json
import shutil
from hashlib import file_digest
from pathlib import Path

from huggingface_hub import snapshot_download

REPO = "intfloat/multilingual-e5-base"
REVISION = "d128750597153bb5987e10b1c3493a34e5a4502a"
ROOT = Path(__file__).resolve().parent
ENCODER = ROOT / "model" / "encoder"
TOKENIZER_FILES = {
    "config.json": "9dab198f24c8c0879e481cf7822005d5ecbceedbacb390ffafa594e28d31bac4",
    "sentencepiece.bpe.model": "cfc8146abe2a0488e9e2a0c56de7952f7c11ab059eca145a0a727afce0db2865",
    "special_tokens_map.json": "06e405a36dfe4b9604f484f6a1e619af1a7f7d09e34a8555eb0b77b66318067f",
    "tokenizer.json": "62c24cdc13d4c9952d63718d6c9fa4c287974249e16b7ade6d5a85e7bbb75626",
    "tokenizer_config.json": "efb5c0d09722e5fe59a462cd2a9976ee216d55b037597d997cd3fe833216da15",
}
WEIGHTS_SHA256 = "a18a44fad1d0b46ded15928144138cff1135d5cc8233bdd90be5f18822de09a7"


def verify_weights(path, expected):
    with path.open("rb") as handle:
        if file_digest(handle, "sha256").hexdigest() != expected:
            raise ValueError(f"E5 checkpoint checksum mismatch: {path}")


def main():
    manifest = json.loads((ENCODER.parent / "manifest.json").read_text(encoding="utf-8"))
    expected = {**TOKENIZER_FILES, "model.safetensors": manifest["encoderSHA256"]}
    if expected["model.safetensors"] != WEIGHTS_SHA256:
        raise ValueError("manifest.json encoderSHA256 does not match pinned WEIGHTS_SHA256")
    try:
        for name, sha in expected.items():
            verify_weights(ENCODER / name, sha)
    except (FileNotFoundError, ValueError):
        pass
    else:
        return
    snapshot = Path(snapshot_download(repo_id=REPO, revision=REVISION, allow_patterns=list(expected)))
    for name, sha in expected.items():
        verify_weights(snapshot / name, sha)
    if ENCODER.is_symlink():
        ENCODER.unlink()
    elif ENCODER.exists():
        shutil.rmtree(ENCODER)
    ENCODER.mkdir(parents=True, exist_ok=True)
    for name in expected:
        shutil.copyfile(snapshot / name, ENCODER / name)
    for name, sha in expected.items():
        verify_weights(ENCODER / name, sha)


if __name__ == "__main__":
    main()
