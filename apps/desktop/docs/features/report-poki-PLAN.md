# Desktop 포키 알림 반응과 평균 복귀 시간

- 담당: Frontend (`apps/desktop`) · MVP 기본
- 관련 [#404](https://github.com/What-a-move/FocusOn/issues/404) · 브랜치 `codex/404-desktop-report-poki`
- 설계: [노션 리포트 A](https://app.notion.com/p/3de0b6e5e64c808683b0e9a4a79fccca) · `session-report.html`
- 선행: #403 집중 흐름 리포트

## 동작

- 실제 전송이 확인된 이탈 알림과 휴식 제안만 집계한다. 알림 확인과 「이것도 공부야」는 각각 세며, 버튼 확인을 화면 복귀로 추정하지 않는다.
- 평균 복귀 시간은 서버가 같은 회차·실행 구간에서 이탈 알림과 관련 화면 복귀를 연결한 건만 계산한다. 오판 신고, 휴식 제안, 중복 알림은 제외한다.
- 바로 돌아옴은 서버에서 확정한 표식을 쓴다. 기준이 없는 응답에서 시간을 임의로 정하지 않는다.

## 연동 제안

- 실시간 개입 조회는 전송된 일부 이벤트를 필터링한다. 종료 회차의 기존 summary 응답에 선택 `interventionHistory`를 추가하는 안이다.
- 항목은 `{interventionId,type,status,deliveredAt,returnedAt?,returnedPromptly?}`. 최초 SENT가 확인된 항목만 반환한다. `returnedAt`은 서버가 검증한 같은 시계 기준 복귀 시각 또는 null이다. 동일 복귀를 여러 알림에 연결하지 않는다. `returnedPromptly`는 합의한 기준의 true/false 또는 null이다. 알림 문구, 화면 원문·URL·제목은 보내지 않는다.
- 이전 회차에서 필드가 없거나 검증에 실패하면 기존 리포트를 유지한다. 빈 배열은 실제 알림 0건이다.

## 확인

- 전송 0건, 사용자 응답, 동일 ID, 잘못된 복귀 시각·통계 누락, 구형 요약을 테스트한다.
- 실제 회차 QA는 서버 필드 반영 후 함께 진행한다.
