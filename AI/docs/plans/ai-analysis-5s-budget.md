# 화면 분석 5초 응답 예산·병목 개선 및 관측성 보강

## 목적과 범위

- Backend `AnalysisAiClient`의 5초 타임아웃과 적극 모드 30초 포키 알림 기준 안에 AI 화면 판정(`POST /internal/v1/analysis-runs`)이 안정적으로 응답하도록 전체 시간 예산, JEV 재시도 조건, E5 중복 연산·락 대기 병목, 관측성(`/health` 커밋 해시·단계별 소요 시간 로그)을 구현한다.
- 수정 범위는 `AI/` 내부(`AI/src/`, `AI/tests/`, `AI/docs/`)로 제한한다. Backend·Desktop·Extension·공유 타입·배포 워크플로는 변경하지 않는다.
- 기존 활동 분류·할 일 매칭 판정 임계값(`0.60`, `0.35`, `0.55`, `0.65`, `0.72`, `0.01`)과 공개/내부 API 응답 스키마는 유지한다.

## 입출력 계약

- `POST /internal/v1/analysis-runs`
  - 입력: 기존 `AnalysisReception` envelope + `Authorization: Bearer <FOCUSON_AI_API_KEY>` + 선택 헤더 `X-Trace-Id`(`^[A-Za-z0-9-]{8,64}$`).
  - 출력: 기존 `AnalysisDecisionResponse` (`decision`, `confidence`, `reasonCode`, `modelVersion`, `promptVersion`, `matchedGoalId`, `matchStatus`, `reviewEvidence`).
- `GET /health`
  - 기존 필드(`status`, `mode`, `analysisEnabled`, `decisionMode`, `modelConnected`, `modelProbeMs` 또는 503 시 `status`, `analysisEnabled`, `modelConnected`, `reasonCode`)를 유지하면서 실행 중인 배포 버전을 확인할 수 있는 `commitSha: str | None` 필드를 추가한다.
  - `commitSha`는 환경변수 `APP_COMMIT_SHA`를 우선 사용하고, 미설정 시 기동 시점에 `git rev-parse --short HEAD`로 한 번 조회하며 실패 시 `null`을 반환한다.
- 로그(`AI/src/utils/logger.py`)
  - `#504`의 판정 메타데이터 키(`contentSource`, `extractionStatus`, `hasBody`, `titleLen`, `textLen`, `screenType`, `modelLabel`, `modelTop*`, `modelMarginPp`, `rule`, `decision`, `reasonCode`, `matchStatus`, `matchedGoalId`, `jevState`, `goalE5Max`, `goalJevMax`, `jevDifferentStudy`, `jevStudyMaterial`, `modelVersion`)를 유지하고 `stage1Ms`, `stage2Ms`, `timedOut`를 추가한다.
  - 화면 제목·본문·URL·목표 원문·토큰·예외 원문 메시지는 로그에 남기지 않는다.
  - `analyze_relevance` 및 `run_analysis_async`의 모든 완료·실패 로그에 `#504` 판정 메타데이터 키와 함께 `traceId`, `durMs`, `stage1Ms`, `stage2Ms`, `timedOut`를 기록한다.

## 실패·예산 정책

- **전체 요청 예산**: 기본 `4.2초` (`AI_ANALYSIS_TOTAL_BUDGET_SECONDS`, `Settings.analysis_total_budget_seconds` 또는 기본 상수 `4.2`, Backend 5.0초 대비 0.8초 여유).
- **Stage 1 최우선 보장 (1차 활동 분류)**:
  - `activity_lock` 획득과 `_predict_activity` 실행은 전체 예산(`deadline`) 안에서 수행한다.
  - Stage 1이 락 대기 또는 추론 중 예산을 초과하면 `UNCERTAIN` / `ANALYSIS_UNAVAILABLE`로 종료하고 `ai.call.fail`에 `timedOut=True`를 기록한다.
  - `UNRELATED` 또는 `UNCERTAIN` 판정은 Stage 1 직후 즉시 반환한다.
- **Stage 2 타임아웃 정책 (#497 정렬)**:
  - `activity["label"] == "STUDY"`일 때만 남은 예산(`remaining = deadline - monotonic()`)으로 `evaluate_goal_match_async`를 실행한다.
  - 남은 예산이 부족하거나(`<= 0.1초`), `activity_lock` 대기·E5·JEV·지연 본문 `is_study`가 남은 예산을 초과해 `MATCHED`·`FAR` 근거를 확보하지 못한 경우 `#497` 기준에 맞춰 `UNCERTAIN` / `ANALYSIS_UNAVAILABLE`(`matchedGoalId=None`, `matchStatus=None`, `reviewEvidence=[]`)로 반환한다.
  - `MATCHED` 근거를 이미 확보한 뒤 `reviewEvidence` 추출만 남은 예산을 초과하면 `RELATED` / `MATCHED`를 유지하고 `reviewEvidence=[]`로 반환하며 `timedOut=True`를 기록한다.
- **JEV 타임아웃·재시도**:
  - 1회 호출 타임아웃은 `min(1.5, remaining)`초로 제한한다.
  - 일시 오류/타임아웃 발생 시 `remaining >= 0.8초`인 경우에만 최대 1회 재시도한다. 잔여 예산이 `0.8초` 미만이면 재시도 없이 즉시 실패 반환해 `NOT_ENOUGH`로 폴백한다.
- **E5 CPU 중복 연산 축소**:
  - `compute_e5_signals`의 목표 용어 쿼리 임베딩(`role="query"`)은 encoder 인스턴스별 bounded LRU 캐시(최대 512개 용어)로 재사용한다.
  - 본문 단독 `is_study` 재분류(`classifier.predict([body_payload])`)는 `decide_goal_match` 상 매칭 후보가 없고 JEV가 `FAR` 후보(`different_study_topic >= 0.65` 및 `max_jev < 0.55`)를 제시한 경우에만 남은 예산 안에서 지연 실행한다. `MATCHED` 및 일반 `NOT_ENOUGH`에서는 추가 `predict` 호출을 생략한다.
  - `review_concept`은 순수 문자열·정규식 처리이므로 `activity_lock`을 점유하지 않고 남은 예산 안에서 실행한다.

## 기계가 판별 가능한 완료 조건

1. Stage 1 락 지연 또는 추론 지연이 전체 예산(테스트용 단축 예산 예: `0.25s`)을 초과하면 예산 근방에서 중단되고 `200`, `decision="UNCERTAIN"`, `reasonCode="ANALYSIS_UNAVAILABLE"`를 반환하며 로그에 `traceId`, `timedOut=True`가 기록된다.
2. Stage 2(E5, JEV 또는 지연 본문 `is_study`)가 남은 예산을 초과해 `MATCHED`/`FAR` 근거를 확보하지 못하면 전체 예산 안에서 조기 종료되고 `200`, `decision="UNCERTAIN"`, `reasonCode="ANALYSIS_UNAVAILABLE"`, `matchedGoalId=None`, `matchStatus=None`, `reviewEvidence=[]`를 반환하며 `#504` 판정 메타데이터 키와 `timedOut=True`가 기록된다.
3. `TypeSafeJevGoalMatcher.judge`는 잔여 예산이 `0.8s` 이상일 때만 1회 재시도하고, 잔여 예산이 `0.8s` 미만이면 1회 시도 후 재시도 없이 즉시 종료한다.
4. `MATCHED` 및 비-`FAR` `NOT_ENOUGH` 케이스에서 본문 단독 `is_study` 재분류(`classifier.predict`)가 호출되지 않고, `FAR` 후보일 때만 지연 실행되어 기존 `FAR` 판정과 동일하게 동작한다.
5. 동일 목표 용어로 연속 `RELATED` 요청 시 두 번째 요청부터 `encoder.embed(..., role="query")`가 캐시 적중되어 재호출되지 않는다.
6. 동시 요청에서 선행 `RELATED` 요청의 느린 Stage 2가 후속 `UNRELATED` 요청을 Stage 2 전체 시간만큼 블로킹하지 않는다.
7. `GET /health`가 200·503 모두에서 `commitSha` 필드를 반환한다.
8. 실제 로컬 Uvicorn HTTP 서버를 띄워 `/health`, 정상 `RELATED`/`UNRELATED`, JEV 지연 조기 강등, 동시 요청 응답 시간 E2E를 검증한다.
9. AI 전체 회귀 테스트 통과: `PYENV_VERSION=what-a-move PYTHONPATH=AI:. LANGSMITH_TRACING=false LANGCHAIN_TRACING_V2=false LANGSMITH_TRACE_RAW_GOAL_TEXT=false pyenv exec python -m pytest AI/tests -q --ignore=AI/tests/test_learning_summary_streamlit.py` (참고: 기존 `dev`의 `test_learning_summary_streamlit.py` 1건 실패는 이번 범위 밖으로 별도 기록) 및 신규/관련 테스트 전체 통과, `git diff --check` 통과.
10. 영향 프로필: `ai`. AI 전용 수정 경계를 지키기 위해 계획서는 `AI/docs/plans/ai-analysis-5s-budget.md`에 두고, 독립 검증자 서브에이전트가 계획서·변경 diff·테스트·E2E 결과를 확인해 `VERDICT: PASS`를 반환한다.
