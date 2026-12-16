# 화면 분석 응답이 Backend 5초 제한을 넘길 수 있던 문제

## 오류 기본 정보

- 오류 번호: 001
- 기능명: screen-analysis
- 발생 일시: 2026-11-30 (PR #505 구현 시점 확인)
- 작성자: Claude Sonnet 5.5 (2026-12-16 소급 작성, 원 작업 kshi3430)
- 심각도: 높음
- 상태: 해결 (실제 E5 CPU 추론 시간은 배포 후 로그 확인 대기)
- 관련 Issue·PR: Issue 없음 / PR #505 (선행 PR #504)

## 오류 제목

- 화면 분석 응답이 Backend 5초 제한을 넘길 수 있던 문제

## 실행 환경

- 운영체제: -
- Python: -
- AI 실행 방식: FastAPI(Uvicorn) 내부 API
- 모델·프롬프트 버전: 판정 규칙 #504 반영본, 모델 버전 -
- Client·Server 연결 상태: Backend `AnalysisAiClient` 5초 타임아웃, 적극 모드 30초 포키 알림 기준

## 입력·출력 정보

- 입력 유형: `POST /internal/v1/analysis-runs` 화면 분석 요청
- 입력 조건: Stage 1(활동 분류) 후 STUDY이면 Stage 2(E5·JEV 할 일 매칭)
- 기대 상태: Backend 5초 안에 `200`으로 판정을 돌려준다
- 실제 상태: Stage 1 락 대기, JEV 재시도, E5 중복 연산이 합쳐지면 5초를 넘길 수 있는 구조였다. 실제로 5초를 넘긴 요청의 측정값은 PR·계획서에 없다.

```text
전체 시간 예산 없음 -> Stage 1 락 대기 + Stage 2 E5 + JEV 1회 호출 + 재시도 -> Backend 5초 타임아웃
```

## 재현 방법

1. 재현 방법 미확인(수정 전 코드로 5초 초과를 실측한 기록 없음).
2. 수정 후 동작은 `AI/tests/test_analysis_budget.py`로 확인한다: Stage 1을 5.5초 지연시키면 약 4.2초에 `200 UNCERTAIN / ANALYSIS_UNAVAILABLE`, `rule=stage1_timeout`, `timedOut=true`가 나온다.

## 기대 결과

- Stage 1·2 어느 쪽이 느려도 4.2초 안에 응답한다.
- 시간 초과는 `OFF_TASK`가 아니라 `UNCERTAIN / ANALYSIS_UNAVAILABLE`로 나간다.

## 실제 결과

- 수정 전: 요청 전체를 묶는 시간 예산이 없었다(PR #505 본문의 `전체 예산 도입`, `AI/src/config.py`·`routes.py` diff 기준).
- 수정 후 로컬 Uvicorn: Stage 2 JEV 6초 지연 4,203.7ms, Stage 1 5.5초 지연 4,204.4ms 모두 `200 UNCERTAIN / ANALYSIS_UNAVAILABLE`.

## 원인 및 해결

- 확인한 원인: 코드 diff(커밋 65426fcc)로 확인한 수정 전 구조: 요청 전체 예산 없음, JEV 재시도 시 잔여 예산을 보지 않음, 목표 용어 쿼리 임베딩 캐시 없음, 본문 단독 `is_study` 재분류를 매번 실행, `review_concept` 추출이 `activity_lock`을 점유.
- 추정 원인: 실제 운영에서 5초 초과가 얼마나 발생했는지는 모른다. CPU 2스레드 환경에서 E5 락 대기가 가장 큰 지연 요인이라는 점은 추정이며 수정 후 `stage1Ms`·`stage2Ms` 로그로 확인해야 한다.
- 해결 방법: 전체 예산 4.2초(`AI_ANALYSIS_TOTAL_BUDGET_SECONDS`), JEV 1회 `min(1.5, 잔여)`초와 잔여 0.8초 이상일 때만 재시도, 쿼리 임베딩 LRU 캐시(512개), 본문 재분류를 FAR 후보일 때만 실행, `review_concept`의 락 점유 제거, `/health`의 `commitSha`, `ai.call.*` 로그의 `stage1Ms`·`stage2Ms`·`timedOut` 추가.
- 변경 파일: `AI/src/api/routes.py`, `AI/src/config.py`, `AI/src/main.py`, `AI/src/utils/logger.py`, `AI/src/models/screen_activity/goal_match.py`, `AI/src/models/screen_activity/jev_goal_matcher.py`, `AI/tests/test_analysis_budget.py`

## 평가 영향

- 영향을 받은 케이스: Stage 1·2 지연이 발생한 모든 화면 분석 요청
- 정확도·재현율 변화: 판정 임계값은 바꾸지 않았다. 변화 수치 없음.
- 오판 가능성: 시간 초과 요청이 `UNCERTAIN`으로 쌓이면 판단 보류가 늘 수 있다. 세션 138 보류와의 관계는 `screen-activity-uncertain-hold-session138-ERROR.md`에서 조사 중.

## 확인 결과

- [x] 같은 입력 조건으로 재현되지 않는다(지연 주입 테스트 통과).
- [x] 정상 입력·경계 입력을 확인했다(캐시 적중, FAR, 동시 버스트).
- [x] `UNCERTAIN`과 `UNAVAILABLE` 처리를 구분했다.
- [x] 실패가 `OFF_TASK`로 변환되지 않는다.
- [x] 화면 제목·본문·URL·목표 원문이 로그에 남지 않는다(로그 비민감성 테스트).
- [ ] 실제 E5 CPU 추론 시간 확인 - 못 함(로컬에 scikit-learn·E5 가중치 없음, 배포 후 확인 대기).

원 PR 기준: `pytest AI/tests -q` 561 passed, 29 subtests passed, 독립 검증자 PASS. 확인 결과 표기는 원 PR·Issue 본문과 커밋 기록에 적힌 실행 결과를 옮긴 것이다. 이번 문서 작업에서 테스트를 다시 실행하지 않았다(못 함).

## 재발 방지 및 남은 작업

- EC2 배포 후 `ai.call.ok`의 `stage1Ms`·`stage2Ms`·`timedOut` 분포를 확인해 4.2초 예산이 실제로 지켜지는지 본다.
- `server/scripts/verify_analysis_ai.py`의 RELATED 프로브 본문이 80자 미만이라 `UNCERTAIN`을 반환한다(PR #505 본문에 Backend 전달 사항으로 기록됨). 배포 차단 요소는 아니다.
