# 결과 리포트 — 동의 철회 시 학습 근거 즉시 삭제 (#415)

## 변경 요약

- `LearningEvidenceConsentListener`: `RequiredConsentWithdrawal`을 같은 transaction(MANDATORY)에서 받아 사용자의 모든 세션 근거 삭제.
- `LearningReviewEvidenceRepository.deleteByUserId`.
- `docs/DATA_PRIVACY.md` 보관 기간 표에 철회 즉시 삭제 추가. API 변경 없음.

## 테스트

- `AnalysisApiTests.withdrawalDeletesStoredEvidenceImmediately`(약관·개인정보·화면 분석 3종): 철회 사용자 근거 0건, 다른 사용자 근거 보존.
- 기존 `regrantDoesNotAllowEvidenceFromBeforeWithdrawal` 통과(재동의 후 새 근거만 저장).

## 남은 제한

- 이미 만든 학습 정리는 지우지 않는다. 노트까지 지울지는 팀 결정이 필요하면 별도 이슈로 한다.
