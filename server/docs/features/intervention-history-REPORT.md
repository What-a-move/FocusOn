# 결과 리포트 — 회차 요약 포키 반응 이력 (#418)

## 변경 요약

- `InterventionReturnProjection`(순수 계산): 이탈 알림마다 다음 이탈 알림 전·멈춤 없이 이어진 첫 RELATED 시각을 복귀로 연결.
- `SessionSummaryResponse.interventionHistory`, `SessionSummaryService.history`. DB 변경 없음.

## 테스트

- `InterventionReturnProjectionTests` 4개: 알림별 복귀, 같은 복귀 공유 금지·오판 신고 null, 멈춤을 넘는 복귀 null, 전송 때 이미 관련 화면.
- `ObservationDeliveryIntegrationTests.summaryListsOnlySentInterventions`: 미전송 0건 → SENT 후 1건, `returnedPromptly` null.
- `./gradlew build`(H2 + Checkstyle) 통과.

## 남은 제한

- `returnedPromptly` 기준(예: 몇 초 안 복귀) 팀 결정 필요.
