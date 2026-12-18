# Desktop 기능 기획서

## 기본 정보

- 기능명: Electron 인앱 자동 업데이트 및 GitHub Actions 태그(`v*`) 릴리스 CI/CD
- 기능 ID: AUTO-UPDATE
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 작성자: 허재원 (`ja2x0n`)
- 작성일: 2026-12-09
- 우선순위: MVP - 핵심
- 관련 Issue: #579
- 예정 Branch: `feat/579-desktop-auto-update-release-ci`
- 관련 Notion·Figma: 출시 로드맵 6-2단계 (새 태그 버전 릴리스 시 인앱 모달 안내 → 다운로드 → 자동 설치·재시작)

## 기능 목적

- 사용자의 문제: 새 버전 DMG를 배포해도 사용자가 GitHub Releases를 직접 열어 수동으로 내려받고 덮어쓰지 않으면 구 버전에 머문다.
- Desktop에서 제공할 가치: `v*` 태그 푸시 시 GitHub Releases에 `dmg`·`zip`·`latest-mac.yml`을 자동 업로드하고, 앱 실행 후 5초·4시간 주기로 새 릴리스를 감지해 인앱 모달에서 다운로드·진행률 확인·자동 설치 및 재시작까지 한 번에 끝낸다.

## 사용자 흐름

1. 패키징된 FocusOn 앱을 켜면 5초 뒤(이후 4시간마다) 백그라운드에서 GitHub Releases의 `latest-mac.yml`을 확인한다.
2. 현재 버전보다 높은 새 릴리스가 있으면(`/floating` 제외) 메인 창 위에 모달이 열려 `v현재 → v최신` 버전과 `지금 업데이트`·`나중에` 버튼을 보여 준다.
3. 사용자가 `지금 업데이트`를 누르면 다운로드 진행률(`0%`~`100%`)을 실시간 표시하며, 다운로드 완료(`DOWNLOADED`) 약 0.8초 뒤 자동으로 앱을 닫고(`isQuitting = true`) 새 버전을 설치·재시작한다(`지금 다시 시작` 버튼으로 즉시 실행도 가능).
4. `나중에` 또는 `Esc`로 닫으면 같은 버전에 대해서는 같은 실행 세션에서 다시 띄우지 않고, 더 높은 버전이 나오면 다시 안내한다.

## Desktop 상세 동작

- 진입 조건: `app.isPackaged === true`인 Desktop 메인 창(`/`~`/settings/` 등 일반 경로). 개발 실행(`dev:electron`)에서는 업데이트 확인을 실행하지 않는다.
- 제외 화면: `/floating` 플로팅 오버레이 창에서는 `usePathname()?.startsWith('/floating')` 가드로 IPC 구독과 모달 표시를 건너뛴다.
- 정상 동작:
  - Main의 `AppUpdaterController`가 `electron-updater`의 `autoUpdater`(`autoDownload = false`, `autoInstallOnAppQuit = false`, `logger = null`)를 감싸 `IDLE → CHECKING → AVAILABLE → DOWNLOADING → DOWNLOADED` 상태를 관리하고 `app:update:state-changed`로 Push한다.
  - `downloadUpdate`는 이미 다운로드 중·완료 상태일 때 중복 요청을 막고, `download-progress` 퍼센트는 `0~100` 정수로 보정한다.
  - `installUpdate`는 `electron-updater`가 창을 닫기 전에 `prepareForQuit()`로 `isQuitting = true`를 설정해 `window.on('close')`의 숨김 가드에 막히지 않고 `quitAndInstall(false, true)`로 정상 재시작한다.
- CI/CD: `.github/workflows/desktop-release.yml`이 `v*` 태그 푸시(또는 수동 `workflow_dispatch`) 시 `package.json` 버전 동기화 · `test:electron` · `tsc` · `lint` · Xcode 버전별 아이콘 폴백(`icon.png`) · `write-build-config.cjs` · 서명/공증(시크릿 존재 시) · `electron-builder --mac --publish`를 실행한다.

## macOS 권한 및 시스템 기능

- 필요한 권한: 추가 macOS 개인정보 권한 없음(GitHub Releases HTTPS 다운로드).
- 주의사항: macOS에서 실제 인앱 자동 업데이트(`Squirrel.Mac`)는 Developer ID 서명·공증된 `.zip` 릴리스에서 완전히 동작한다. 서명 시크릿이 없으면 드라이런(`publish=false`)만 경고(`::warning::`)와 함께 임시 서명(`-`) 빌드로 진행하고, 공개 릴리스(태그 푸시·`publish=true`)는 서명·공증 시크릿이 하나라도 비면 실패한다. 태그 커밋은 `origin/main`·`origin/dev`에 있어야 한다([#636](https://github.com/What-a-move/FocusOn/issues/636)).

## 화면 및 사용자 경험

- 화면 위치: `app/layout.tsx` 전역 마운트 (`shared/ui/UpdateModal.tsx`, `/floating` 제외)
- 주요 컴포넌트: `<dialog className="fo-update-dialog">`, 포키 일러스트(`poki-celebrate.png` · `poki-thinking.png` · `poki-worried.png`), 버전 칩(`.fo-update-version`), 진행률 바(`role="progressbar"`), `.fo-button` 액션 버튼
- 상태별 UI:
  - `AVAILABLE`: 축하 포키 + `새 버전이 나왔어요` + `나중에` / `지금 업데이트`
  - `DOWNLOADING`: 고민 포키 + `업데이트를 받고 있어요` + `%` 진행률 + 비활성 `다운로드 중...` (`Esc` 닫기 차단)
  - `DOWNLOADED`: 축하 포키 + `업데이트 준비가 끝났어요` + `100%` + `지금 다시 시작` (`Esc` 닫기 차단)
  - `ERROR`: 걱정 포키 + `업데이트를 완료하지 못했어요` + `--fo-danger` 오류 사유 + `나중에` / `다시 시도`

## 데이터 및 IPC/API

- Renderer API: `shared/api/update-api.ts` → `window.focusOn.updates` (`electron/shared/update-contract.cts`의 타입만 참조)
- IPC Channel: `app:update:get-state`, `app:update:check`, `app:update:download`, `app:update:install`, `app:update:dismiss`, `app:update:state-changed`
- Preload Guard: `parseUpdateSnapshot()`으로 수신 Payload를 필드 단위로 검증하고, `Register` 측은 `args.length === 0 && isTrustedAuthSender(...)`로 Main 창 발신만 허용한다.

## 예외 처리

| 상황 | 사용자에게 보여줄 내용 | Desktop 처리 |
| --- | --- | --- |
| 백그라운드 업데이트 확인 실패(오프라인 등) | 모달 띄우지 않음 | `WARN` 안전 로그(`UPDATE_CHECK_FAILED`) 후 `IDLE`로 조용히 복귀 |
| 수동 확인 실패 | `'지금 새 버전을 확인하지 못했어요. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.'` | `ERROR`(`UPDATE_CHECK_FAILED`), `다시 시도` 제공 |
| 다운로드 실패 | `'업데이트 파일을 내려받지 못했어요. 잠시 뒤 다시 시도해 주세요.'` | `ERROR`(`UPDATE_DOWNLOAD_FAILED`), `다시 시도` → `downloadUpdate()` |
| 재시작/설치 실패 | `'새 버전을 적용하지 못했어요. 다시 시도하거나 새 버전을 직접 열어 주세요.'` | `ERROR`(`UPDATE_INSTALL_FAILED`), `다시 시도` → `installUpdate()` |

## 보안·개인정보

- 카메라·화면 원본 저장 여부: 해당 없음.
- 로그·전송 안전: `autoUpdater.logger = null`로 설정해 다운로드 경로·URL·토큰이 로그에 남지 않게 막고, `logger.ts`에는 `component: 'updater'`, `code` 등 허용 필드만 기록한다.
- IPC 검증: `electron/shared/update-contract.cts`의 `parseUpdateSnapshot`으로 상태·버전·`0..100` 퍼센트·허용 오류 코드만 통과시킨다.

## 완료 조건

- [x] 기획 내용 확인
- [x] `electron-builder.yml`(`dmg` + `zip` arm64, GitHub `publish`) 및 `.github/workflows/desktop-release.yml` 작성·YAML 검증
- [x] Main `AppUpdaterController`·`update-ipc.cts`·Preload·Renderer `UpdateModal`(`/floating` 제외) 구현
- [x] 단위 테스트(`app-updater.test.cjs` + `preload-settings.test.cjs`)·`tsc --noEmit`·`lint`·`build` 통과
- [x] `AVAILABLE`·`DOWNLOADING`·`DOWNLOADED`·`ERROR` 라이트·다크 `1280×800`·`1000×700` 캡처 및 `/floating` 미표시 확인
- [x] `auto-update-REPORT.md` 작성
