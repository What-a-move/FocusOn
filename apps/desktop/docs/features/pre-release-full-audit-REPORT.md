# 배포 전 Desktop 전 기능 점검 결과

- Desktop · 2026-12-09 · [이슈 #567](https://github.com/What-a-move/FocusOn/issues/567) · 로드맵 4단계
- 브랜치 `fix/567-desktop-full-audit` (기준 `origin/dev` `116eb737`)
- 점검 범위: 로드맵 4단계 9개 영역 + 서비스 감사(`FocusOn-design/plans/service-audit.md`) Desktop 항목 1·6 (`UI → Preload → IPC → Main → Server 계약`)

## 요약

9개 기능 영역과 서비스 감사 Desktop 항목 1·6을 코드·계약·자동 테스트 기준으로 전수 점검했다. 이 과정에서 **실제 결함 5건**을 확인해 수정하고 결함별 `*-ERROR.md`와 회귀 테스트를 추가했다. `server/`·`AI/` 코드는 수정하지 않고 관찰 사항만 아래에 남겼다.

## 수정한 실제 결함 5건

| # | 대상 · 영역 | 결함 요약 | 수정 내용 | 문서 |
|---|---|---|---|---|
| 1 | `preload/index.cts` (미리 알림·설정) | `saveFocusSettings` 화이트리스트에 `preDistractionReminderEnabled`가 빠져 설정(`목표·기록`)·패턴 스위치를 꺼도 저장되지 않음 | Preload에서 `preDistractionReminderEnabled` 전달 복구 + 번들 회귀 테스트 | [ERROR](settings-pre-distraction-reminder-preload-ERROR.md) |
| 2 | `AccountPanels.tsx` 외 5곳 (서비스 감사 #1) | 서버 `DELETE /api/v1/users/me` 구현 후에도 계정 삭제 버튼이 `준비 중` 비활성으로 남아 있었음 | `auth:account:delete` IPC·API·Service(만료 1회 갱신·재시도 포함)·UI 확인 모달 종단 연결, 결정 051 추가 | [ERROR](settings-account-delete-disabled-ERROR.md) |
| 3 | `electron/main/index.cts` (서비스 감사 #6) | `mainWindow`에 `render-process-gone` 복구가 없어 크래시 뒤 창을 다시 열어도 영구 빈 화면 발생 | `main-window-recovery.cts` 추가(`clean-exit`/종료 제외 재로드, URL 부재 시 홈 복구, 30초 3회 루프 차단) + 회귀 테스트 | [ERROR](main-window-render-process-gone-ERROR.md) |
| 4 | `shared/ui/SettingsShell.tsx` (사이드바 로그아웃) | 설정·기록·노트 사이드바 로그아웃이 `auth.logout()` 실패를 무시하고 홈(`/`)으로 이동함 | 실패 시 이동을 막고 `ToastView`로 `로그아웃하지 못했어요` 오류 토스트 표시 | [ERROR](sidebar-logout-error-handling-ERROR.md) |
| 5 | `electron/main/index.cts` (macOS 알림) | `PreDistractionReminder`와 `GOAL_ADD` 알림이 `Notification` 참조를 유지하지 않아 클릭 핸들러 유실 위험, 영수증 파일 선기록 | `retained-notification.cts`로 `click`/`close`/`failed`까지 참조 유지, 실패 로그 추가 및 표시 성공 뒤 영수증 기록 + 회귀 테스트 | [ERROR](macos-notification-gc-click-drop-ERROR.md) |

## 영역별 점검 결과표

> 판정 기준: **코드·계약 정상** (UI→Preload→IPC→Main→서버 엔드포인트/헤더/상태 코드/파서 일치 및 단위 테스트 확인), **결함 수정** (결함 발견 및 이번 작업에서 수정), **실기기 QA** (macOS 권한·서명 빌드·App Group·Live 서버 응답 등 로드맵 7단계 통합 QA 필요 항목).

| 영역 | 점검 경로 · 주요 파일 | 코드·계약 결과 | 7단계 통합 QA 이관 항목 |
|---|---|---|---|
| 1. 로그인·로그아웃·계정 전환·토큰 갱신 | `app/page.tsx`, `SettingsShell.tsx`, `AccountPanels.tsx` ↔ `auth-{contract,ipc,service,api,keychain}.cts`, `google-oauth.cts` ↔ Server `/auth/*`, `DELETE /users/me` | **결함 수정** (#2 계정 삭제 연결, #4 사이드바 로그아웃 실패 처리). refresh 시계 보정·`WITHDRAW`/`RELOGIN`·단일 직렬 큐 정상 | 계정 삭제 뒤 재로그인 시 새 계정 전환·계정 전환 시 Keychain/위젯 초기화 |
| 2. 온보딩(권한·확장 연결·재동의) | `features/onboarding/*Step.tsx`, `ConsentDocument.tsx` ↔ `{onboarding,permission}-contract/ipc/service` ↔ Server `/onboarding-readiness`, `/pairing-codes`, `/consents` | **코드·계약 정상** (`consent-document.json` 버전 불일치 가드, 확장 대기 3초 `GET /devices`, 제외 사이트·앱 복원 확인) | 새 Mac 화면 기록 허용·재실행(#493), 동의 철회→재동의(#461) |
| 3. 할 일 만들기·범위·끝낸 할 일·다시 하기 | `GoalSetting.tsx`, `TodoPick.tsx`, `TodoDone.tsx`, `TodoFinished.tsx`, `ScopeDialog.tsx` ↔ `goal-contract/ipc` ↔ Server `/goals*` | **코드·계약 정상** (`clarify` 2회 상한·수정 시 초기화, `reopen`/`remove` 5초 되돌리기, `updateProfile`/`regenerateProfile` 확인) | 실계정 끝낸 할 일·다시 하기·범위 수정(#533, #541) |
| 4. 집중 시작·일시정지·연장(12시간)·종료·복구·절전 | `SessionSetup.tsx`, `FocusSession.tsx`, `AddSessionGoal.tsx` ↔ `session-contract/ipc/runtime`, `main-window-recovery.cts` ↔ Server `/sessions*` | **결함 수정** (#3 `render-process-gone` 복구). monotonic 타이머·10초 heartbeat·`GET /sessions/active` 복구·`powerMonitor` 로그·`idempotencyKey` 정상 | 잠자기 후 복귀·앱 강제 종료 후 재시작 복구·연장 회차(#460, #542) |
| 5. 화면 분석·제외 앱/사이트·메신저·카메라 | `Exclusions.tsx`, `Settings.tsx` (`AnalysisPanel`, `CameraRow`, `LearningMessengerSettings`) ↔ `analysis-*`, `screen-*`, `observation-context`, `ocr-text`, `camera-monitor`, `native/observer/main.swift` ↔ Server `/analysis-runs`, `/observation-context` | **코드·계약 정상** (제외 앱 로컬 전용·제외 사이트 `X-Device-Id`, OCR 민감어 마스킹·원본 미반출, `PRIVACY_BLOCKED` 시 카메라·분석 정지) | 실제 Chrome·Discord 메신저 이탈 집계(#502)·카메라 하드웨어 멈춤(#535) |
| 6. 포키 알림·휴식 제안·미리 알림·목표 시간 알림 | `FloatingPoki.tsx`, `OffTaskAlert.tsx`, `gentle-timer.ts` ↔ `intervention-contract/watcher`, `floating-window.cts`, `pre-distraction-reminder.cts`, `session-target-notification.cts`, `retained-notification.cts` | **결함 수정** (#1 Preload 미리 알림 저장 전달, #5 알림 참조 유지). 강도 3단계·클릭 통과·`BREAK`/`GOAL_ADD`/`DISCONNECTED` 정상 | 일반/전체화면 Space 포키 위치·소리·미리 알림 실계정(#520, #503, #395) |
| 7. 회고·리포트·학습 노트·패턴·기록 달력·연속·주간 | `SessionRetrospective.tsx`, `SessionResult.tsx`, `StudyNote.tsx`, `Records.tsx`, `RecordPatterns.tsx`, `HomeDashboard.tsx` ↔ `report-{contract,ipc,patterns,timeline}`, `first-off-task.ts` ↔ Server `/reports/*`, `/summary`, `/learning-summari*`, `/retrospective` | **결함 수정**(패턴 미리 알림 스위치는 #1 수정으로 정상 저장). 7슬롯/전체 집계 폴백·`waitingIntervals`·민감 회고(`SENSITIVE`) 정상 | BE #546 실응답 분포·지표(#561, #537, #538) |
| 8. 메뉴바·위젯·설정 전 탭 | `progress-surfaces.cts`, `widget-publisher.cts`, `native/widget/*.swift`, `Settings.tsx` (`account`, `focus`, `goals`, `analysis`, `devices`, `general`), `AccountPanels.tsx` | **결함 수정** (#1 `goals` 미리 알림 저장, #2 계정 삭제, #4 사이드바 로그아웃). 6개 탭 계약·위젯 자정/주간 목표 없음/계정 전환 처리 정상 | Developer ID 서명 빌드 App Group 위젯·자정·트레이 실기(#523, #531) |
| 9. 소프트웨이브 피드백 4종 | ① 통과한 목표 원문(`GoalSetting.tsx:125`, `GoalService.java:168`, AI #547) ② 다음에 할 일(`StudyNote.tsx:113,136-138`, 결정 050) ③ 영어 목표(`goal-contract.cts` `isValidGoalText`, AI #526/#547) ④ 12시간(`session-contract.cts`, `SessionSetup.tsx`, `FocusSession.tsx`, 결정 049, BE #528) | **코드·계약 정상** (4개 항목 모두 Desktop 코드·공유 계약·서버 계약 일치 확인) | 배포 서버+AI Live 영어 목표 입력·질문·저장(#526), 12시간 연장 시계(#542) |

## 서버·AI 관찰 사항 (수정하지 않음)

- **계정 삭제 중 진행 중 세션(Server `TokenLifecycleService.deleteAccount`)**: 서버는 계정 삭제 시 모든 기기와 토큰을 즉시 폐기하지만 활성 `RUNNING` 세션을 별도로 종료하지 않아 서버 측에서는 heartbeat 만료(180초)로 자동 중단 정리된다. Desktop은 `SIGNED_OUT` 시 `authStore` 콜백이 `sessionRuntime.reset()`을 호출해 로컬 타이머·포키·카메라를 즉시 정지하므로 사용자 화면에는 잔여 세션이 남지 않는다.
- **오픈 PR 연동 대기**:
  - **BE #546** (시안용 응답 필드) — 머지 전에도 Desktop은 선택 필드 폴백으로 동작.
  - **BE #530 + Desktop #524** (동의 버전 `2026-12-05` + 국외 이전 고지) — 반드시 같은 날 배포/머지 필요(#530 먼저 머지 시 설치 앱의 `LOCAL_CONSENT_VERSION_MISMATCH` 차단).
  - **AI #526** (영어 목표 배포 후 실계정 확인) — 배포 후 Desktop 실기 QA 필요.

## 검증

- `pnpm --filter @focuson/desktop test:electron`: 30개 파일 281개 테스트 통과 (`fail 0`). 신규 회귀 테스트(`preload-settings.test.cjs` 2건, `main-window-recovery.test.cjs` 5건, `retained-notification.test.cjs` 2건, `auth-service.test.cjs` 계정 삭제 4건) 개별 확인 완료.
- `tsc --noEmit`: 오류 0건.
- `pnpm --filter @focuson/desktop lint`: 오류 0건 (기존 `<img>` 경고 2건).
- `pnpm --filter @focuson/desktop build`: Next 정적 빌드(20/20 라우트) 및 Electron/Native 빌드 통과.
- 계정 삭제 UI 캡처 확인: 로컬 정적 빌드(`apps/desktop/out`) + 모의 `window.focusOn`으로 설정 › 계정 탭(`기본`, `삭제 확인 모달`, `오류 토스트`) 라이트·다크 / `1280×800`·`1000×700` 총 10장을 캡처해 가로·세로 오버플로우 없음·결정 031 색상·줄바꿈을 육안 확인했다.
