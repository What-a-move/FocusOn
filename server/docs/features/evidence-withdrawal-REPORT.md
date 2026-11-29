# 결과 리포트 — 동의 철회 시 학습 근거 즉시 삭제 (#415)

## 변경 요약

- `LearningEvidenceConsentListener`: `RequiredConsentWithdrawal`을 같은 transaction(MANDATORY)에서 받아 사용자의 모든 세션 근거 삭제.
- `LearningReviewEvidenceRepository.deleteByUserId`.
- 리뷰 반영: 같은 transaction에서 사용자의 QUEUED·GENERATING 학습 정리를 `INSUFFICIENT_DATA`(`CONSENT_WITHDRAWN`)로 닫는다. 철회 전에 근거를 읽어 간 진행 중 시도는 완료 시 GENERATING 확인에 걸려 READY를 저장하지 못한다.
- `docs/DATA_PRIVACY.md` 보관 기간 표에 철회 즉시 삭제 추가. API 변경 없음.

## 테스트

- `AnalysisApiTests.withdrawalDeletesStoredEvidenceImmediately`(약관·개인정보·화면 분석 3종): 철회 사용자 근거 0건, 다른 사용자 근거 보존.
- `SessionEndTests.withdrawalDuringAiCallPreventsReady`: AI 호출 중 철회 → INSUFFICIENT_DATA, 근거 0건.
- 기존 `regrantDoesNotAllowEvidenceFromBeforeWithdrawal` 통과(재동의 후 새 근거만 저장).

## 남은 제한

- 이미 만든 학습 정리는 지우지 않는다. 노트까지 지울지는 팀 결정이 필요하면 별도 이슈로 한다.
