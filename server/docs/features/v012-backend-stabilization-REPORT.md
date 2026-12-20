# Backend 기능 결과 리포트

## 기본 정보

- 기능명: v0.1.2 Backend 정합성·실배포 안정화
- 기능 ID: BE-V012-STABILIZATION
- 작성자: 박진욱
- 작성일: 2026-12-20
- 관련 기획서: `v012-backend-stabilization-PLAN.md`
- 관련 Issue: #681 · PR: (dev 대상 PR)
- 관련 Branch: `fix/v012-backend-stabilization` (`origin/dev` `90b7ba4f` 기준)

## 구현 결과

- 구현한 API:
  - `GET /api/v1/sessions/{id}`·`GET /api/v1/sessions`에 `goals`·`goalVersion`을 추가했다.
  - `426 APP_UPDATE_REQUIRED` 필터를 추가했다.
  - `POST /sessions/{id}/end`는 실행 기기가 비활성이면 같은 사용자의 다른 Desktop에서도 종료할 수 있다.
- 구현한 Entity·DB 변경: 없음(마이그레이션 없음). `LearningSessionRepository`에 정리용 조건부 UPDATE 4종을 추가했다.
- 구현한 예외 처리:
  - 426 응답에 `details.minimumAppVersion`을 넣는다.
  - 질문 답변이 500자를 넘으면 400을 돌려준다.
  - 목표 AI 호출은 18초 deadline이고, 초과 시 TIMEOUT(재시도 가능)으로 처리한다.
- 기획과 달라진 내용:
  - 24시간 방치 기준은 `updated_at` 대신 마지막 활동 시각으로 계산한다(컬럼이 없음).
  - 정리 사유는 `HEARTBEAT_TIMEOUT`을 그대로 쓴다.
  - 목표가 FK로 참조하는 질문 세션은 삭제하지 않는다.
  - `GET /sessions` 목록에도 `goals`가 붙는다.
- 구현하지 못한 내용:
  - PR #674 머지와 EC2 `.env`·systemd 확인은 운영 작업이라 이번 Branch에서 하지 않았다.
  - 재동의 정책은 팀 논의 대상이다.
  - 조회 경로의 `FOR UPDATE` 제거와 60/min 버킷 분리는 잠금 순서 검토가 필요해 보류했다.

## 변경 파일

| 파일 경로 | 변경 내용 |
| --- | --- |
| `analysis/service/AnalysisRunStore.java` | `Prepared.goalId`·`goalSnapshot`을 `verifiedGoals[0]` 기준으로 채움 |
| `analysis/service/AnalysisAiClient.java` | HTTP/1.1 고정 |
| `session/service/SessionQueryService.java` | `Detail`에 `goals`·`goalVersion` |
| `session/service/SessionHeartbeatCleanup.java` | 비-RUNNING 24h 방치 정리 |
| `session/service/SessionCommandService.java` | 실행 기기 비활성 시 다른 Desktop 종료 허용 |
| `session/persistence/LearningSessionRepository.java` | 정리 후보 조회·조건부 ABANDONED UPDATE |
| `auth/service/TokenLifecycleService.java` | 기기 해제·계정 삭제 시 세션 정리, 복습 근거 즉시 삭제 |
| `auth/service/AuthRateLimiter.java` | IP 600/10분, IP당 설치 128 |
| `common/api/ApiErrorCode.java`, `common/api/AppVersionFilter.java` | 426 최소 앱 버전 |
| `goal/service/GoalAiClient.java`, `GoalService.java`, `GoalClarificationService.java` | 18초 deadline, 재시도 1회, 호스트 fail-fast, 답변 500자 |
| `user/service/DeletedAccountPurge.java` | 파기 시 기기 이름 익명화 |
| `common/retention/ExpiredRecordCleanup.java` | 만료 멱등 기록·질문 세션 배치 삭제 |
| `application.properties`, `docker-compose.yml`, `.env.example` | 영어 100자 기본 `true`, 최소 버전 설정, grace 45s |
| `scripts/deploy_ec2.sh`, `.github/workflows/deploy-ec2.yml`, `backend-ci.yml` | main 전용 배포, readiness, 백업 35일, CI main·테스트 추가 |
| `docs/API_CONTRACT.md` | 위 계약과 `LINK_007`, `DELETE /pairing-codes/{id}` 반영 |

## API 테스트

- [x] 정상 Request (목표 교체 후 분석, 세션 상세 goals, 다른 Desktop 종료)
- [x] 필수값 누락 (버전 헤더 없음 통과)
- [x] 잘못된 형식 (버전 형식 오류 통과, 설정값 오류 시작 실패, 501자 답변)
- [x] 인증 실패 (토큰 없는 구버전 refresh는 426)
- [x] 권한 부족 (실행 기기가 활성이면 다른 기기 종료 404)
- [ ] 데이터 없음
- [x] 중복 요청 (재시도 가능·불가 구분, 재시도 최대 1회)
- [ ] Client·AI 연동 (실 AI·Desktop 연동은 배포 후 확인)

## 데이터 테스트

- [x] 저장
- [x] 조회
- [x] 수정 (ABANDONED 전환, 기기 이름 익명화)
- [x] 삭제 또는 비활성화 (복습 근거 즉시 삭제, 만료 행 배치 삭제)
- [x] 트랜잭션·무결성 (사용자 잠금 후 조건부 UPDATE, `SKIP LOCKED` 배치)

## 테스트 환경

- Java: OpenJDK 25.0.2
- Spring Boot: 프로젝트 `build.gradle` 기준
- 데이터베이스: H2(테스트 프로파일). PostgreSQL 전용 테스트는 CI에서 확인한다.
- 테스트 일시: 2026-12-20
- 테스트 방법: `cd server && ./gradlew build --no-daemon`. checkstyle 포함 BUILD SUCCESSFUL, 테스트 655건 통과(일부 skipped).

## 오류 기록

- 관련 `*-ERROR.md`: `v012-backend-stabilization-ERROR.md`
- 해결된 오류: V012-BE-001~003
- 남은 오류: 없음. 다만 아래 제한사항을 확인해야 한다.

## 성능 및 제한사항

- API 응답 시간: 목표 AI 최악 약 37초(18+1+18)로 nginx 60초 안이다.
- DB 쿼리 확인:
  - `GET /sessions` 목록은 세션마다 `session_goals` 조회가 1회 늘어난다(최대 100회).
  - 비-RUNNING 정리 후보 조회는 10초마다 실행된다.
- 동시 요청 확인: 정리 작업은 사용자 행 `SKIP LOCKED`와 조건부 UPDATE로 재개·heartbeat와의 경합을 막는다.
- 외부 연동 제한: 18초 timeout 자체는 느려서 테스트하지 않았다. PostgreSQL에서 `FOR UPDATE SKIP LOCKED` 삭제 배치는 CI에서 확인이 필요하다.

## 문서 갱신 확인

- [x] `CONTEXT.md` 갱신
- [x] `NEXT_TASK.md` 갱신
- [x] `DECISION_RECORD.md` 갱신 필요 여부 확인
- [x] API 계약 문서 갱신
- [ ] PR에 이 리포트 연결
