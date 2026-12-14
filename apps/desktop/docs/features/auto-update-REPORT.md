# Desktop 기능 구현 보고서 — Electron 자동 업데이트 및 태그 릴리스 CI/CD

- 관련 Issue: [#579](https://github.com/What-a-move/FocusOn/issues/579)
- 작업 Branch: `feat/579-desktop-auto-update-release-ci` (스택 기준: PR [#578](https://github.com/What-a-move/FocusOn/pull/578) `refactor/572-desktop-split-main-settings`)
- 기획서: [auto-update-PLAN.md](file:///private/tmp/fo-auto-update/apps/desktop/docs/features/auto-update-PLAN.md)
- 결정 기록: `DECISION_RECORD.md` 결정 053

## 변경 요약

### 1. 패키징 및 GitHub Actions `v*` 릴리스 CI/CD
- `apps/desktop/electron-builder.yml`: macOS `arm64` 타깃에 `dmg`와 함께 `electron-updater`용 `zip` 타깃(`latest-mac.yml` 생성) 및 GitHub Releases(`What-a-move/FocusOn`) `publish` 설정을 추가했다.
- `apps/desktop/package.json`: 로컬 `pnpm dist`가 실수로 GitHub에 게시하지 않도록 `--publish never`를 명시했다.
- `.github/workflows/desktop-release.yml`: `v*` 태그 푸시(및 수동 `workflow_dispatch` dry-run/게시) 시 semver 검증·`package.json` 버전 동기화·`test:electron`·`tsc --noEmit`·`lint`·`build-config.json` 생성·Xcode 버전별 아이콘 폴백(`icon.png`)·선택 Developer ID 서명/공증·`electron-builder --mac --publish`를 수행한다.

### 2. Main 자동 업데이터 · IPC 계약 · Preload 브리지
- `electron/shared/update-contract.cts`: `UPDATE_CHANNELS`(`get-state`, `check`, `download`, `install`, `dismiss`, `state-changed`), `UpdateSnapshot`, `UpdatesApi`, 필드별 `parseUpdateSnapshot()` 검증기를 정의했다.
- `electron/main/app-updater.cts`: `autoUpdater.logger = null`, `autoDownload = false`, `autoInstallOnAppQuit = false`로 설정하고, 비패키지(`!isPackaged`) 무시 · 백그라운드 확인 실패 시 조용한 `IDLE` 복귀 · 수동 확인 실패 `ERROR` · 동일 버전 `dismiss` 유지 및 상위 버전 재오픈 · 진행률 `0..100` 클램핑 · 다운로드 중복 차단 · 완료 0.8초 뒤 `prepareForQuit()`(`isQuitting = true`) 선행 호출 후 `quitAndInstall(false, true)` 재시작을 구현했다.
- `electron/main/update-ipc.cts` / `electron/shared/auth-contract.cts` / `electron/preload/index.cts` / `electron/main/index.cts`: `isTrustedAuthSender` 검증, Preload `window.focusOn.updates` 노출, 앱 시작 5초 후·4시간 주기 백그라운드 체크 및 `will-quit` 타이머 정리를 연결했다.

### 3. Renderer 인앱 업데이트 모달
- `shared/api/update-api.ts`: `electron/shared/update-contract.cjs`의 타입만 참조해 `window.focusOn.updates` 호출을 감쌌다.
- `shared/ui/UpdateModal.tsx` · `shared/styles/update-modal.css` · `app/layout.tsx`: 전역 마운트하되 `/floating` 경로는 `usePathname()` 가드로 구독·표시를 완전히 제외한다. `AVAILABLE`·`DOWNLOADING`·`DOWNLOADED`·`ERROR` 4개 상태를 포키 일러스트·버전 칩·진행률 바·단추 구성과 라이트/다크 토큰으로 구현했고 `DOWNLOADING`·`DOWNLOADED`에서는 `Esc` 닫기를 차단했다.

## 검증 결과

| 항목 | 명령·조건 | 결과 |
| --- | --- | --- |
| YAML 문법 검증 | `python3` `yaml.safe_load` (`desktop-release.yml`, `electron-builder.yml`) | 통과 (`YAML_OK`) |
| Electron/Main 단위 테스트 | `pnpm --filter @focuson/desktop test:electron` (`app-updater.test.cjs` 7건 + `preload-settings.test.cjs` 업데이트 검증 포함) | `291`건 통과 · `0`건 실패 |
| TypeScript 타입 검사 | `cd apps/desktop && pnpm exec tsc --noEmit` | 오류 `0`건 |
| ESLint / FSD 검사 | `pnpm --filter @focuson/desktop lint` | 오류 `0`건 (신규·수정 파일 경고 `0`건) |
| Next 정적 빌드 | `pnpm --filter @focuson/desktop build` | `20/20` 정적 경로 빌드 완료 |
| UI 4상태 × 라이트·다크 × 2해상도 캡처 + `/floating/` 제외 검증 | Headless Chromium · 모의 `window.focusOn.updates` | `16`장 캡처 통과, 문서·모달 오버플로 `0`, `/floating/` `dialogCount: 0` · `getStateCalls: 0` |

## 남은 외부 설정 (릴리스 서명·공증 시크릿)

- 실제 macOS 앱 서명·공증·자동 업데이트 동작을 위해서는 저장소 Secrets/Variables에 `FOCUSON_API_BASE_URL`, `FOCUSON_GOOGLE_CLIENT_ID`, `CSC_LINK`, `CSC_KEY_PASSWORD`, `CSC_NAME`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`(선택 `FOCUSON_WIDGET_APP_GROUP`) 등록이 필요하다.
- 실기기 검증(서명·공증된 `.zip` 릴리스 업로드 → 이전 버전 실행 → 모달 다운로드/재시작)은 통합 QA(단계 7)에서 확인한다.
