# Desktop 리팩토링 보고서: `electron/main/index.cts` · `Settings.tsx` 책임별 분리 (로드맵 5단계 2차)

- 작업일: 2026-12-09
- 관련 Issue: [#572](https://github.com/What-a-move/FocusOn/issues/572)
- 작업 Branch: `refactor/572-desktop-split-main-settings` (worktree `/private/tmp/fo-refactor-split`)
- 범위: `apps/desktop`만 변경 (`server/`·`AI/` 미수정, 동작·UI 변화 없음)

## 분리 내역

1. **Main 프로세스 진입점 책임 분리 (`electron/main/index.cts` 734줄 → 394줄)**
   - [`floating-controller.cts`](../../electron/main/floating-controller.cts) (296줄): 부유 포키 창 생성·배치(`sendLift`·`refreshPlacement`)·알림(`notifyIntervention`)·IPC(`INTERVENTION_CHANNELS.interactive`·`act`)·`InterventionWatcher` 연결·`disconnectedNotice`(F07) 분리.
   - [`session-monitoring-loop.cts`](../../electron/main/session-monitoring-loop.cts) (186줄): 활성 세션의 1초(타이머·미리 알림·화면 관측·OCR)·0.25초(전체 화면 배치)·2초(카메라 모니터링)·10초/5초(권한·heartbeat·알림 폴링) 루프 분리.
   - [`index.cts`](../../electron/main/index.cts): 앱 수명주기·`app://` 프로토콜·단일 실행·메인 창 복구·메뉴·서비스/IPC 등록 조립만 유지.
   - [`floating-controller.test.cjs`](../../tests/electron/floating-controller.test.cjs): `disconnectedNotice` F07 전이 단위 테스트 추가.
2. **설정 화면 패널 분리 (`features/settings/Settings.tsx` 535줄 → 98줄)**
   - [`FocusSettingsPanel.tsx`](../../features/settings/FocusSettingsPanel.tsx) (181줄): `FocusPanel`(집중·목표·기록 탭)·`TargetStepper` 분리.
   - [`AnalysisSettingsPanel.tsx`](../../features/settings/AnalysisSettingsPanel.tsx) (275줄): `AnalysisPanel`·`LearningMessengerSettings`·`CameraRow`·`PermissionRow` 분리.
   - [`Settings.tsx`](../../features/settings/Settings.tsx): 탭 셸(`TABS`·해시·키보드 탐색)·`GeneralPanel`만 유지.

## 검증 결과

| 항목 | 명령 / 방법 | 결과 |
|---|---|---|
| Electron/계약 테스트 | `pnpm --filter @focuson/desktop test:electron` | 통과 (283건 통과, 0건 실패) |
| TypeScript 검사 | `cd apps/desktop && pnpm exec tsc --noEmit` | 통과 (오류 0건) |
| ESLint (FSD 경계 포함) | `pnpm --filter @focuson/desktop lint` | 통과 (오류 0건, 기존 `<img>` 경고 2건) |
| Production 빌드 | `pnpm --filter @focuson/desktop build` | 통과 (정적 20/20 라우트 + Electron/Native 빌드) |
| 변경 전후 UI 비교 | `/settings/` `#focus`·`#goals`·`#analysis`·`#general` (라이트·다크 1280×800, 8장) | 동일 확인 (`focus-light`·`focus-dark`·`goals-dark`·`analysis-dark` 바이트 해시 동일, 나머지 시각 비교 동일) |
