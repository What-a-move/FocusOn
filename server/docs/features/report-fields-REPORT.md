# 결과 리포트 — 리포트 보조 필드 (#419)

## 변경 요약

- `AnalysisDtos.Response.contentSource`: POST 응답과 GET 이력 항목.
- `ReportResponses.Daily`: `relatedDurationMs`·`unrelatedDurationMs`·`uncertainDurationMs`(분석 기록 없으면 생략).
- `LearningSummaryListResponse.Item.goalCount`: 세션 할 일 수(이전 단일 할 일 회차는 1).
- `SessionActivityReader`: 회차 요약과 일간이 같은 계산을 쓴다. 미등록 메신저 보호(`messengerScope=OTHER`)를 UNRELATED로 센다(#383 실시간 정책과 일치).

## 테스트

- `AnalysisApiTests.summaryProjectsVerdictsIntoActivityAndGoalTime`: 일간 판정 합계, 이력 `contentSource`.
- `ReportApiTests`: 분석 없는 날 판정 필드 생략. `SessionApiTests` 노트 목록 `goalCount`.
- `SessionActivityProjectionTests.unregisteredMessengerCountsAsOffTask`.
- `./gradlew build`(H2 + Checkstyle) 통과.
