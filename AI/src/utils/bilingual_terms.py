"""Lightweight Korean-English concept term aliases and boundary matching helpers."""

from __future__ import annotations

import re

TRAILING_PARTICLE = re.compile(r"(?:은|는|이|가|을|를|의|에|에서|로|으로|와|과|도)$")
PARTICLE_MATCH_SUFFIX = r"(?:은|는|이|가|을|를|의|에|에서|로|으로|와|과|도)?"
_HAS_HANGUL_RE = re.compile(r"[가-힣]")

# Korean concept terms mapped to English equivalents for cross-lingual documentation matching.
BILINGUAL_TERM_ALIASES: dict[str, re.Pattern[str]] = {
    name: re.compile(pattern, re.IGNORECASE)
    for name, pattern in (
        ("인증", r"\b(?:authenticat(?:e|es|ed|ing|ion)|auth)\b"),
        ("인가", r"\bauthoriz(?:e|es|ed|ing|ation)\b"),
        ("캐시", r"\bcach(?:e|es|ed|ing)\b"),
        ("캐싱", r"\bcach(?:e|es|ed|ing)\b"),
        ("무효화", r"\binvalidat(?:e|es|ed|ing|ion)"),
        ("의존성", r"\bdependenc(?:y|ies)\b"),
        ("배열", r"\barrays?\b"),
        ("클린업", r"\bclean[- ]?up\b"),
        ("정리함수", r"\bclean[- ]?up\b"),
        ("함수", r"\bfunctions?\b"),
        ("상태", r"\bstates?\b"),
        ("라우팅", r"\brout(?:e|es|ing)\b"),
        ("미들웨어", r"\bmiddleware\b"),
        ("집계", r"\baggregat(?:e|es|ed|ing|ion)\b"),
        ("파이프라인", r"\bpipelines?\b"),
        ("페이지네이션", r"\bpaginat(?:e|es|ing|ion)\b"),
        ("페이징", r"\bpag(?:ing|ination)\b"),
        ("마이그레이션", r"\bmigrat(?:e|es|ed|ing|ion)\b"),
        ("배포", r"\bdeploy(?:s|ed|ment|ing)?\b"),
        ("어텐션", r"\battention\b"),
        ("멀티헤드", r"\bmulti[- ]?head\b"),
        ("인덱스", r"\bindex(?:es|ing)?\b"),
        ("인덱싱", r"\bindex(?:es|ing)?\b"),
        ("복합", r"\b(?:composite|compound)\b"),
        ("파인튜닝", r"\bfine[- ]?tun(?:e|ed|ing)\b"),
        ("하이브리드", r"\bhybrid\b"),
        ("검색", r"\b(?:search(?:ing)?|retriev(?:e|al))\b"),
        ("역전파", r"\bbackpropagat(?:e|ion)\b"),
        ("최적화", r"\boptimiz(?:e|ed|ing|ation)\b"),
        ("트랜잭션", r"\btransactions?\b"),
        ("직렬화", r"\bserializ(?:e|ed|ing|ation)\b"),
        ("분산", r"\bdistributed\b"),
        ("동시성", r"\bconcurrenc(?:y|ies)\b"),
        ("스레드", r"\bthreads?\b"),
        ("프로세스", r"\bprocess(?:es)?\b"),
        ("메모리", r"\bmemory\b"),
        ("토큰", r"\btokens?\b"),
        ("서명", r"\b(?:sign(?:ature|ing)?)\b"),
        ("검증", r"\b(?:verif(?:y|ies|ied|ying|ication)|validat(?:e|es|ed|ing|ion))\b"),
        ("선형", r"\blinear\b"),
        ("행렬", r"\bmatrix\b"),
        ("분해", r"\b(?:decomposition|factorization)\b"),
        ("정렬", r"\bsort(?:ed|ing)?\b"),
        ("탐색", r"\b(?:search(?:ing)?|traversal)\b"),
        ("그래프", r"\bgraphs?\b"),
        ("꼭짓점", r"\bvertex\b"),
        ("대칭축", r"\baxis\s+of\s+symmetry\b"),
        ("절편", r"\bintercepts?\b"),
        ("포물선", r"\bparabolas?\b"),
        ("이차함수", r"\bquadratic\b"),
        ("우선순위", r"\bpriority\b"),
        ("큐", r"\bqueues?\b"),
        ("최단", r"\bshortest\b"),
        ("경로", r"\bpaths?\b"),
        ("데드락", r"\bdeadlocks?\b"),
        ("교착", r"\bdeadlocks?\b"),
        ("스테이지", r"\bstages?\b"),
        ("필터", r"\bfilters?\b"),
        ("체인", r"\bchains?\b"),
        ("만료", r"\bexpir(?:y|e|ed|ing|ation)\b"),
        ("설정", r"\b(?:config(?:ur(?:e|ed|ing|ation))?|settings?)\b"),
        ("처리", r"\b(?:handl(?:e|ed|ing)|process(?:ing)?)\b"),
        ("헤더", r"\bheaders?\b"),
        ("요청", r"\brequests?\b"),
        ("응답", r"\bresponses?\b"),
        ("권한", r"\b(?:authorit(?:y|ies)|permissions?|roles?)\b"),
        ("핸들러", r"\bhandlers?\b"),
        ("리액트", r"\breact\b"),
        ("파이썬", r"\bpython\b"),
        ("장고", r"\bdjango\b"),
        ("스프링", r"\bspring\b"),
        ("도커", r"\bdocker\b"),
        ("쿠버네티스", r"\bkubernetes\b"),
        ("타입스크립트", r"\btypescript\b"),
        ("자바스크립트", r"\bjavascript\b"),
    )
}


def strip_trailing_particle(token: str) -> str:
    """Strip an attached Korean postposition without truncating 2-char Hangul nouns like 경로/결과."""
    cleaned = token.strip()
    if not cleaned:
        return ""
    if cleaned.casefold() in BILINGUAL_TERM_ALIASES:
        return cleaned
    stem = TRAILING_PARTICLE.sub("", cleaned)
    if stem == cleaned:
        return cleaned
    if len(stem) >= 2 or stem.casefold() in BILINGUAL_TERM_ALIASES or stem in {"키", "값", "뷰", "행", "열"}:
        return stem
    return cleaned


def token_matches_body(token: str, normalized_body: str) -> bool:
    """Match a single concept token against Korean or English text."""
    clean = strip_trailing_particle(token).casefold()
    if not clean:
        return True
    if _HAS_HANGUL_RE.search(clean):
        if re.search(rf"(?<!\w){re.escape(clean)}{PARTICLE_MATCH_SUFFIX}(?!\w)", normalized_body):
            return True
        alias = BILINGUAL_TERM_ALIASES.get(clean)
        return bool(alias and alias.search(normalized_body))
    # ASCII/tech token: allow hyphen/space flexibility for terms like B-Tree or Multi-Head.
    escaped = re.escape(clean).replace(r"\-", r"[- ]?")
    return bool(re.search(rf"(?<!\w){escaped}(?!\w)", normalized_body))
