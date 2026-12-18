"""Synthetic-only learning summary behavior for the #29 local demo.

This module is not a provider, storage, or product API implementation.
"""

from __future__ import annotations

from dataclasses import dataclass
import re


MAX_EVIDENCE_CHARS = 120
MAX_EVIDENCE_COUNT = 20
MAX_SUMMARY_CHARS = 1200
_HANGUL_CHAR_RE = re.compile(r"[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7ff\uffa0-\uffdc]")


def summary_language(goal: str = "") -> str:
    """Use Korean when goal has Hangul or is empty; otherwise English if Latin appears."""
    target = goal.strip()
    if not target or _HANGUL_CHAR_RE.search(target):
        return "Korean"
    if re.search(r"[A-Za-z]", target):
        return "English"
    return "Korean"


def _ends_with_hangul_syllable(text: str) -> tuple[bool, bool]:
    cleaned = re.sub(r"[\s)\]}>'\".,!?]+$", "", text.strip())
    if cleaned and 0xAC00 <= ord(cleaned[-1]) <= 0xD7A3:
        return True, (ord(cleaned[-1]) - 0xAC00) % 28 != 0
    return False, False


def build_fallback_overview(
    concept_names: list[str] | tuple[str, ...],
    *,
    goal: str = "",
    language: str | None = None,
) -> str:
    """Build a concise natural-language session overview solely from grounded concept names."""
    lang = language or summary_language(goal)
    names = [item.strip() for item in concept_names if item and item.strip()]
    if not names:
        return "Reviewed key session concepts." if lang == "English" else "세션에서 핵심 개념을 살펴봤어요."
    if lang == "English":
        names = [item for item in names if not _HANGUL_CHAR_RE.search(item)]
        if not names:
            return "Reviewed key session concepts."
        if len(names) == 1:
            return f"Reviewed {names[0]} in this session."
        if len(names) == 2:
            return f"Reviewed {names[0]} and {names[1]} in this session."
        return f"Reviewed {', '.join(names[:2])}, and {names[2]} in this session." if len(names) == 3 else (
            f"Reviewed {names[0]}, {names[1]}, and {len(names) - 2} more topics in this session."
        )
    if len(names) == 1:
        is_ko, batchim = _ends_with_hangul_syllable(names[0])
        return f"{names[0]}{'을' if batchim else '를'} 살펴봤어요." if is_ko else f"{names[0]} 개념을 살펴봤어요."
    if len(names) == 2:
        a_ko, a_batchim = _ends_with_hangul_syllable(names[0])
        b_ko, b_batchim = _ends_with_hangul_syllable(names[1])
        pair = f"{names[0]}{'과' if a_batchim else '와'} {names[1]}" if a_ko else f"{names[0]}, {names[1]}"
        return f"{pair}{'을' if b_batchim else '를'} 살펴봤어요." if b_ko else f"{pair} 개념을 살펴봤어요."
    if len(names) == 3:
        c_ko, c_batchim = _ends_with_hangul_syllable(names[2])
        joined = f"{names[0]}, {names[1]}, {names[2]}"
        return f"{joined}{'을' if c_batchim else '를'} 살펴봤어요." if c_ko else f"{joined} 개념을 살펴봤어요."
    return f"{names[0]}, {names[1]} 등 핵심 개념 {len(names)}가지를 살펴봤어요."


def next_start_prompt(
    concept: str,
    *,
    goal: str = "",
    language: str | None = None,
) -> str:
    """Only revisit a grounded session concept; never suggest an unseen topic."""
    lang = language or summary_language(goal)
    target = concept.strip()
    if lang == "English":
        if _HANGUL_CHAR_RE.search(target):
            return "Next, continue from the concepts reviewed in this session."
        lowered = goal.casefold()
        if re.search(r"\b(?:problems?|solve|exercises?|quiz(?:zes)?)\b", lowered):
            return f"Next, continue with practice problems on {target}."
        if re.search(r"\b(?:implement(?:ing)?|build(?:ing)?|writ(?:e|ing)|cod(?:e|ing)|fix(?:ing)?)\b", lowered):
            return f"Next, continue implementing and testing {target}."
        return f"Next, continue from what you reviewed on {target}."
    if any(word in goal for word in ("문제", "풀기", "풀이", "예제", "기출")):
        return f"다음에는 {target} 관련 문제부터 이어가세요."
    if any(word in goal for word in ("구현", "작성", "코드", "개발", "실습")):
        return f"다음에는 {target} 구현이나 실습부터 이어가세요."
    return f"다음에는 {target}에서 살펴본 내용부터 이어가세요."

_SENSITIVE = (
    re.compile(r"https?://|www\.", re.IGNORECASE),
    re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.IGNORECASE),
    re.compile(r"\b(?:sk-|ghp_|gho_|github_pat_|AKIA)[A-Za-z0-9_-]{8,}\b"),
    re.compile(r"\b(?:\+?82[-. ]?)?0?1[016789][-. ]?\d{3,4}[-. ]?\d{4}\b"),
    re.compile(
        r"(?:\b(?:otp|one[- ]?time|verification|authentication|auth)\b|인증|확인)"
        r"\s*(?:code|number|번호|코드)?\s*[:：#-]?\s*\d{4,8}\b",
        re.IGNORECASE,
    ),
)


@dataclass(frozen=True)
class DemoEvidence:
    concept: str
    observation: str = ""
    label: str = "RELATED"
    page_type: str = "DOCUMENTATION"

    @property
    def text(self) -> str:
        concept = self.concept.strip()
        observation = self.observation.strip()
        return f"{concept}: {observation}" if observation else concept


@dataclass(frozen=True)
class SyntheticDOMPage:
    """Editable fake page shaped like the proposed DOM extraction contract."""

    page_type: str
    title: str
    text: str
    extraction_method: str = "DOM"
    extraction_status: str = "SUCCESS"
    extractor_version: str = "synthetic-fixture-v1"
    relation: str = "RELATED"
    ocr: dict[str, object] | None = None


@dataclass(frozen=True)
class DemoOutcome:
    status: str
    summary: dict[str, object] | None = None
    accepted_count: int = 0
    failure_codes: tuple[str, ...] = ()
    repair_attempted: bool = False
    repair_explanation: str | None = None


def _has_sensitive_value(text: str) -> bool:
    return any(pattern.search(text) for pattern in _SENSITIVE)


def _bounded_chunks(text: str, limit: int) -> list[str]:
    """Split long text without silently discarding a long sentence or token."""
    chunks: list[str] = []
    current = ""
    for word in text.split():
        if len(word) > limit:
            if current:
                chunks.append(current)
                current = ""
            parts = [word[index:index + limit] for index in range(0, len(word), limit)]
            if len(parts) > 1 and len(parts[-1]) < 12:
                move = 12 - len(parts[-1])
                parts[-2], parts[-1] = parts[-2][:-move], parts[-2][-move:] + parts[-1]
            chunks.extend(parts)
            continue
        candidate = f"{current} {word}".strip()
        if current and len(candidate) > limit:
            chunks.append(current)
            current = word
        else:
            current = candidate
    if current:
        if len(current) < 12 and chunks and len(chunks[-1]) + len(current) <= limit:
            chunks[-1] += f" {current}"
        elif len(current) < 12 and chunks and len(chunks[-1]) > 12:
            move = min(12 - len(current), len(chunks[-1]) - 12)
            chunks[-1], current = chunks[-1][:-move], chunks[-1][-move:] + current
            chunks.append(current)
        else:
            chunks.append(current)
    return chunks


def eligible_evidence(evidences: list[DemoEvidence], record_consent: bool) -> list[DemoEvidence]:
    """Keep at most 20 distinct, short, non-sensitive final RELATED observations."""
    if not record_consent:
        return []
    accepted: list[DemoEvidence] = []
    seen: set[str] = set()
    for evidence in evidences:
        if evidence.label != "RELATED":
            continue
        concept = evidence.concept.strip()
        observation = evidence.observation.strip()
        if not concept:
            continue
        if len(observation) > MAX_EVIDENCE_CHARS or _has_sensitive_value(evidence.text):
            continue
        basis = observation if observation else concept
        normalized = " ".join(basis.split()).casefold()
        if normalized not in seen:
            accepted.append(evidence)
            seen.add(normalized)
        if len(accepted) == MAX_EVIDENCE_COUNT:
            break
    return accepted


def evidence_from_dom_pages(
    pages: list[SyntheticDOMPage], *, record_consent: bool = True
) -> list[DemoEvidence]:
    """Turn allowed DOM text paragraphs into distinct note evidence.

    This is a local demo preprocessor, not the production quality scorer. It
    accepts only successful DOM extraction marked RELATED and treats separate
    paragraphs on one page as separate observations.
    """
    if not record_consent:
        return []
    candidates: list[DemoEvidence] = []
    for page in pages:
        if page.relation != "RELATED" or page.extraction_status != "SUCCESS":
            continue
        if page.extraction_method != "DOM" or page.ocr is not None:
            continue
        if (
            not page.page_type.strip()
            or not page.title.strip()
            or _has_sensitive_value(page.page_type)
            or _has_sensitive_value(page.title)
        ):
            continue
        if _has_sensitive_value(page.text):
            continue
        for raw_paragraph in re.split(r"\n+", page.text):
            paragraph = " ".join(raw_paragraph.split())
            if len(paragraph) < 12:
                continue
            # Keep short paragraphs intact; split only oversized paragraphs.
            chunks = [paragraph]
            if len(paragraph) > MAX_EVIDENCE_CHARS:
                chunks = []
                current = ""
                for sentence in re.split(r"(?<=[.!?。！？])\s+", paragraph):
                    sentence = sentence.strip()
                    if not sentence:
                        continue
                    for part in _bounded_chunks(sentence, MAX_EVIDENCE_CHARS):
                        candidate = f"{current} {part}".strip()
                        if current and len(candidate) > MAX_EVIDENCE_CHARS:
                            chunks.append(current)
                            current = part
                        else:
                            current = candidate
                if current:
                    chunks.append(current)
            for chunk in chunks:
                if len(chunk) < 12 or len(chunk) > MAX_EVIDENCE_CHARS:
                    continue
                candidates.append(DemoEvidence(page.title.strip(), chunk, page_type=page.page_type.strip()))
    return eligible_evidence(candidates, record_consent=True)


def make_demo_summary(
    goal: str,
    evidences: list[DemoEvidence],
    *,
    record_consent: bool = True,
    simulate_failure: bool = False,
) -> DemoOutcome:
    """Return a deterministic mock; it never calls a model or writes data."""
    clean_goal = goal.strip()
    if not 2 <= len(clean_goal) <= 100 or _has_sensitive_value(clean_goal):
        return DemoOutcome("FAILED")
    accepted = eligible_evidence(evidences, record_consent)
    if len(accepted) < 2:
        return DemoOutcome("INSUFFICIENT_DATA", accepted_count=len(accepted))
    if simulate_failure:
        return DemoOutcome("FAILED", accepted_count=len(accepted))

    selected = accepted[:5]
    lang = summary_language(clean_goal)
    concepts = [
        {
            "name": item.concept.strip(),
            "briefExplanation": "이 문단에서 확인한 내용을 다시 살펴볼 수 있어요." if lang == "Korean" else "Reviewed this concept from the captured study material.",
            "sessionEvidence": item.observation.strip(),
        }
        for item in selected
    ]
    focus_concept = selected[-1].concept if len(selected) > 1 else selected[0].concept
    summary: dict[str, object] = {
        "overview": build_fallback_overview([item["name"] for item in concepts], goal=clean_goal, language=lang),
        "keyConcepts": concepts,
        "nextStartPrompt": next_start_prompt(focus_concept, goal=clean_goal, language=lang),
    }
    # The mock must obey the planned output size, even with long synthetic inputs.
    rendered = _render_summary(summary)
    if len(rendered) > MAX_SUMMARY_CHARS:
        return DemoOutcome("FAILED", accepted_count=len(accepted))
    return DemoOutcome("READY", summary, len(accepted))


def _render_summary(summary: dict[str, object]) -> str:
    concepts = summary["keyConcepts"]
    assert isinstance(concepts, list)
    lines = ["학습 내용 한눈에 보기", str(summary["overview"]), "", "핵심 개념"]
    for item in concepts:
        assert isinstance(item, dict)
        lines.append(f"- {item['name']}: {item['briefExplanation']}\n  세션에서 확인한 내용: {item['sessionEvidence']}")
    lines.extend(("", "다음 시작 지점", str(summary["nextStartPrompt"])))
    return "\n".join(lines)


def copy_text(outcome: DemoOutcome) -> str:
    if outcome.status != "READY" or outcome.summary is None:
        return ""
    return _render_summary(outcome.summary)
