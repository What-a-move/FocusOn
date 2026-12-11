# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: 없음
- 오류 식별명: sidebar-logout-error-handling
- 기능명: settings / sidebar auth
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-09 (전 기능 코드·계약 점검)
- 작성자: 허재원(Agent 보조)
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #567

## 오류 제목

- 설정·기록·노트 하위 화면의 사이드바 로그아웃이 서버 로그아웃 실패 결과를 무시하고 홈(`/`)으로 이동함.

## 실행 환경

- Desktop `origin/dev` (`116eb737`)
- 관련 파일: `apps/desktop/shared/ui/SettingsShell.tsx`

## 재현 방법

1. 오프라인 또는 서버 503 상태에서 `/settings/`, `/records/`, `/notes/` 화면 왼쪽 사이드바의 `로그아웃` 버튼을 누른다.

## 기대 결과

- `AccountPanels.tsx`와 동일하게 로그아웃 실패 시 현재 화면을 유지하고 빨간 오류 토스트(`로그아웃하지 못했어요. ...`)를 표시한다.

## 실제 결과

- `SettingsShell.tsx`의 `logout()`이 `await auth.logout()` 반환값을 검사하지 않고 무조건 `router.replace('/')`를 호출해, 로그인이 남아 있는 상태에서 오류 안내 없이 로그인된 홈 대시보드로 이동했다.

## 원인 및 해결

- 추정 원인: 없음.
- 실제 원인: `SettingsShell.tsx:35-37`이 `auth.logout()`의 `{ success: false, error }` 결과를 확인하지 않았다.
- 해결 방법: `result.success`가 `false`이면 `router.replace('/')`를 실행하지 않고 `SettingsShell`이 렌더링하는 `ToastView`로 `failText(result.error.code, '로그아웃하지')` 오류 토스트를 띄우도록 수정했다.
- 변경 파일: `apps/desktop/shared/ui/SettingsShell.tsx`

## 확인 결과

- [x] TypeScript 타입 검사·ESLint·Next 정적 빌드 통과
- [ ] 오프라인 상태에서 기록/설정 화면 사이드바 로그아웃 클릭 시 토스트 표시 확인 (7단계 통합 QA 이관)

## 재발 방지 및 남은 작업

- 모든 `IpcResult` 호출부는 `result.success`를 확인한 뒤 화면 전환한다.
