# 결과 리포트 — 학습 정리 AI 요청·응답 계약 맞춤 (#416)

## 변경 요약

- `LearningSummaryAiClient`: 요청을 AI #414 스키마(`extra=forbid`)에 정확히 맞춤. 응답 `status`/`summary` 중첩 파싱, `INSUFFICIENT_DATA`·422를 고정 코드로 구분.
- `LearningSummaryWorker`: `AI_INSUFFICIENT_DATA` → INSUFFICIENT_DATA, `AI_INVALID_INPUT` → FAILED(재시도 없음), 그 밖은 기존 1분·5분 재시도.
- `observation`: 개념 이름 기반 고정 문장(화면 원문 없음, 임시).

## 테스트

- `LearningSummaryAiClientTests`: 새 응답 형식 파싱, 요청 필드 집합이 계약과 정확히 같음, 422 비재시도 코드.
- `SessionEndTests.aiTerminalOutcomesAreNotRetried`(2건): 한 번만 호출하고 각 상태로 끝남.
- `./gradlew build`(H2 + Checkstyle) 통과.

## 남은 제한

- `observation` 방식은 팀 결정 대기. 고정 문장이라 AI의 `sessionEvidence` 문장이 단조로울 수 있다.
