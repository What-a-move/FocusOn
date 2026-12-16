# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 학습 정리·동의 철회
- 발생 일시: 2026-11-29 (수정 커밋 03120e2d)
- 작성자: Backend
- 심각도: 높음(철회한 동의의 근거로 학습 정리가 저장될 수 있음)
- 상태: 해결
- 관련 Issue·PR: Issue #415, PR #422

## 오류 제목

- 동의 철회 시 진행 중인 학습 정리 시도가 철회 전에 읽은 근거로 READY를 저장할 수 있음

## 실행 환경

- 운영체제: -
- Java: 25
- Spring Boot: 4.1.1
- 데이터베이스: PostgreSQL 17(격리 실행) 및 테스트용 H2
- 실행 프로파일: -
- Client·AI 연결 상태: 합성 AI 응답으로 검증, 실제 AI 연동 -

## API 정보

- Method: -
- Endpoint: -
- 요청 조건: -
- 응답 상태 코드: -

## 재현 방법

1. 세션을 끝내고 학습 근거 2개 이상이 있는 상태로 학습 정리 worker를 실행한다.
2. AI 호출 도중 PUT /api/v1/users/me/consents/SCREEN_ANALYSIS로 isGranted=false 철회를 보낸다.
3. AI가 응답을 돌려준 뒤 학습 정리 상태를 확인한다.
회귀 테스트: SessionEndTests.withdrawalDuringAiCallPreventsReady

## 기대 결과

- 철회 뒤에는 그 시도가 READY를 저장하지 못하고 근거도 지워진다.

## 실제 결과

- 철회 transaction이 진행 중인 QUEUED·GENERATING 정리를 닫지 않아, 철회 전에 근거를 읽어 간 시도가 READY를 저장할 수 있었다(PR 리뷰 CodeRabbit 지적, 수정 커밋 설명 기준).

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: LearningEvidenceConsentListener가 근거만 삭제하고 끝나지 않은 학습 정리 행을 닫지 않았다.
- 해결 방법: 철회 transaction에서 사용자의 QUEUED·GENERATING 정리를 INSUFFICIENT_DATA(errorCode CONSENT_WITHDRAWN)로 바꾸는 LearningSummaryRepository.closeOpenForUser를 추가했다. 진행 중인 시도는 완료 시 GENERATING 상태를 다시 확인한다.
- 변경 파일: server/src/main/java/com/capstone/backend/report/persistence/LearningSummaryRepository.java, server/src/main/java/com/capstone/backend/report/service/LearningEvidenceConsentListener.java, server/src/test/java/com/capstone/backend/session/SessionEndTests.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 회귀 테스트가 철회 후 INSUFFICIENT_DATA와 학습 근거 0건을 검사한다. 당시 실행 결과 수치는 확인하지 못했다.

## 재발 방지 및 남은 작업

- 후속으로 #449에서 AI 요청 제출 직전에도 동의를 다시 확인한다(learning-summary-dispatch-consent-ERROR.md).
