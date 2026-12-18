# Desktop 집중 흐름 타임라인

- 담당: Frontend (`apps/desktop`)
- 우선순위: MVP 기본
- 관련 [#402](https://github.com/What-a-move/FocusOn/issues/402) · `codex/402-desktop-report-timeline`
- 설계: [노션 리포트 A](https://app.notion.com/p/3de0b6e5e64c808683b0e9a4a79fccca) · `session-report.html`
- 선행: #388 · #401의 리포트

## 동작과 계약

- 세션 요약에 확정 구간이 있으면 같은 회차의 일시정지 조회와 합쳐 시간순 흐름과 최장 연속 집중을 그린다.
- 제안 필드 `activityTimeline: [{startedAt, endedAt, relation}]`의 경계는 서버 시각 ISO 8601이고 상태는 RELATED·UNRELATED·UNCERTAIN이다. 서버에서 관측 중복·최종 판정 및 구간 경계를 확정한 오름차순 배열을 제공한다.
- 멈춘 시간은 축에서 빼고, 최장 연속 집중은 멈춤이나 분석되지 않은 구간을 가로지르지 않는다. 구간 사이의 빈 시간은 분석 안 됨으로 표기한다.
- 집계가 없거나 일시정지 조회 실패, 검증 실패인 경우 기존 리포트와 다시 시도를 유지한다. 관측 시각 사이의 활동을 추정하지 않는다.

## 확인

- 역전·중복 구간, 멈춤 포함, 빈 구간, 최대 연속 시간, 조회 실패를 테스트한다.
- 모의 응답에서 합계/시간축 전환과 고정 홈 버튼을 검증한다. 실계정 QA는 모아서 진행한다.
