# 시간 초과 뒤에도 E5 추론이 계속 돌아 `activity_lock`이 먼저 풀리던 문제

## 오류 기본 정보

- 오류 번호: 001
- 기능명: screen-analysis
- 발생 일시: 2026-12-01 (커밋 e9d95341)
- 작성자: Claude Sonnet 5.5 (2026-12-16 소급 작성, 원 작업 kshi3430)
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: Issue 없음 / PR #505 (커밋 e9d95341)

## 오류 제목

- 시간 초과 뒤에도 E5 추론이 계속 돌아 `activity_lock`이 먼저 풀리던 문제

## 실행 환경

- 운영체제: -
- Python: -
- AI 실행 방식: FastAPI(Uvicorn) 내부 API
- 모델·프롬프트 버전: -
- Client·Server 연결 상태: -

## 입력·출력 정보

- 입력 유형: `POST /internal/v1/analysis-runs` 동시 요청
- 입력 조건: Stage 1 또는 Stage 2의 E5 추론이 요청 예산을 넘겨 `asyncio.wait_for`가 취소된 경우
- 기대 상태: 응답은 마감 시점에 돌려주되, 실제 E5 스레드가 끝날 때까지 락을 유지해 다음 요청과 CPU를 나눠 쓰지 않는다
- 실제 상태: `_budgeted_lock`이 시간 초과와 함께 락을 놓았다. 스레드풀 작업은 계속 실행 중이어서 다음 요청의 E5 추론과 겹칠 수 있었다.

```text
요청 A: wait_for 취소 -> 락 해제 / 스레드 A 계속 실행
요청 B: 락 획득 -> 스레드 B 실행 (A와 동시에 CPU 사용)
```

## 재현 방법

1. 재현 방법 미확인(수정 전 겹침을 실측한 기록 없음).
2. 수정 후 동작은 `AI/tests/test_analysis_budget.py`에 추가된 테스트로 확인한다.

## 기대 결과

- 타임아웃 응답 후에도 스레드가 끝날 때까지 `activity_lock` 직렬화가 유지된다.

## 실제 결과

- 수정 전 코드는 `async with _budgeted_lock(...)`가 취소 시점에 락을 해제했다(커밋 diff 기준).

## 원인 및 해결

- 확인한 원인: 커밋 e9d95341 diff로 확인: `asyncio.wait_for`는 대기만 취소하고 `run_in_threadpool`로 이미 시작된 동기 E5 작업은 멈추지 못한다. 락 컨텍스트가 대기 취소와 함께 종료되어 락이 작업 종료 전에 풀렸다.
- 추정 원인: 락이 일찍 풀려 E5 추론이 겹치면 CPU 경합으로 후속 요청이 더 느려진다는 영향은 추정이다. 겹침으로 인한 지연 수치는 측정하지 않았다.
- 해결 방법: `_run_locked_budgeted`: 락을 직접 획득하고 작업 태스크가 끝날 때 해제한다. 호출자는 `asyncio.shield`와 마감 시간으로 기다려 응답은 예산 안에 돌려준다. Stage 1, E5 점수, 본문 재분류 세 곳에 적용했다.
- 변경 파일: `AI/src/api/routes.py`, `AI/src/models/screen_activity/goal_match.py`, `AI/tests/test_analysis_budget.py`

## 평가 영향

- 영향을 받은 케이스: 타임아웃이 발생한 직후 들어오는 동시 요청
- 정확도·재현율 변화: 측정 없음.
- 오판 가능성: 락 유지로 직후 요청이 대기할 수 있다. 이 경우 마감순 락(PR #559)이 예산 초과 요청을 즉시 건너뛴다.

## 확인 결과

- [x] 같은 조건의 회귀 테스트가 추가됐다(`test_analysis_budget.py` 55줄 추가).
- [ ] 커밋 e9d95341 이후 전체 회귀 결과 - 못 함(PR #505 본문의 561 passed는 65426fcc 기준).
- [ ] 실제 E5 환경에서 겹침 해소 실측 - 못 함.

확인 결과 표기는 원 PR·Issue 본문과 커밋 기록에 적힌 실행 결과를 옮긴 것이다. 이번 문서 작업에서 테스트를 다시 실행하지 않았다(못 함).

## 재발 방지 및 남은 작업

- 배포 후 `timedOut=true` 직후 요청의 `stage1Ms`가 늘지 않는지 로그로 확인한다.
- 같은 계열 동시요청 한계는 `screen-analysis-concurrent-e5-lock-wait-ERROR.md`에서 다룬다.
