# 세션 종료 후 학습 정리 핵심 개념 요약 및 다음 할 일 개선 (#551)

## 목적과 범위

- 소프트웨이브 피드백 3번(세션 종료 후 학습 정리 개선)을 `AI/` 범위에서 구현한다.
- 기존 `AI/src/learning_summary_openai.py`가 고정 메타 문구(`"관련 근거 N개를 확인했습니다..."`, `"다음에는 X에서 확인한 내용을 이어서 살펴보세요."`)만 반환하던 구조를 개선해, 같은 Claude 단일 호출(`SummaryDraft`·`RepairDraft`)에서 핵심 개념 요약(`overview`)과 다음 이어서 할 일(`nextStartPrompt`)을 함께 생성하고 근거·어조·언어 검증을 거친다.
- 수정 범위는 `AI/` 내부로 제한한다(`desktop`·`server` 수정 금지; Desktop `StudyNote.tsx`의 `nextStartPrompt` 미표시·`INSUFFICIENT_DATA` 안내 문구 및 Backend `MIN_EVIDENCE = 2` 정렬 사항은 `AI/docs/NEXT_TASK.md`에 기록). 루프 프로필은 `ai`다.

## 입출력 계약

1. **개념 근거 추출 우선순위 (`AI/src/models/screen_activity/goal_match.py`)**
   - `_concept_candidate_tiers`·`review_concept`는 세부 하위 개념(`profile.core_topics`) → 복합 접속사 절(`_split_compound_goal_clauses`, 예: `"운영체제 데드락 조건과 은행원 알고리즘"` → `"운영체제 데드락 조건"`, `"은행원 알고리즘"`) → 포괄 주제(`profile.main_topic`, 목표 전체 문구) 순서의 3단계 계층으로 매칭한다.
   - 다중 페이지 세션에서 본문에 상위 주제와 하위 핵심 개념이 함께 등장하더라도 각 페이지의 구체적 `core_topics`가 먼저 추출되어 단일 상위 주제로 합쳐지는 `INSUFFICIENT_DATA` 오탐을 방지한다. 본문 코드 식별자 미추출 원칙(#462)은 유지한다.
2. **입력 및 최소 근거 기준 (`POST /internal/v1/learning-summaries`)**
   - 요청 스키마(`LearningSummaryRequest`: `sessionId`, `goalSnapshot`, `recordConsent`, `reviewEvidence`)와 응답 스키마(`LearningSummaryResponse`: `status`, `summary.{overview,keyConcepts,nextStartPrompt}`, `acceptedCount`, `failureCodes`, `modelVersion`, `promptVersion`)는 기존 계약을 유지한다.
   - `recordConsent == False`이거나 중복·민감정보 제거 후 유효 `RELATED` 근거가 2개 미만(`0`~`1`건)이면 모델 호출 없이 `status="INSUFFICIENT_DATA"`, `summary=None`을 반환한다.
3. **언어 판정 (`summary_language`)·다국어 근거 검증·단일 호출 생성 (`learning-summary-mvp-v6`)**
   - `goalSnapshot`에 한글이 1자 이상 포함되거나 비어 있으면 `"Korean"`, 한글 없이 라틴 알파벳이 있으면 `"English"`로 판정한다.
   - Claude 호출 `SummaryDraft` / `RepairDraft`는 `keyConcepts`(1~5개)와 함께 선택적 `overview`(<=200자), `nextStartPrompt`(<=200자)를 받으며 추가 필드(`reviewQuestions`, `recommendedConcepts` 등)는 `extra="forbid"`로 거절한다.
   - 프롬프트(`SUMMARY_INSTRUCTIONS`)는 인용 구절(`evidenceQuotes`) 외 원문 문장 직접 복사(12자 이상 `SOURCE_COPY`) 금지 및 인용 `evidenceIds` 내부 식별자·숫자 한정 원칙을 명시한다.
   - `_check_concept`은 한국어 목표 + 영문 DOM 근거처럼 한글 개념명이 인용 영문 원문에 문자열로 직접 없더라도, 공용 별칭 모듈(`AI/src/utils/bilingual_terms.py`)로 모든 핵심 토큰이 해당 인용 근거에 대응하면 허용하고 미근거·절반 혼입(`"트랜잭션 배열"`)은 `UNGROUNDED_NAME`으로 거부한다.
   - `overview`와 `nextStartPrompt`는 8~140자, 줄바꿈·질문(`?`)·코드 마크업·민감정보·원문 문장 복사·성취/완료 단정(`이해했`, `완성했`, `마스터했`, `completed`, `mastered`)·고정 메타 문구(`관련 근거 N개`, `이 기록만으로 판단`) 금지, 검증된 `keyConcepts` 이름 용어 1개 이상 포함, 인용 근거·목표·개념 외 숫자 및 코드 식별자 불포함 조건을 검증한다.
   - 한국어 출력은 자연스러운 해요체(`~살펴봤어요`, `~이어가세요`)만 허용하고 하십시오체(`~습니다`/`~습니까`)는 거부한다. 영어 목표 출력은 한글을 금지하고 라틴 알파벳을 요구한다.
4. **결정적 폴백 (`build_fallback_overview`, `next_start_prompt`)**
   - 모델이 `overview` 또는 `nextStartPrompt`를 생략하거나 위 검증에 실패한 경우, 해당 필드만 한국어 해요체(조사 받침 처리 포함, 예: `"꼭짓점과 대칭축을 살펴봤어요."`, `"다음에는 대칭축 관련 문제부터 이어가세요."`) 또는 영어(`"Reviewed ... in this session."`, `"Next, continue with practice problems on ...."`)의 결정적 문장으로 대체한다.

## 실패·예산 정책

- 기존 `GENERATION_BUDGET_SECONDS = 16.0`과 `MAX_SUMMARY_INPUT_CHARS = 2400` 직렬화 예산 선별(`_fit_evidence_to_budget`)을 유지한다.
- `keyConcepts` 중 1개 이상이 통과한 상태에서 `overview` 또는 `nextStartPrompt` 검증만 실패하면 2차 Repair 모델 호출을 추가로 발생시키지 않고 즉시 해당 필드만 결정적 문장으로 폴백해 `READY`를 반환한다.
- 렌더링 결과(`_render_summary(summary)`)와 Backend `LearningSummaryOutputGuard` 합산 기준(`overview + nextStartPrompt + keyConcepts[]`) 모두 `MAX_SUMMARY_CHARS(1200)` 이하를 보장하며, 모델 문장으로 1,200자를 넘으면 폴백 문장으로 축약한 뒤에도 1,200자를 넘을 때만 `TOO_LONG`으로 처리한다.

## 기계가 판별 가능한 완료 조건

1. `이차함수 그래프 문제 5개 풀기` + 근거 `["이차함수 그래프의 꼭짓점", "대칭축"]` 입력에서 모델이 `"이차함수 그래프의 꼭짓점과 대칭축을 살펴봤어요."`와 `"다음에는 그래프에서 대칭축을 찾는 문제부터 이어가세요."`를 반환하면 단일 Claude 호출로 `status == "READY"`와 해당 `overview`·`nextStartPrompt`가 그대로 반환된다.
2. 모델이 `overview`/`nextStartPrompt`를 누락하거나, `"메모리 사용량이 감소했습니다."`(미근거+하십시오체) / `"queryKey를 완벽히 이해했어요."`(성취 단정) / `"새로운 개념을 공부하세요."`(미근거) / `"다음에는 무엇을 볼까요?"`(질문) 등을 반환하면 추가 모델 호출 없이 자연스러운 한국어 해요체 폴백 문장으로 대체되며 누설 문구가 포함되지 않는다.
3. 영어 목표(`"Solve 5 quadratic graph problems"`) 입력 시 시스템 프롬프트에 `Output language: English.`가 전달되고, 영어 요약·다음 할 일 통과 및 한글 혼입 시 영어 폴백 전환이 검증된다.
4. `recordConsent=False` 또는 유효 근거 `0~1`건일 때 모델 호출 0회·`INSUFFICIENT_DATA`를 반환하며, `reviewQuestions`·`recommendedConcepts`는 `SummaryDraft`와 `LearningSummary` 양쪽 경계에서 거부된다.
5. `.handoff/learning-summary-copy`에서 아래 명령이 실패 0건으로 통과하고 `git status --porcelain`의 모든 변경이 `AI/` 안에 있으며 `git diff --check`가 0으로 종료한다:
   `PYENV_VERSION=what-a-move PYTHONPATH=AI:. LANGSMITH_TRACING=false LANGCHAIN_TRACING_V2=false LANGSMITH_TRACE_RAW_GOAL_TEXT=false pyenv exec python -m pytest AI/tests -q`
