"""Attribute an already-classified study screen to confirmed session goals via E5 || JEV."""
from __future__ import annotations

import asyncio
from collections import OrderedDict
from dataclasses import dataclass
import logging
import math
import re
import threading
import time
from typing import Any, Literal, Sequence
import unicodedata
from weakref import WeakKeyDictionary

from starlette.concurrency import run_in_threadpool

from .activity import parts
from .beta_decision import beta_decision
from .jev_goal_matcher import GoalMatchJudge, JevGoalMatchResult, TypeSafeJevGoalMatcher
from ..errors import InvalidModelResponseError, ModelConfigurationError
from ...utils.logger import log_event

logger = logging.getLogger(__name__)
from ...analysis.acquisition_policy import METADATA_SOURCES
from ...preprocessing.models import ContentSource, ExtractionStatus, PassageKind, PreprocessingConfig
from ...preprocessing.text_cleaner import clean_text, split_text
from ...utils.bilingual_terms import (
    PARTICLE_MATCH_SUFFIX as _PARTICLE_MATCH_SUFFIX,
    strip_trailing_particle as _strip_trailing_particle,
    token_matches_body as _token_matches_body,
)

MIN_BODY_CHARS = 80  # below this a body cannot support a task (file name, menu, one line)
CHUNK_CHARS = 550
CHUNK_OVERLAP = 100
RIVAL_MARGIN = 0.01
QUERY_EMBED_CACHE_MAX = 512
MIN_STAGE_BUDGET_SECONDS = 0.05
PREPROCESSING = PreprocessingConfig()
MatchStatus = Literal["MATCHED", "FAR", "NOT_ENOUGH"]

_QUERY_EMBED_CACHES: WeakKeyDictionary[Any, OrderedDict[str, Any]] = WeakKeyDictionary()
_QUERY_EMBED_CACHE_LOCK = threading.Lock()


async def _run_locked_budgeted(
    lock: asyncio.Lock | None,
    deadline: float | None,
    fn,
    *args,
    allow_fast_fail: bool = False,
):
    """Run synchronous E5/PyTorch work under `lock`, returning at `deadline` while
    keeping `lock` held until the threadpool worker actually finishes."""
    if lock is None:
        if deadline is None:
            return await run_in_threadpool(fn, *args)
        remaining = deadline - time.monotonic()
        if remaining <= MIN_STAGE_BUDGET_SECONDS:
            raise asyncio.TimeoutError("STAGE_BUDGET_EXHAUSTED")
        return await asyncio.wait_for(run_in_threadpool(fn, *args), timeout=remaining)

    if deadline is None:
        async with lock:
            return await run_in_threadpool(fn, *args)

    remaining = deadline - time.monotonic()
    if remaining <= MIN_STAGE_BUDGET_SECONDS:
        raise asyncio.TimeoutError("LOCK_BUDGET_EXHAUSTED")
    if allow_fast_fail and hasattr(lock, "estimated_wait_seconds"):
        if lock.estimated_wait_seconds(deadline) > remaining:
            raise asyncio.TimeoutError("LOCK_QUEUE_SATURATED")
    acquired = False
    try:
        async with asyncio.timeout(remaining):
            acquired = await lock.acquire()
    except BaseException:
        if acquired:
            lock.release()
        raise

    async def _execute_and_release():
        try:
            return await run_in_threadpool(fn, *args)
        finally:
            lock.release()

    worker_task = asyncio.create_task(_execute_and_release())
    remaining = deadline - time.monotonic()
    if remaining <= MIN_STAGE_BUDGET_SECONDS:
        worker_task.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)
        raise asyncio.TimeoutError("STAGE_BUDGET_EXHAUSTED")
    try:
        return await asyncio.wait_for(asyncio.shield(worker_task), timeout=remaining)
    except BaseException:
        worker_task.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)
        raise


def _embed_queries_cached(encoder: Any, terms: tuple[str, ...]) -> dict[str, Any]:
    """Reuse E5 query embeddings per encoder instance with a bounded LRU cache."""
    if not terms:
        return {}
    result: dict[str, Any] = {}
    with _QUERY_EMBED_CACHE_LOCK:
        try:
            cache = _QUERY_EMBED_CACHES.get(encoder)
            if cache is None:
                cache = OrderedDict()
                _QUERY_EMBED_CACHES[encoder] = cache
        except TypeError:
            cache = None

        if cache is not None:
            missing_list: list[str] = []
            for term in terms:
                if term in cache:
                    cache.move_to_end(term)
                    result[term] = cache[term]
                else:
                    missing_list.append(term)
            missing = tuple(missing_list)
        else:
            missing = terms

    if cache is None:
        return encoder.embed(terms, role="query")

    if missing:
        computed = encoder.embed(missing, role="query")
        with _QUERY_EMBED_CACHE_LOCK:
            for term in missing:
                vec = computed[term]
                result[term] = vec
                cache[term] = vec
                cache.move_to_end(term)
            while len(cache) > QUERY_EMBED_CACHE_MAX:
                cache.popitem(last=False)

    return result


@dataclass(frozen=True, slots=True)
class MatchConfig:
    """Weighted combination + JEV veto thresholds (tunable without model changes)."""

    w_jev: float = 0.65
    jev_veto_threshold: float = 0.35
    jev_match_min: float = 0.55
    e5_min_floor: float = 0.65
    combined_match_floor: float = 0.72
    jev_far_min: float = 0.65
    # #558: FAR (study of a different subject) also needs JEV to call the screen study material.
    # A game guide that Stage 1 passed as STUDY scored 0.04 and leaked as RELATED/FAR; real
    # different-subject study scored 0.9+. A missing answer (NaN) keeps the previous behaviour.
    far_study_material_min: float = 0.50
    rival_margin: float = RIVAL_MARGIN
    # #497: JEV "is study material" at or below this, with no goal above the veto, is the
    # evidence that a screen is unrelated to the goal. Real entertainment pages scored
    # 0.01-0.08 and real study pages 0.36-1.0; a short video only needs a weaker signal.
    not_study_max: float = 0.20
    short_video_not_study_max: float = 0.50


DEFAULT_MATCH_CONFIG = MatchConfig()


def _far_study_material_ok(jev_result: JevGoalMatchResult, config: MatchConfig) -> bool:
    """False only when JEV answered that the screen is not study material enough for FAR."""
    study = jev_result.study_material
    return not math.isfinite(study) or study >= config.far_study_material_min


def goal_terms(goal) -> tuple[str, ...]:
    profile = goal.profile
    terms = (goal.text,)
    if profile is not None:
        terms += (profile.main_topic, *profile.core_topics, *profile.supporting_topics, *profile.expected_activities)
    return tuple(dict.fromkeys(term for item in terms if (term := item.strip())))


def _match_terms(goal) -> tuple[str, ...]:
    profile = goal.profile
    terms = (goal.text,) if profile is None else (goal.text, profile.main_topic, *profile.core_topics)
    return tuple(dict.fromkeys(term for item in terms if (term := item.strip())))


def _clean_body_payload(payload: dict[str, Any], content) -> dict[str, Any]:
    body = clean_text(content.text, PassageKind.BODY, PREPROCESSING.ui_fragments, strip_html=False).text
    return {**payload, "contentPayload": {"text": body}}


_CONCEPT_STOPWORDS = frozenset({
    "공부", "공부하기", "학습", "학습하기", "실습", "실습하기", "이해", "이해하기",
    "연습", "연습하기", "구현", "구현하기", "정리", "정리하기", "사용", "사용법", "사용하기",
    "활용", "활용하기", "방법", "기초", "기본", "원리", "개념", "작성", "작성하기",
    "비교", "비교하기", "분석", "분석하기", "테스트", "예제", "만들기", "익히기",
    "살펴보기", "풀기", "하기", "알아보기", "파악", "설정", "설정하기", "관리", "모듈",
    "코드", "문서", "자료",
    "study", "learn", "learning", "using", "use", "guide", "tutorial", "basics",
})
_CONJUNCTION_WORDS = frozenset({"및", "그리고", "and", "or", "&", "/"})
_NON_CONJUNCTION_GWA_WA = frozenset({"인사고과", "백과"})
_HAS_ASCII_TECH_RE = re.compile(r"[A-Za-z]")


def _matches_bilingual_concept(label: str, normalized_body: str) -> bool:
    """Require ALL core tokens in `label` to be observed via direct or bilingual alias match."""
    tokens = [
        _strip_trailing_particle(part)
        for part in unicodedata.normalize("NFC", label).split()
        if part.strip()
    ]
    core_tokens = [tok for tok in tokens if tok.casefold() not in _CONCEPT_STOPWORDS]
    if not core_tokens:
        return False
    # Require either an explicit ASCII tech token or >= 2 matched concept tokens to avoid broad false positives.
    if not (_HAS_ASCII_TECH_RE.search(" ".join(core_tokens)) or len(core_tokens) >= 2):
        return False
    return all(_token_matches_body(tok, normalized_body) for tok in core_tokens)


def _split_compound_goal_clauses(goal_text: str) -> list[str]:
    """Split explicit conjunction goals (e.g. 'A과 B 정리') into per-subtopic concept clauses."""
    raw_segments: list[list[tuple[str, bool]]] = [[]]
    for raw_token in unicodedata.normalize("NFC", goal_text).split():
        token = raw_token.strip()
        if not token:
            continue
        if token.casefold() in _CONJUNCTION_WORDS:
            if raw_segments[-1]:
                raw_segments.append([])
            continue
        if "/" in token and "://" not in token and not any(ch.isdigit() for ch in token):
            parts_slash = [part.strip(",") for part in token.split("/") if part.strip(",")]
            if len(parts_slash) >= 2:
                for idx, part in enumerate(parts_slash):
                    raw_segments[-1].append((part, False))
                    if idx + 1 < len(parts_slash):
                        raw_segments.append([])
                continue
        if token.endswith(",") and not token[:-1].isdigit():
            stem = token[:-1].strip()
            if stem:
                raw_segments[-1].append((stem, False))
                raw_segments.append([])
            continue
        if (
            len(token) >= 3
            and token[-1] in ("과", "와")
            and token not in _NON_CONJUNCTION_GWA_WA
            and re.search(r"[가-힣A-Za-z0-9]$", token[:-1])
        ):
            raw_segments[-1].append((token[:-1], True))
            raw_segments.append([])
            continue
        raw_segments[-1].append((token, False))

    cleaned_segments: list[list[str]] = []
    for seg in raw_segments:
        cleaned = [
            tok
            for raw, already_stripped in seg
            if (tok := (raw.strip() if already_stripped else _strip_trailing_particle(raw)))
            and tok.casefold() not in _CONCEPT_STOPWORDS
        ]
        if cleaned:
            cleaned_segments.append(cleaned)

    if len(cleaned_segments) < 2:
        return []

    clauses: list[str] = []
    for idx, tokens in enumerate(cleaned_segments):
        joined = " ".join(tokens)
        if 2 <= len(joined) <= 40 and (
            _HAS_ASCII_TECH_RE.search(joined)
            or len(tokens) >= 2
            or len(tokens[0]) >= 3
        ):
            clauses.append(joined)
        # Drop shared leading domain prefix from the first segment (e.g. "운영체제 데드락 조건").
        if idx == 0 and len(tokens) >= 3:
            trimmed = " ".join(tokens[1:])
            if 2 <= len(trimmed) <= 40:
                clauses.append(trimmed)
    return clauses


def _normalize_candidate_tier(items: Sequence[str], seen: set[str]) -> tuple[str, ...]:
    unique: list[str] = []
    for item in items:
        normalized = unicodedata.normalize("NFC", item).strip()
        key = normalized.casefold()
        if len(normalized) < 2 or len(normalized) > 40 or key in _CONCEPT_STOPWORDS or key in seen:
            continue
        seen.add(key)
        unique.append(normalized)
    return tuple(sorted(unique, key=lambda label: (-len(label), label)))


def _concept_candidate_tiers(goal) -> tuple[tuple[str, ...], ...]:
    """Order candidates from most specific subtopics to broad umbrella goal labels."""
    seen: set[str] = set()
    profile = getattr(goal, "profile", None)
    core_topics = (getattr(profile, "core_topics", ()) or ()) if profile is not None else ()
    core_tier = _normalize_candidate_tier(core_topics, seen)

    clause_tier = _normalize_candidate_tier(_split_compound_goal_clauses(goal.text), seen)

    umbrella_items: list[str] = []
    if profile is not None and getattr(profile, "main_topic", ""):
        umbrella_items.append(profile.main_topic)
    clean_tokens = [
        tok
        for raw in unicodedata.normalize("NFC", goal.text).split()
        if (tok := _strip_trailing_particle(raw)) and tok.casefold() not in _CONCEPT_STOPWORDS
    ]
    if clean_tokens:
        umbrella_items.append(" ".join(clean_tokens))
    umbrella_tier = _normalize_candidate_tier(umbrella_items, seen)

    return tuple(tier for tier in (core_tier, clause_tier, umbrella_tier) if tier)


def _concept_candidates(goal) -> tuple[str, ...]:
    """Extract ordered concept candidates from goal profile and goal text."""
    return tuple(label for tier in _concept_candidate_tiers(goal) for label in tier)


# Technical names inside a goal profile: multi-word ASCII phrases ("Spring Security"),
# acronyms ("JWT") and code identifiers ("useState"). A single plain word such as "React"
# is too broad to count as an observed concept on its own.
_ASCII_PHRASE = re.compile(r"[A-Za-z][A-Za-z0-9.+#-]*(?:\s+[A-Za-z][A-Za-z0-9.+#-]*)*")
_ACRONYM = re.compile(r"^[A-Z][A-Z0-9]{1,9}$")
_CODE_IDENTIFIER = re.compile(r"(?<![A-Za-z0-9_$])(?:[a-z]+(?:[A-Z][a-z0-9]+)+|[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+)(?![A-Za-z0-9_])")


def _is_specific_term(term: str) -> bool:
    words = term.split()
    if len(words) > 1:
        return True
    return bool(_ACRONYM.match(term) or _CODE_IDENTIFIER.fullmatch(term))


def _goal_tech_terms(goal) -> tuple[str, ...]:
    """Specific technical names in the goal text and profile, longest first."""
    terms: list[str] = []
    for item in _match_terms(goal):
        for phrase in _ASCII_PHRASE.findall(unicodedata.normalize("NFC", item)):
            words = [word for word in phrase.split() if word.casefold() not in _CONCEPT_STOPWORDS]
            # The phrase, its leading parts and single specific words, so "Spring Security JWT"
            # yields "Spring Security JWT", "Spring Security" and "JWT" (not "Security JWT").
            candidates = [" ".join(words[:end]) for end in range(len(words), 1, -1)] + words
            for term in candidates:
                if 2 <= len(term) <= 40 and _is_specific_term(term):
                    terms.append(term)
    return tuple(sorted(dict.fromkeys(terms), key=lambda term: (-len(term), term)))


def review_concept(classifier, content, payload, goal) -> str | None:
    """Return a goal/profile concept observed in a complete DOM or OCR body."""
    if (content.content_source not in {ContentSource.CHROME_DOM, ContentSource.DESKTOP_APP_OCR}
            or content.extraction_status is not ExtractionStatus.SUCCESS):
        return None
    title, text = parts(_clean_body_payload(payload, content))
    body = text.removeprefix(title).strip()
    if len(body) < MIN_BODY_CHARS:
        return None

    normalized_body = unicodedata.normalize("NFC", body).casefold()
    for tier in _concept_candidate_tiers(goal):
        for label in tier:
            term = label.casefold()
            if term in normalized_body:
                pattern = rf"(?<!\w){re.escape(term)}{_PARTICLE_MATCH_SUFFIX}(?!\w)"
                if re.search(pattern, normalized_body):
                    return label
        for label in tier:
            if _matches_bilingual_concept(label, normalized_body):
                return label

    # Fall back only to specific technical names defined in the goal/profile itself,
    # never extracting raw code identifiers from the screen body.
    for term in _goal_tech_terms(goal):
        if re.search(rf"(?<![A-Za-z0-9]){re.escape(term)}(?![A-Za-z0-9])", body, re.IGNORECASE):
            return term
    return None


@dataclass(frozen=True, slots=True)
class PreparedMatchInput:
    metadata_only: bool
    title: str
    body: str
    text: str
    payload: dict[str, Any]
    terms_by_goal: dict[str, tuple[str, ...]]


def prepare_match_input(
    content, payload: dict[str, Any], goals: Sequence[Any], *, min_body_chars: int = MIN_BODY_CHARS,
) -> PreparedMatchInput | None:
    """Validate preconditions and normalize title/body before invoking E5 or JEV."""
    if content.content_source is ContentSource.APP_META:
        return None
    metadata_only = content.content_source in METADATA_SOURCES
    body = ""
    if not metadata_only:
        if content.content_source is ContentSource.DESKTOP_APP_OCR and content.ocr is not None:
            if content.ocr.capture_status != "SUCCESS" or content.ocr.confidence < PREPROCESSING.min_quality_score:
                return None
        payload = _clean_body_payload(payload, content)
    title, text = parts(payload)
    if not metadata_only:
        body = text.removeprefix(title).strip()
        if len(body) < min_body_chars:
            return None
    if not text:
        return None

    terms_by_goal = {goal.goal_id: _match_terms(goal) for goal in goals}
    if not terms_by_goal or any(not terms for terms in terms_by_goal.values()):
        return None
    return PreparedMatchInput(
        metadata_only=metadata_only,
        title=title,
        body=body,
        text=text,
        payload=payload,
        terms_by_goal=terms_by_goal,
    )


def _all_queries_cached(encoder: Any, terms: tuple[str, ...]) -> bool:
    if not terms:
        return True
    with _QUERY_EMBED_CACHE_LOCK:
        try:
            cache = _QUERY_EMBED_CACHES.get(encoder)
        except TypeError:
            return False
        return cache is not None and all(term in cache for term in terms)


def _prepare_view_texts(prepared: PreparedMatchInput) -> list[str]:
    body_chunks = () if prepared.metadata_only else split_text(prepared.body, CHUNK_CHARS, CHUNK_OVERLAP, False)
    view_texts = [prepared.title] if prepared.metadata_only else [prepared.text, *body_chunks]
    return [item for item in view_texts if item]


def _can_compute_e5_without_lock(
    classifier,
    prepared: PreparedMatchInput,
    precomputed_views: dict[str, Any] | None,
) -> bool:
    """True when all view embeddings and goal query embeddings are already cached in memory."""
    encoder = classifier.encoder
    view_texts = _prepare_view_texts(prepared)
    missing_from_pre = [
        text for text in view_texts if not (precomputed_views and text in precomputed_views)
    ]
    if missing_from_pre:
        if not (hasattr(encoder, "all_cached") and encoder.all_cached(missing_from_pre, role="passage")):
            return False
    all_terms = tuple(dict.fromkeys(term for terms in prepared.terms_by_goal.values() for term in terms))
    return _all_queries_cached(encoder, all_terms) or (
        hasattr(encoder, "all_cached") and encoder.all_cached(all_terms, role="query")
    )


def compute_e5_scores_batch(
    classifier,
    items: Sequence[tuple[PreparedMatchInput, dict[str, Any] | None]],
) -> list[dict[str, float]]:
    """Coalesce query and passage E5 embeddings across concurrent Stage-2 requests."""
    if not items:
        return []
    encoder = classifier.encoder
    union_terms = tuple(
        dict.fromkeys(
            term
            for prepared, _ in items
            for terms in prepared.terms_by_goal.values()
            for term in terms
        )
    )
    queries = _embed_queries_cached(encoder, union_terms)

    per_item_views: list[list[str]] = []
    missing_views: list[str] = []
    seen_missing: set[str] = set()
    for prepared, precomputed_views in items:
        vtexts = _prepare_view_texts(prepared)
        per_item_views.append(vtexts)
        for text in vtexts:
            if precomputed_views and text in precomputed_views:
                continue
            if text not in seen_missing:
                seen_missing.add(text)
                missing_views.append(text)

    embedded_views = encoder.embed(missing_views) if missing_views else {}

    results: list[dict[str, float]] = []
    for (prepared, precomputed_views), vtexts in zip(items, per_item_views, strict=True):
        views: dict[str, Any] = {}
        for text in vtexts:
            if precomputed_views and text in precomputed_views:
                views[text] = precomputed_views[text]
            else:
                views[text] = embedded_views[text]
        e5_scores: dict[str, float] = {}
        for goal_id, terms in prepared.terms_by_goal.items():
            best_cosine = -math.inf
            for term in terms:
                q_vec = queries[term]
                for view_vec in views.values():
                    score = float(q_vec @ view_vec)
                    if math.isfinite(score) and score > best_cosine:
                        best_cosine = score
            e5_scores[goal_id] = best_cosine if math.isfinite(best_cosine) else -math.inf
        results.append(e5_scores)
    return results


def compute_e5_scores(
    classifier,
    prepared: PreparedMatchInput,
    *,
    precomputed_views: dict[str, Any] | None = None,
) -> dict[str, float]:
    """Compute per-goal max E5 cosine across views with cached query and Stage-1 view embeddings."""
    return compute_e5_scores_batch(classifier, [(prepared, precomputed_views)])[0]


def _check_body_is_study_batch(
    classifier,
    items: Sequence[tuple[PreparedMatchInput, ExtractionStatus]],
) -> list[bool]:
    results: list[bool] = [False] * len(items)
    payloads: list[dict[str, Any]] = []
    positions: list[int] = []
    for idx, (prepared, extraction_status) in enumerate(items):
        if prepared.metadata_only or extraction_status is not ExtractionStatus.SUCCESS:
            continue
        positions.append(idx)
        payloads.append(
            {
                "contentSource": prepared.payload["contentSource"],
                "contentPayload": {"text": prepared.body},
            }
        )
    if payloads:
        predictions = classifier.predict(payloads)
        for pos, body_payload, prediction in zip(positions, payloads, predictions, strict=True):
            results[pos] = beta_decision(body_payload, prediction, "SUCCESS")["label"] == "STUDY"
    return results


def _check_body_is_study(
    classifier,
    prepared: PreparedMatchInput,
    extraction_status: ExtractionStatus,
) -> bool:
    return _check_body_is_study_batch(classifier, [(prepared, extraction_status)])[0]


def compute_e5_signals(
    classifier,
    prepared: PreparedMatchInput,
    extraction_status: ExtractionStatus,
) -> tuple[dict[str, float], bool]:
    """Compute per-goal max E5 cosine across views and body-only STUDY signal."""
    e5_scores = compute_e5_scores(classifier, prepared)
    is_study = _check_body_is_study(classifier, prepared, extraction_status)
    return e5_scores, is_study


def _needs_body_study_check(
    e5_scores: dict[str, float],
    jev_result: JevGoalMatchResult | None,
    goals: Sequence[Any],
    *,
    metadata_only: bool,
    extraction_status: ExtractionStatus,
    config: MatchConfig,
) -> bool:
    """Only reclassify body alone when JEV indicates a FAR study screen."""
    if (
        jev_result is None
        or metadata_only
        or extraction_status is not ExtractionStatus.SUCCESS
        or not math.isfinite(jev_result.different_study_topic)
        or jev_result.different_study_topic < config.jev_far_min
        or not _far_study_material_ok(jev_result, config)
    ):
        return False
    max_jev = 0.0
    for goal in goals:
        e5_raw = e5_scores.get(goal.goal_id, -math.inf)
        jev_score = jev_result.goal_scores.get(goal.goal_id, 0.0)
        if not math.isfinite(e5_raw) or not math.isfinite(jev_score):
            return False
        max_jev = max(max_jev, jev_score)
    return max_jev < config.jev_match_min


def decide_goal_match(
    e5_scores: dict[str, float],
    jev_result: JevGoalMatchResult | None,
    goals: Sequence[Any],
    *,
    metadata_only: bool,
    extraction_status: ExtractionStatus,
    is_study: bool,
    config: MatchConfig = DEFAULT_MATCH_CONFIG,
) -> tuple[str | None, MatchStatus]:
    """Combine E5 and JEV scores using weighted sum + JEV veto gate."""
    if jev_result is None:
        return None, "NOT_ENOUGH"

    candidates: list[tuple[float, float, str]] = []
    max_jev = 0.0
    for goal in goals:
        goal_id = goal.goal_id
        e5_raw = e5_scores.get(goal_id, -math.inf)
        jev_score = jev_result.goal_scores.get(goal_id, 0.0)
        if not math.isfinite(e5_raw) or not math.isfinite(jev_score):
            return None, "NOT_ENOUGH"
        max_jev = max(max_jev, jev_score)
        e5_norm = min(1.0, max(0.0, e5_raw))
        # JEV veto gate: block E5 domain false positives when JEV rejects the specific subtopic.
        if jev_score < config.jev_veto_threshold or e5_norm < config.e5_min_floor:
            continue
        combined = (1.0 - config.w_jev) * e5_norm + config.w_jev * jev_score
        if combined >= config.combined_match_floor and jev_score >= config.jev_match_min:
            candidates.append((combined, jev_score, goal_id))

    if candidates:
        candidates.sort(reverse=True)
        if len(candidates) > 1 and (candidates[0][0] - candidates[1][0]) < config.rival_margin:
            return None, "NOT_ENOUGH"
        return candidates[0][2], "MATCHED"

    if (
        not metadata_only
        and extraction_status is ExtractionStatus.SUCCESS
        and is_study
        and math.isfinite(jev_result.different_study_topic)
        and jev_result.different_study_topic >= config.jev_far_min
        and _far_study_material_ok(jev_result, config)
        and max_jev < config.jev_match_min
    ):
        return None, "FAR"

    return None, "NOT_ENOUGH"


JevState = Literal["OK", "FAILED", "NO_MATCHER", "INPUT_NOT_MATCHABLE"]


@dataclass(frozen=True, slots=True)
class GoalMatchOutcome:
    """Goal attribution plus the numeric evidence behind it (no screen or goal text)."""

    goal_id: str | None
    status: MatchStatus
    jev_state: JevState
    metadata_only: bool = False
    e5_max: float | None = None
    jev_max: float | None = None
    different_study: float | None = None
    study_material: float | None = None
    not_study: bool = False


def _finite(value: float | None) -> float | None:
    return value if value is not None and math.isfinite(value) else None


def not_study_evidence(
    jev_result: JevGoalMatchResult,
    status: MatchStatus,
    *,
    metadata_only: bool,
    short_video: bool = False,
    config: MatchConfig = DEFAULT_MATCH_CONFIG,
) -> bool:
    """True only when JEV says the screen is not study material and matches no goal."""
    study = jev_result.study_material
    if metadata_only or status == "MATCHED" or not math.isfinite(study):
        return False
    scores = list(jev_result.goal_scores.values())
    if not scores or any(not math.isfinite(score) for score in scores):
        return False
    limit = config.short_video_not_study_max if short_video else config.not_study_max
    return max(scores) < config.jev_veto_threshold and study <= limit


async def evaluate_goal_match_async(
    classifier,
    content,
    payload: dict[str, Any],
    goals: Sequence[Any],
    *,
    jev_matcher: GoalMatchJudge | None = None,
    activity_lock: asyncio.Lock | None = None,
    config: MatchConfig = DEFAULT_MATCH_CONFIG,
    trace_id: str | None = None,
    short_video: bool = False,
    budget_seconds: float | None = None,
    timings: dict[str, Any] | None = None,
    precomputed_views: dict[str, Any] | None = None,
) -> GoalMatchOutcome:
    """Run local E5 scoring and external JEV judgment in parallel within an optional budget."""
    # A short video page is mostly its title, so its body may be shorter than a document's.
    prepared = prepare_match_input(content, payload, goals, min_body_chars=1 if short_video else MIN_BODY_CHARS)
    if prepared is None:
        return GoalMatchOutcome(None, "NOT_ENOUGH", "INPUT_NOT_MATCHABLE")
    if jev_matcher is None:
        return GoalMatchOutcome(None, "NOT_ENOUGH", "NO_MATCHER", metadata_only=prepared.metadata_only)

    deadline = None if budget_seconds is None else (time.monotonic() + max(0.0, budget_seconds))
    if deadline is not None and (deadline - time.monotonic()) <= 0.1:
        if timings is not None:
            timings["timedOut"] = True
        return GoalMatchOutcome(None, "NOT_ENOUGH", "FAILED", metadata_only=prepared.metadata_only)

    def _remaining() -> float | None:
        return None if deadline is None else deadline - time.monotonic()

    async def _run_e5() -> dict[str, float] | None:
        try:
            if _can_compute_e5_without_lock(classifier, prepared, precomputed_views):
                return compute_e5_scores(classifier, prepared, precomputed_views=precomputed_views)
            if activity_lock is not None and hasattr(activity_lock, "run_batched"):
                return await activity_lock.run_batched(
                    deadline,
                    ("stage2_e5", id(classifier)),
                    lambda items: compute_e5_scores_batch(classifier, items),
                    (prepared, precomputed_views),
                )
            return await _run_locked_budgeted(
                activity_lock,
                deadline,
                lambda: compute_e5_scores(classifier, prepared, precomputed_views=precomputed_views),
            )
        except (TimeoutError, asyncio.TimeoutError):
            if timings is not None:
                timings["timedOut"] = True
            log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_TIMEOUT", traceId=trace_id)
            return None

    async def _run_jev() -> JevGoalMatchResult | None:
        try:
            rem = _remaining()
            if rem is not None and rem <= MIN_STAGE_BUDGET_SECONDS:
                raise asyncio.TimeoutError("JEV_BUDGET_EXHAUSTED")
            kwargs: dict[str, Any] = {
                "title": prepared.title,
                "body": prepared.body,
                "content_source": content.content_source.value,
                "goals": goals,
            }
            if rem is not None and isinstance(jev_matcher, TypeSafeJevGoalMatcher):
                kwargs["budget_seconds"] = rem
            coro = jev_matcher.judge(**kwargs)
            return await (asyncio.wait_for(coro, timeout=rem) if rem is not None else coro)
        except (TimeoutError, asyncio.TimeoutError):
            if timings is not None:
                timings["timedOut"] = True
            log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_TIMEOUT", traceId=trace_id)
            return None
        except Exception as exc:
            if getattr(exc, "timed_out", False):
                if timings is not None:
                    timings["timedOut"] = True
                log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_TIMEOUT", traceId=trace_id)
                return None
            # The fallback is a normal NOT_ENOUGH response, so log here or a broken JEV
            # integration looks identical to insufficient screen evidence.
            code = (
                "INVALID_MODEL_RESPONSE" if isinstance(exc, InvalidModelResponseError)
                else "AI_UNAVAILABLE" if isinstance(exc, ModelConfigurationError)
                else "ANALYSIS_UNAVAILABLE"
            )
            # Only the trace and a fixed code: no screen text, goals or exception message.
            log_event(logger, "request.fail", level=logging.WARNING, error_code=code, traceId=trace_id)
            return None

    e5_scores, jev_result = await asyncio.gather(_run_e5(), _run_jev())
    e5_values = [value for value in (e5_scores or {}).values() if math.isfinite(value)]
    jev_values = (
        [value for value in jev_result.goal_scores.values() if math.isfinite(value)]
        if jev_result is not None
        else []
    )
    if e5_scores is None or jev_result is None:
        return GoalMatchOutcome(
            None,
            "NOT_ENOUGH",
            "FAILED",
            metadata_only=prepared.metadata_only,
            e5_max=max(e5_values, default=None),
            jev_max=max(jev_values, default=None),
            different_study=_finite(jev_result.different_study_topic) if jev_result is not None else None,
            study_material=_finite(jev_result.study_material) if jev_result is not None else None,
        )

    is_study = False
    if _needs_body_study_check(
        e5_scores,
        jev_result,
        goals,
        metadata_only=prepared.metadata_only,
        extraction_status=content.extraction_status,
        config=config,
    ):
        try:
            if activity_lock is not None and hasattr(activity_lock, "run_batched"):
                is_study = await activity_lock.run_batched(
                    deadline,
                    ("stage2_far_body", id(classifier)),
                    lambda items: _check_body_is_study_batch(classifier, items),
                    (prepared, content.extraction_status),
                )
            else:
                is_study = await _run_locked_budgeted(
                    activity_lock,
                    deadline,
                    _check_body_is_study,
                    classifier,
                    prepared,
                    content.extraction_status,
                )
        except (TimeoutError, asyncio.TimeoutError):
            if timings is not None:
                timings["timedOut"] = True
            log_event(logger, "request.fail", level=logging.WARNING, error_code="ANALYSIS_TIMEOUT", traceId=trace_id)
            return GoalMatchOutcome(
                None,
                "NOT_ENOUGH",
                "FAILED",
                metadata_only=prepared.metadata_only,
                e5_max=max(e5_values, default=None),
                jev_max=max(jev_values, default=None),
                different_study=_finite(jev_result.different_study_topic),
                study_material=_finite(jev_result.study_material),
            )

    goal_id, status = decide_goal_match(
        e5_scores,
        jev_result,
        goals,
        metadata_only=prepared.metadata_only,
        extraction_status=content.extraction_status,
        is_study=is_study,
        config=config,
    )
    return GoalMatchOutcome(
        goal_id,
        status,
        "OK",
        metadata_only=prepared.metadata_only,
        e5_max=max(e5_values, default=None),
        jev_max=max(jev_values, default=None),
        different_study=_finite(jev_result.different_study_topic),
        study_material=_finite(jev_result.study_material),
        not_study=not_study_evidence(jev_result, status, metadata_only=prepared.metadata_only,
                                     short_video=short_video, config=config),
    )


async def match_goal_async(
    classifier,
    content,
    payload: dict[str, Any],
    goals: Sequence[Any],
    *,
    jev_matcher: GoalMatchJudge | None = None,
    activity_lock: asyncio.Lock | None = None,
    config: MatchConfig = DEFAULT_MATCH_CONFIG,
    trace_id: str | None = None,
    budget_seconds: float | None = None,
    timings: dict[str, Any] | None = None,
) -> tuple[str | None, MatchStatus]:
    """Goal attribution only, for callers that do not need the evidence."""
    outcome = await evaluate_goal_match_async(
        classifier,
        content,
        payload,
        goals,
        jev_matcher=jev_matcher,
        activity_lock=activity_lock,
        config=config,
        trace_id=trace_id,
        budget_seconds=budget_seconds,
        timings=timings,
    )
    return outcome.goal_id, outcome.status


def match_goal(
    classifier,
    content,
    payload: dict[str, Any],
    goals: Sequence[Any],
    *,
    jev_matcher: GoalMatchJudge | None = None,
    config: MatchConfig = DEFAULT_MATCH_CONFIG,
) -> tuple[str | None, MatchStatus]:
    """Synchronous wrapper for callers outside an active event loop."""
    return asyncio.run(
        match_goal_async(
            classifier,
            content,
            payload,
            goals,
            jev_matcher=jev_matcher,
            config=config,
        )
    )
