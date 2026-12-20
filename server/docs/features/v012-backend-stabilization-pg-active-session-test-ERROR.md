# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: v012-backend-stabilization
- 발생 일시: 2026-12-20 (CI)
- 작성자: 박진욱 (Claude 수정)
- 심각도: 낮음 (테스트 코드 결함, 운영 코드 영향 없음)
- 상태: 해결 (PostgreSQL CI 재실행 결과 확인 필요)
- 관련 Issue·PR: #681 · PR #682

## 오류 제목

- PostgreSQL CI에서 세션 정리 테스트 2건이 활성 세션 유일 인덱스 위반으로 실패

## 실행 환경

- 운영체제: GitHub Actions ubuntu
- Java: 25
- Spring Boot: 프로젝트 기본
- 데이터베이스: PostgreSQL (CI job `PostgreSQL nickname concurrency`)
- 실행 프로파일: 테스트
- Client·AI 연결 상태: 해당 없음

## API 정보

- Method: DELETE
- Endpoint: `/api/v1/devices/{id}`, `/api/v1/users/me`
- 요청 조건: 테스트 준비 단계(세션 생성)에서 실패해 API 호출 전 중단
- 응답 상태 코드: -

## 재현 방법

1. PostgreSQL로 `./gradlew test --tests '*TokenLifecycleApiTests'` 실행
2. `revokingDeviceAbandonsOnlyItsActiveSession`, `deleteAccountAbandonsActiveSessionsAndDeletesEvidenceImmediately` 실행
3. `startSession` 도우미에서 같은 사용자에게 두 번째 활성 세션을 만들 때 실패

## 기대 결과

- 두 테스트 통과

## 실제 결과

- `DataIntegrityViolationException` (`TokenLifecycleApiTests.java:549`, 원인 `PSQLException`). 436건 중 2건 실패

## 오류 메시지·로그

```text
TokenLifecycleApiTests > revokingDeviceAbandonsOnlyItsActiveSession() FAILED
    org.springframework.dao.DataIntegrityViolationException at TokenLifecycleApiTests.java:549
TokenLifecycleApiTests > deleteAccountAbandonsActiveSessionsAndDeletesEvidenceImmediately() FAILED
    org.springframework.dao.DataIntegrityViolationException at TokenLifecycleApiTests.java:549
```

## 원인 및 해결

- 확인한 원인: `V8__create_learning_sessions.sql:30`의 부분 유일 인덱스 `uq_learning_sessions_active_user`가 사용자당 활성 상태(RUNNING·PAUSED·AUTO_PAUSED·AWAITING_END_CONFIRMATION·ENDING) 세션을 1개만 허용한다. 같은 Google subject로 로그인한 테스트 기기들은 같은 사용자라, 활성 세션을 여러 개 만들거나 활성 세션 뒤에 종료 세션을 만들면(생성 직후 상태가 활성) 위반한다. H2 테스트 DB는 이 부분 인덱스가 없어 로컬 전체 빌드에서는 통과했다.
- 추정: -
- 해결 방법: 종료 세션을 먼저 만들고 활성 세션은 사용자당 1개만 두도록 테스트를 다시 구성했다. 기기 해제 테스트는 해제 대상 기기의 활성 세션 정리와, 다른 기기 해제 시 호출자 세션 유지를 두 단계로 나눠 확인한다.
- 변경 파일: `server/src/test/java/com/capstone/backend/auth/TokenLifecycleApiTests.java`

## 확인 결과

- [x] `./gradlew test --tests '*TokenLifecycleApiTests' checkstyleTest --no-daemon` (H2) 통과
- [ ] PostgreSQL 재실행: 못 함(로컬 PG 없음) → PR #682 CI 재실행 결과로 확인
- [ ] 정상 입력·잘못된 입력: 해당 없음
- [ ] 인증·인가: 해당 없음
- [ ] DB 저장·조회: 해당 없음

## 재발 방지 및 남은 작업

- 세션 상태를 직접 만드는 테스트는 PostgreSQL CI 대상에 넣어 부분 인덱스를 검증한다(이번 PR에서 `TokenLifecycleApiTests`가 이미 대상).
- H2와 PostgreSQL의 부분 인덱스 차이는 남아 있다. 별도 가드는 추가하지 않았다.
