# Desktop 시안용 응답 필드 추가 기획서

## 기본 정보

- 기능명: 할 일 만든 시각·민감 화면 시간·첫 이탈 분포 응답
- 작성일: 2026-12-07
- 우선순위: 2차
- 관련 Issue: #545 (Desktop 시안 #538)
- 예정 Branch: `feat/545-server-design-fields`

## 기능 목적

- 해결할 문제: Desktop 시안이 쓰는 값 세 개가 응답에 없다.
- Backend가 담당할 역할: 이미 저장한 값을 계산해 응답에 추가한다. DB·인증·권한은 바꾸지 않는다.

## API 정의

| Endpoint | 추가 필드 | 값 |
| --- | --- | --- |
| `GET /goals`, `GET /goals/{id}`, 생성·수정·범위 재생성 응답 | `createdAt` | 할 일을 만든 시각 |
| `GET /sessions/{sessionId}/summary` | `privacyBlockedDurationMs` | `PRIVACY_BLOCKED`로 건너뛴 활성 시간의 합. 분석 기록이 없으면 생략, 있고 해당 시간이 없으면 0 |
| `GET /reports/patterns` | `firstOffTaskHistogram` | `[{minute, count}]`. 선택 기간 전체 회차, `minute` 오름차순, 없으면 `[]` |

## 처리 흐름

- 민감 화면 시간은 회차 활동 계산에서 합계에만 더한다. `activityTimeline`에는 넣지 않아 기존 앱의 흐름·패턴 계산이 바뀌지 않는다.
- 제외 목록과 같이 다음 관측·멈춤·종료까지를 한 구간으로 본다.
- 분포의 `minute`는 `firstOffTaskMs / 60000`을 반올림한다. 이탈이 없던 회차와 분석 기록이 없는 회차는 세지 않는다.

## 예외 처리

- 새 오류 코드는 없다.
- 배포 전에 저장한 생성 요청을 같은 멱등 키로 다시 보내면 `createdAt`이 null일 수 있다.

## 연동 범위

- Desktop: 세 필드를 읽는 코드는 FE가 추가한다. 지금 앱은 모르는 필드를 무시한다.
- Chrome Extension·AI: 변경 없음.

## 완료 조건

- [x] 정상·빈 값 테스트를 작성했다.
- [x] API 계약 문서를 갱신했다.
