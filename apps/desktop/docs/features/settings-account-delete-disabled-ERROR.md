# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: 없음
- 오류 식별명: account-delete-disabled
- 기능명: settings (account)
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-09 (서비스 감사 Desktop 항목 1 / 로드맵 4단계)
- 작성자: 허재원(Agent 보조)
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: #567

## 오류 제목

- 서버 `DELETE /api/v1/users/me` 구현 후에도 설정 › 계정 탭의 계정 삭제 버튼이 `준비 중` 비활성 상태로 남아 사용자가 앱에서 탈퇴할 수 없음.

## 실행 환경

- Desktop `origin/dev` (`116eb737`)
- 서버: `UserConfigurationController.delete` (`DELETE /api/v1/users/me`, `204 No Content`)

## 재현 방법

1. 설정 › 계정 탭(`apps/desktop/features/settings/AccountPanels.tsx`)을 연다.
2. 아래 카드의 `계정 삭제` 행을 확인한다.

## 기대 결과

- `계정 삭제` 버튼을 누르면 삭제 영향(모든 기기 로그아웃·닉네임 해제·학습 기록 24시간 뒤 삭제·동의 이력 3년 보관·같은 Google 계정 재로그인 시 새 계정)을 안내하는 확인 모달이 열리고, 확인 시 `DELETE /api/v1/users/me` 호출 후 Keychain을 비우고 로그인 화면(`/`)으로 이동한다.

## 실제 결과

- 옛 주석(`서버에 계정 삭제 API가 아직 없어 버튼을 막아 둔다`)과 `<span className="fo-tag">준비 중</span>`이 남고 버튼이 `disabled` 상태였으며, `auth:account:delete` IPC·Main·Preload 경로가 없었다.

## 원인 및 해결

- 추정 원인: 없음.
- 실제 원인: 결정 034(2026-11-02) 당시 서버 API가 없어 비활성화한 UI·IPC가 서버 구현 이후에도 연결되지 않은 채 남아 있었다.
- 해결 방법:
  - `auth-contract.cts`에 `AUTH_CHANNELS.deleteAccount`(`auth:account:delete`)와 `FocusOnApi['auth']['deleteAccount']` 추가.
  - `auth-api.cts`에 `DELETE /api/v1/users/me` 호출 추가(`204` 기대, Bearer만 전송).
  - `auth-service.cts`에 `deleteAccount()` 추가(`logout()`과 직렬화된 토큰 종료 공통 경로 사용, 만료 시 refresh 1회 재시도, 서버 장애 시 로그인 유지, 재로그인 오류 시 로컬만 정리하고 실패 반환).
  - `auth-ipc.cts`, `preload/index.cts`, `AccountPanels.tsx` 연결 및 `DECISION_RECORD.md`(결정 051)·`IPC_CONTRACT.md` 갱신.
- 변경 파일: `electron/shared/auth-contract.cts`, `electron/main/auth-api.cts`, `electron/main/auth-service.cts`, `electron/main/auth-ipc.cts`, `electron/preload/index.cts`, `features/settings/AccountPanels.tsx`, `docs/IPC_CONTRACT.md`, `docs/DECISION_RECORD.md`, `tests/electron/auth-service.test.cjs`, `tests/electron/preload-settings.test.cjs`

## 확인 결과

- [x] `auth-service.test.cjs`에서 204 성공·만료 refresh 재시도·503 실패 시 세션 유지·`AUTH_RELOGIN_REQUIRED` 거짓 성공 방지 4개 케이스 검증
- [x] `preload-settings.test.cjs`에서 `auth:account:delete` IPC 호출 검증
- [ ] 실제 계정 삭제 및 재로그인 시 새 계정 생성 여부는 7단계 통합 QA 또는 별도 테스트 계정에서 확인

## 재발 방지 및 남은 작업

- 서비스 감사 항목과 백엔드 API 완료 시점을 로드맵 체크리스트에서 함께 추적한다.
