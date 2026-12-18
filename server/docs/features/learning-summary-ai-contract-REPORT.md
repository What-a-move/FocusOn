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

- 후속 변경은 AI #414의 선택 `observation`에 맞춰 근거 항목을 `{concept}`로 보낸다. 이 변경을 배포하기 전에 AI가 해당 요청을 받는지 확인한다.

## 개념 이름 전송 후속 검증

- 격리 HTTP 테스트에서 근거마다 `concept` 하나만 전송하는지 확인했다. 근거 부족, 합성 AI 응답에 따른 READY, 호출 진행 중 철회 시 READY 차단도 통과했다.
- 전체 Gradle 빌드·Checkstyle 통과. H2 테스트 563건 통과, 18건 생략, 실패 0건.
- 실제 AI 배포와 앱 연동 확인은 남아 있다.
