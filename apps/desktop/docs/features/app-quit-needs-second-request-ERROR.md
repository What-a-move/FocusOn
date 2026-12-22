# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: app-quit-needs-second-request
- 기능명: 앱 종료
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-22
- 작성자: Claude
- 심각도: 보통
- 상태: 수정함, 실제 앱 확인 전
- 관련 Issue·PR: #700

## 오류 제목

종료 요청 한 번으로 앱이 종료되지 않는다

## 실행 환경

- macOS 버전: -
- Mac 모델·칩: -
- Electron 버전: -
- Node.js·pnpm: -
- 화면 기록 권한: -
- 카메라 권한: -

## 재현 방법

1. PostHog 키 없이 만든 0.1.3 QA 앱을 켠다.
2. 프로세스에 종료를 요청한다(`NSRunningApplication.terminate`).
3. 10초 뒤 프로세스가 남아 있는지 본다.

## 기대 결과

- 한 번에 종료된다.

## 실제 결과

- 프로세스가 남아 있고, 두 번째 요청에 종료된다(2026-12-22 두 번 확인, 첫 번째는 `SIGTERM` 뒤 `terminate`).

## 오류 메시지

-

## 원인 및 해결

- 추정 원인: -
- 실제 원인: `will-quit`에서 `preventDefault` 뒤 `flushBeforeQuit`이 기다릴 것 없이 끝나면(PostHog 키 없음, 통계 꺼짐, 보낼 통계 없음) `app.quit()`이 아직 `will-quit` 처리 중에 불려 무시된다(`electron/main/index.cts`). 같은 구조의 최소 Electron 앱에서 즉시 끝나면 종료되지 않고, 300ms 뒤 끝나거나 `setImmediate`로 미루면 종료됐다.
- 해결 방법: `app.quit()`을 `setImmediate`로 미룬다.
- 변경 파일: `electron/main/index.cts`

## 확인 결과

- [x] 최소 Electron 앱에서 재현과 수정 확인.
- [ ] PostHog 키가 있는 릴리스 빌드: 못 함
- [ ] `⌘Q`로 종료: 못 함

## 재발 방지 및 남은 작업

- 코드에 이유를 주석으로 남겼다. 자동 테스트는 없다.
