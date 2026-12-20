# Backend 기능 기획서

## 기본 정보

- 기능명: v0.1.2 Backend 정합성·실배포 안정화
- 기능 ID: BE-V012-STABILIZATION
- 작성자: 박진욱
- 작성일: 2026-12-20
- 우선순위: MVP - 핵심
- 관련 Issue: (생성 후 기입)
- 예정 Branch: `fix/v012-backend-stabilization` (Issue 번호 확정 후 이름 변경)
- 관련 Client·AI 문서: 루트 `docs/APP_VERSION_CHECK.md`, `docs/API_CONTRACT.md`, `docs/DATA_PRIVACY.md`, AI `relevance_contract.py`

## 기능 목적

- 해결할 문제: `v0.1.1` 실배포 감사에서 나온 계약 불일치(목표 교체 후 분석 422, AI 클라이언트 HTTP/2, 계정 잠김)와 운영 위험(배포 롤백, 레이트 리밋, 타임아웃, 보존 기간)을 해소한다.
- Backend가 담당할 역할: FE·Extension·AI와 확정한 v0.1.2 계약에 맞춰 서버 동작·설정·배포 스크립트를 정렬한다.

## 작업 범위

| 구분 | 항목 | 변경 |
| --- | --- | --- |
| P0 | 배포 트리거 | `deploy-ec2.yml` push는 `main` 전용, `dev`는 CI만, 수동 배포는 `workflow_dispatch` |
| P0 | 영어 100자 목표 | `FOCUSON_ENGLISH_GOALS_100_ENABLED` 코드·compose·예시 기본값 `true` |
| P0 | 목표 교체 후 분석 | `AnalysisRunStore.prepare()`가 `verifiedGoals[0]` 기준으로 `goalId`·`goalSnapshot`을 채움 |
| P0 | 세션 상세 | `GET /api/v1/sessions/{id}`에 `goals`, `goalVersion` 추가 |
| P0 | AI 분석 HTTP 버전 | `AnalysisAiClient` HTTP/1.1 고정 |
| P0 | 계정 잠김 | 기기 해제·계정 삭제 시 활성 세션 `ABANDONED`, 비-RUNNING 24h 방치 정리, 해제된 runner 기기 세션의 다른 Desktop 종료 허용 |
| P1 | 레이트 리밋 | 페어링 IP당 설치 32→128, google·refresh·pairing IP 300→600/10분 |
| P1 | 최소 앱 버전 | `426 APP_UPDATE_REQUIRED` 필터 (`docs/APP_VERSION_CHECK.md`) |
| P1 | 목표 AI 타임아웃 | 호출당 18초 deadline(본문 포함), 프로필 재시도 최대 1회, 호스트 검증 생성자 fail-fast |
| P1 | 질문 답변 길이 | 1000→500자 |
| P2 | 개인정보 | 계정 파기 시 `user_devices.display_name` 제거, `idempotency_records`·`goal_clarification_sessions` TTL 정리 배치, DB 백업 35일 경과 삭제 |
| P2 | 배포·CI | `stop_grace_period` 45s, 헬스 체크 `/actuator/health/readiness`, Backend CI `main` 트리거·PostgreSQL 테스트 대상 추가 |

## 범위 밖 (별도 논의·Issue)

- PR #674(`dev → main`) 머지, EC2 `.env`·`focuson-ai` systemd(`--http h11`) 확인: 운영 작업이라 담당자 확인 후 진행한다.
- 재동의 정책(`consentVersion` 강제 여부와 오류 코드): 팀 논의 후 결정한다.
- `/observation-context`, `/interventions` 조회 전용 60/min 버킷 분리.

## 예외 처리

| 상황 | HTTP 상태 | 오류 코드 | 처리 방법 |
| --- | --- | --- | --- |
| Desktop 버전이 최소 버전 미만 | 426 | `APP_UPDATE_REQUIRED` | `details.minimumAppVersion` 반환, 헤더 없음·형식 오류·다중 헤더는 통과 |
| 질문·답변 500자 초과 | 400 | 기존 검증 오류 코드 | AI 호출 전 차단 |
| 목표 AI 18초 초과 | 503 | 기존 AI 오류 코드 | 재시도 상한 내에서만 재시도 |

## 연동 범위

- Desktop: `X-FocusOn-App-Version` 헤더, 426 처리, 409 복구 시 `GET /sessions/{id}`의 `goals`·`goalVersion` 사용
- Chrome Extension: 버전 헤더가 없으므로 426 대상이 아님, 레이트 리밋 상향 영향
- AI: 분석 요청 `goalSnapshot`·`goalId` 일치, 질문 500자, 502/503 `retryable`
- 영향받는 API·Entity: `learning_sessions`, `session_goals`, `user_devices`, `idempotency_records`, `goal_clarification_sessions`, `learning_review_evidences`

## 완료 조건

- [ ] API 계약을 공유했다.
- [ ] 정상·실패 응답을 구현했다.
- [ ] 데이터 저장·조회가 동작한다.
- [ ] 테스트를 작성했다.
- [ ] `*-ERROR.md`를 갱신했다.
- [ ] `*-REPORT.md`를 작성했다.
- [ ] `CONTEXT.md`, `NEXT_TASK.md`를 갱신했다.
