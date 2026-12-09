# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: 없음
- 오류 식별명: main-window-render-process-gone
- 기능명: main-window lifecycle
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-09 (서비스 감사 Desktop 항목 6 / 로드맵 4단계)
- 작성자: 허재원(Agent 보조)
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: #567

## 오류 제목

- 메인 창 `webContents`에 `render-process-gone` 복구가 없어 Renderer 비정상 종료 후 앱 창이 영구 빈 화면으로 남음.

## 실행 환경

- Desktop `origin/dev` (`116eb737`)
- Electron `44.1.0` (`apps/desktop/electron/main/index.cts`)

## 재현 방법

1. 메인 창을 연 상태에서 Renderer 프로세스가 `crashed` 또는 `oom` 등으로 종료된다.
2. 사용자가 창을 닫고(`close` 시 `hide()` 처리) 트레이·Dock에서 다시 연다.

## 기대 결과

- 메인 창이 자동으로 현재 페이지를 다시 불러오며(URL이 없으면 홈으로 복구), 짧은 시간 반복 크래시 시 무한 루프를 멈추고 오류 로그를 남긴다.

## 실제 결과

- `floatingWindow`에만 `render-process-gone` 핸들러가 있고 `mainWindow`에는 없어 크래시 뒤 빈 화면으로 남고, `window.hide()` 동작 때문에 창을 닫았다가 다시 열어도 복구되지 않았다.

## 원인 및 해결

- 추정 원인: 없음.
- 실제 원인: `createMainWindow()`에 `render-process-gone` 리스너가 등록되지 않았다.
- 해결 방법:
  - 순수 DI 모듈 `electron/main/main-window-recovery.cts`를 추가해 `clean-exit`·종료 중·파괴된 창은 무시하고, 30초 내 최대 3회까지 `reload()`(URL 부재·`reload()` 예외 시 `loadURL(rendererUrl)`)로 복구하며, `did-finish-load`에서 횟수를 초기화하도록 구현했다.
  - `index.cts` `createMainWindow()`에서 `render-process-gone`·`did-finish-load`를 연결하고, `logger.cts` 허용 이벤트(`state.transition`)로 `RENDERER_RELOAD`·`RENDERER_CRASH_LOOP`를 기록한다.
- 변경 파일: `apps/desktop/electron/main/main-window-recovery.cts`, `apps/desktop/electron/main/index.cts`, `apps/desktop/tests/electron/main-window-recovery.test.cjs`

## 확인 결과

- [x] 단위 테스트 5개 케이스(`crashed`/`oom` 재로드, `about:blank`·예외 시 홈 복구, `clean-exit`/종료/파괴 무시, 30초 3회 초과 루프 차단, `did-finish-load` 초기화) 통과
- [ ] 패키지 앱에서 실제 Renderer 크래시 시 창 복구 확인 (선택 QA)

## 재발 방지 및 남은 작업

- `BrowserWindow`를 `hide()`로 재사용할 때는 `render-process-gone`·`did-finish-load` 복구 정책을 함께 둔다.
