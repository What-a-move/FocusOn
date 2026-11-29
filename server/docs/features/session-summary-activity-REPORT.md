# 결과 리포트 — 회차 요약 판정별 시간·흐름·할 일별 시간 (#417)

## 변경 요약

- `SessionActivityProjection`(순수 계산): 판정을 다음 관측·종료까지 잇고 멈춤을 뺀다. 순서 밀린 관측·실패·보호·제외는 빈 구간. 제목만 본 무관 판정은 UNCERTAIN.
- `SessionSummaryResponse`: `relatedDurationMs`·`unrelatedDurationMs`·`uncertainDurationMs`, `activityTimeline`, `goalFocusTimes`. 분석 기록이 없으면 생략(NON_NULL).
- `SessionSummaryService`: 분석 기록·멈춤·세션 할 일을 읽어 계산. DB 변경 없음.

## 테스트

- `SessionActivityProjectionTests` 6개: 기록 없음 생략, 다음 관측까지 이어짐, 멈춤 제외(열린 멈춤 포함), 실패·보호·순서 밀림 빈 구간, 제목만 본 무관 = UNCERTAIN, 같은 판정 병합과 할 일별 MATCHED 시간.
- `AnalysisApiTests.summaryProjectsVerdictsIntoActivityAndGoalTime`: 실제 분석 → 종료 → GET summary 값 확인.
- 기존 `SessionApiTests` 요약 테스트(기록 없는 회차 필드 생략) 통과.

## 남은 제한

- 교체된 할 일 제목은 회차 당시 스냅샷이 남지 않아 목표의 현재 이름을 쓴다.
- 두 기기 관측이 섞이면 관측 시각 순으로 이어 붙인다. 전경 기기 판단은 실시간 정책만 한다.
