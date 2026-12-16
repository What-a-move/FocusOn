# 할 일 근거가 없는 공부 화면이 RELATED로 판정되던 문제

## 오류 기본 정보

- 오류 번호: 001
- 기능명: screen-analysis
- 발생 일시: 2026-11-30 (Issue #497, dev `fd1b806e` 기준 비교)
- 작성자: Claude Sonnet 5.5 (2026-12-16 소급 작성, 원 작업 lyg123d)
- 심각도: 보통
- 상태: 해결(부분). 공부 화면의 보류 과다는 원인 확인 중
- 관련 Issue·PR: Issue #497 / PR #504

## 오류 제목

- 할 일 근거가 없는 공부 화면이 RELATED로 판정되던 문제

## 실행 환경

- 운영체제: -
- Python: -
- AI 실행 방식: FastAPI(Uvicorn) 내부 API
- 모델·프롬프트 버전: `combined_v10` 계열, JEV(TypeSafe)
- Client·Server 연결 상태: -

## 입력·출력 정보

- 입력 유형: 공부 화면(YouTube 시청 페이지 본문, 합성 세트, VS Code OCR 예시)
- 입력 조건: 할 일(목표)과 맞는 근거가 약한 경우
- 기대 상태: 근거 부족은 `UNCERTAIN`
- 실제 상태: `RELATED + NOT_ENOUGH`로 응답

```text
목표: 로그인 API 구현 / 화면: 공부 영상이지만 목표 근거 약함 (축약)
```

## 재현 방법

1. 수정 전 `dev`(`fd1b806e`)로 합성 세트 화면을 `analysis-runs`에 보낸다.
2. 정확한 세트 파일 경로는 PR에 없다: 재현 방법 미확인.

## 기대 결과

- `MATCHED`·`FAR`만 `RELATED`로 응답한다.

## 실제 결과

- 합성 세트에서 `RELATED + NOT_ENOUGH` 10건이 `RELATED`로 나갔다.

## 원인 및 해결

- 확인한 원인: PR #504 기록으로 확인: 근거가 부족한 공부 화면도 `RELATED`로 내보내는 판정 분기가 있었다.
- 추정 원인: -
- 해결 방법: `MATCHED`·`FAR`만 `RELATED`, 근거 부족은 `UNCERTAIN`, 공부 자료가 아니고 할 일과도 맞지 않는 본문 화면은 `UNRELATED`. `screenType: SHORT_VIDEO` 입력 수용, `ai.call.start/ok` 구조화 로그 추가.
- 변경 파일: `AI/src/api/routes.py`, `AI/src/api/relevance_contract.py`, `AI/src/models/screen_activity/goal_match.py`, `AI/src/models/screen_activity/jev_goal_matcher.py`, `AI/src/utils/logger.py`

## 평가 영향

- 영향을 받은 케이스: 817개 화면 비교(탭 제목·본문 두 단계)
- 정확도·재현율 변화: 새 규칙으로 딴짓이 된 화면 3개(게임 공략 영상 2개, Not Found 1개), 공부->딴짓 0개. 합성 `MATCHED` 57개 유지, `RELATED + NOT_ENOUGH` 10개 -> `UNCERTAIN`.
- 오판 가능성: 공부 영상 12건 중 `RELATED + MATCHED` 1건, `UNCERTAIN` 10건, `UNRELATED` 1건. 로그인 튜토리얼 4건과 둠피스트 공략 1건은 모두 `UNCERTAIN`. 판단 보류가 크게 늘어 사용자에게 보이는 집중 시간이 줄 수 있다.

## 확인 결과

- [x] 같은 입력 조건으로 재현되지 않는다(817개 화면 재판정).
- [x] `UNCERTAIN`과 `UNAVAILABLE` 처리를 구분했다.
- [ ] 실제 세션 시간 집계에 미치는 영향 - 못 함(PR은 AI API 본문 재입력 범위).

원 PR 기준: AI 테스트 549개, 하위 테스트 29개 통과. 확인 결과 표기는 원 PR·Issue 본문과 커밋 기록에 적힌 실행 결과를 옮긴 것이다. 이번 문서 작업에서 테스트를 다시 실행하지 않았다(못 함).

## 재발 방지 및 남은 작업

- 공부 화면이 `UNCERTAIN`으로 쌓이는 문제는 `screen-activity-uncertain-hold-session138-ERROR.md`에서 조사 중이다.
- `ai.call.ok`의 `rule`·`reasonCode`·`matchStatus`로 보류 사유를 집계해 `NOT_ENOUGH` 비율을 정기 확인한다.
