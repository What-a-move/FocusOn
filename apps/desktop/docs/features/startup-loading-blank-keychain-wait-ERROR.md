# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: STARTUP-LOADING-001
- 오류 식별명: blank-window-keychain-wait
- 기능명: 앱 시작 로딩
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-15
- 작성자: 개발 검토/QA
- 심각도: 낮음(P3)
- 상태: 해결
- 관련 Issue·PR: perf/desktop-loading-ux

## 오류 제목

앱을 처음 켜면 창은 이미 보이는데 로그인 확인이 끝날 때까지 아무것도 없는 흰 화면이 이어짐.

## 실행 환경

- macOS arm64, Electron 44.1.0, 임시 서명한 QA 앱(Keychain 항목을 처음 읽는 새 서명).
- 실제 Google 계정·서버 사용. 암호·토큰은 읽지 않음.

## 재현 방법

1. 이전과 다른 서명의 FocusOn QA 앱을 절대 경로로 실행한다.
2. macOS Keychain 접근 승인 창이 뜨면 승인하지 않고 둔다.
3. 앱 창을 캡처한다.

## 기대 결과

기다리는 동안 앱이 멈춘 게 아니라는 표시가 보인다.

## 실제 결과

로고 화면(1.8초)이 끝난 뒤 `auth.getSession()` 응답이 없어 `fo-loading` 빈 화면만 20초 넘게 보였다. 승인하자 홈이 바로 떴다.

## 오류 메시지

```text
없음(오류 아님). 화면이 비어 있을 뿐이다.
```

## 원인 및 해결

- 추정 원인: 첫 렌더 전 지연(창이 늦게 뜸).
- 실제 원인: 창은 `ready-to-show`로 이미 보였고 Renderer도 동작했다. Main이 Keychain 승인을 기다려 `auth.getSession()`이 끝나지 않았고, Renderer는 그동안 `view === 'loading'`을 빈 `<main>`으로 그렸다. 가짜 IPC에서 `getSession`을 멈추면 로고 화면 뒤 빈 화면이 같은 모양으로 재현된다.
- 해결: 빈 화면 대신 `StartupWait`가 250ms를 넘길 때만 갈색 점 세 개를 보인다(`useSkeletonGate` 재사용). 빨리 끝나면 아무것도 그리지 않고, 로그인·Keychain 확인은 건드리지 않는다. 모션 줄이기에서는 돌지 않는다.
- 변경 파일: app/page.tsx, app/globals.css.
- 같은 날 QA 앱이 시작하자마자 `@napi-rs/keyring` 네이티브 바인딩 오류를 낸 것은 별개다. `npx electron-builder`가 패키지 관리자를 npm으로 인식해 선택 의존성(`keyring-darwin-arm64`)이 빠졌다. `pnpm exec electron-builder`로 다시 묶어 해결했다.

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다: 멈춘 `getSession`에서 250ms 뒤 점이 보이고, 3~240ms 응답에서는 점 0프레임.
- [x] 모션 줄이기: `animation-name: none`으로 정지, 라이브 영역 1개.
- [ ] 실제 Keychain 승인 대기 화면은 후보 앱을 새로 승인 대기시켜 보지 않았다.

## 재발 방지 및 남은 작업

QA 앱은 `pnpm exec electron-builder`로 만들고 `app.asar.unpacked/node_modules/@napi-rs/keyring-darwin-arm64`가 들어 있는지 확인한다.
