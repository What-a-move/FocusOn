# Desktop IPC 계약

> 결정 상태: 인증 IPC 경계와 Google callback, Backend code 교환·Token·Keychain 동작을 Main에 연결했다. Renderer 로그인 화면과 상태별 화면 전환도 연결했다. 실제 서버 왕복은 Backend API 병합 뒤 확인한다.

## 목적

IPC는 Electron의 Renderer와 Main이 대화하는 통로다. Renderer가 임의의 Electron 기능을 실행하지 못하도록 Channel, 입력, 출력, 오류를 계약으로 제한한다.

## 호출 방향

| 형태 | 용도 | 기본 API |
| --- | --- | --- |
| Renderer → Main → Renderer | 요청 후 결과가 필요한 작업 | `invoke` / `handle` |
| Main → Renderer | 권한·세션·Window 상태 변경 알림 | 제한된 Event 구독 |
| Renderer → Main | 클립보드·임시 저장소 실패 진단 | `send` / `on` |

응답이 필요한 작업에 `send`와 임시 Reply Channel을 만들지 않는다.

`desktop:renderer:warn`은 신뢰된 앱의 메인 프레임에서 정해진 진단 코드 하나를 보낸다. Main은 각 코드를 실행 중 한 번만 기록한다. 원문, 저장소 키, 오류 메시지는 받지 않는다.

## Channel 이름

```text
영역:대상:동작
```

예시:

```text
permission:screen:get-status
permission:camera:request
active-app:current:get
capture:screen:start
capture:screen:stop
window:floating:set-visible
app:settings:open
```

## 공통 결과

```ts
type IpcResult<T> =
  | { success: true; data: T }
  | {
      success: false
      error: {
        code: string
        retryable: boolean
      }
    }
```

- Renderer는 오류 응답 최상위 `code`를 사용자에게 보여줄 안전한 문구로 변환한다.
- Main Process의 내부 Error Message는 Renderer로 보내지 않고 민감 정보를 제거한 개발 Log에만 남긴다.
- Stack Trace, File Path, Token, 원본 화면을 응답에 포함하지 않는다.

## 공통 Payload

```ts
type PermissionStatus =
  | 'not-determined'
  | 'granted'
  | 'denied'
  | 'restricted'
  | 'unknown'

type SessionPayload = {
  sessionId: string
}

type FloatingPosition = {
  displayId: string
  xRatio: number
  yRatio: number
}

type AuthUiStatus =
  | 'SIGNED_OUT'
  | 'AUTHENTICATING'
  | 'SIGNED_IN'
  | 'LINK_REQUIRED'
  | 'EXPIRED'
  | 'OFFLINE'

type AuthSessionSnapshot = {
  /** Main이 상태를 갱신할 때마다 증가한다. 오래된 Event가 뒤늦게 와도 무시할 수 있다. */
  revision: number
  status: AuthUiStatus
  user: { userId: string; nickname: string | null } | null
  onboardingStatus: 'INCOMPLETE' | 'COMPLETED' | null
  error: { code: string; retryable: boolean } | null
}
```

모든 입력은 위치 인자 대신 이름이 있는 Object를 사용한다. `xRatio`와 `yRatio`는 `0`부터 `1` 사이인지 Main에서 다시 검증한다.

## 확정 Channel 목록

| Channel | 방향 | 입력 | 성공 Data |
| --- | --- | --- | --- |
| `permission:screen:get-status` | Renderer → Main | `void` | `{ status: PermissionStatus }` |
| `permission:screen:open-settings` | Renderer → Main | `void` | `{ opened: boolean }` |
| `permission:camera:get-status` | Renderer → Main | `void` | `{ status: PermissionStatus }` |
| `permission:camera:request` | Renderer → Main | `void` | `{ status: PermissionStatus }` |
| `active-app:current:get` | Renderer → Main | `void` | `{ name: string; bundleId: string | null }` |
| `capture:screen:start` | Renderer → Main | `SessionPayload` | `{ startedAt: string }` |
| `capture:screen:stop` | Renderer → Main | `SessionPayload` | `{ stoppedAt: string }` |
| `window:floating:set-visible` | Renderer → Main | `{ visible: boolean }` | `{ visible: boolean }` |
| `window:floating:set-position` | Renderer → Main | `FloatingPosition` | `FloatingPosition` |
| `app:settings:open` | Renderer → Main | `void` | `{ route: '/settings' }` |
| `notification:show` | Renderer → Main | `{ titleCode: string; bodyCode: string }` | `{ shown: boolean }` |
| `auth:session:get` | Renderer → Main | `void` | `AuthSessionSnapshot` |
| `auth:session:retry` | Renderer → Main | `void` | `AuthSessionSnapshot` |
| `auth:google-login:start` | Renderer → Main | `void` | `{ started: boolean }` |
| `auth:logout` | Renderer → Main | `void` | `{ loggedOut: true }` |
| `auth:account:delete` | Renderer → Main | `void` | `{ deleted: true }` |
| `app:update:get-state` | Renderer → Main | `void` | `UpdateSnapshot` |
| `app:update:check` | Renderer → Main | `void` | `UpdateSnapshot` |
| `app:update:download` | Renderer → Main | `void` | `UpdateSnapshot` |
| `app:update:install` | Renderer → Main | `void` | `{ restarting: boolean }` |
| `app:update:dismiss` | Renderer → Main | `void` | `UpdateSnapshot` (업데이트 필요 상태에서는 무시) |
| `app:update:open-release` | Renderer → Main | `void` | `{ opened: boolean }` (Main이 고정 릴리스 주소만 연다) |
| `app:update:state-changed` | Main → Renderer (Event) | — | `UpdateSnapshot` |

실제 Channel을 추가하면 입력·출력 Type을 `electron/shared/`에 정의하고 이 표를 갱신한다.

현재 인증 Channel의 Type은 `electron/shared/auth-contract.cts`, 권한·알림 Channel(`permission:screen:get-status`, `permission:screen:open-settings`, `permission:camera:get-status`, `permission:camera:request`, `notification:show`)의 Type은 `electron/shared/permission-contract.cts`에 있다(2026-10-22 구현). `notification:show`는 Main의 `NOTIFICATION_TEXT`에 있는 code만 받는다. Main은 `show`·`failed` 이벤트를 최대 3초 기다려 `failed`(macOS 거절 등)면 `shown: false`, `show`거나 허용 창 때문에 답이 늦으면 `shown: true`를 돌려준다. `shown: true`도 실제로 보였다는 뜻은 아니며 사용자의 `보였어요`로 확인한다(Issue #117). Preload는 `window.focusOn.permissions`로 노출한다. `permission:notification:get-status`(입력 `void`, 성공 `{ confirmed }`)와 `permission:notification:confirm`(입력 `{ seen: boolean }`, 성공 `{ confirmed }`)은 시험 알림을 본 사용자 확인을 이 기기에 기록·조회한다(2026-10-25, 결정 022). macOS 허용 상태가 아니라 사용자 확인 결과다. `permission:notification:open-settings`(입력 `void`, 성공 `{ opened: boolean }`)는 시스템 설정 › 알림을 연다(2026-10-23 추가). `app:relaunch`(입력 `void`, 성공 `{ relaunching: true }`)는 응답 뒤 앱을 껐다가 다시 켠다. macOS는 화면 기록을 켜도 앱을 다시 켜야 허용으로 알려 주므로 온보딩 권한 단계의 `다시 열기`가 쓴다(2026-11-07 추가).

온보딩 Channel(2026-10-22 구현, Type은 `electron/shared/onboarding-contract.cts`, Preload는 `window.focusOn.onboarding`):

| Channel | 입력 | 성공 Data | Backend 호출 |
| --- | --- | --- | --- |
| `onboarding:readiness:get` | `void` | `OnboardingReadiness` | `PUT`(Main이 확인한 `screenAnalysisReady`) → `GET /users/me/onboarding-readiness` |
| `onboarding:profile:save` | `{ nickname }` | `{ nickname }` | `PUT /users/me/profile` (409 = 중복) |
| `onboarding:pairing-code:issue` | `void` | `{ codeDisplay, expiresAt }` | `POST /pairing-codes` |
| `onboarding:permissions-step:save` | `{ consents: 필수 3개, cameraConsent: boolean \| null }` | `{ saved: true }` | 변경된 동의만 저장 → `PUT onboarding-readiness`. 카메라가 `null`이면 기존 동의를 유지한다. |
| `onboarding:excluded-domains:save` | `{ domains }` | `{ domains }` | `PUT /users/me/analysis-excluded-domains`(X-Device-Id) → `PUT onboarding-readiness { analysisExcludedDomainsStepCompleted: true }` |
| `onboarding:summary:get` | `void` | `OnboardingSummary` | readiness·consents·excluded-domains `GET` |

- 모든 온보딩 요청은 `AuthService.authorizedRequest`를 거친다. 만료가 가까우면 먼저 refresh하고, 서버가 `AUTH_ACCESS_TOKEN_EXPIRED`를 주면 single-flight refresh 1회 뒤 원 요청을 1회만 다시 보낸다. `GET`은 `LOCAL_NETWORK_UNAVAILABLE`·`SERVICE_UNAVAILABLE`(503)·`REQUEST_TIMEOUT`(504)에서 1초 → 3초 간격으로 최대 2회 재시도하고, `PUT`·`POST`는 자동 재전송하지 않는다(공통 Error Code 정책 4.3, 2026-10-23). 성공 상태인데 본문이 계약과 다르면 `INVALID_RESPONSE`로 구분해 재시도하지 않는다. refresh가 재로그인 오류면 Keychain을 비우고 `SIGNED_OUT` Event를 보낸다.
- `screenAnalysisReady`는 Renderer 입력을 받지 않고 Main이 `systemPreferences`로 직접 확인한 값만 보낸다.
- 서버가 `COMPLETED`를 반환하면 Main은 `AuthSessionSnapshot.onboardingStatus`도 갱신해 홈·온보딩 사이를 오가지 않게 한다. 닉네임 저장 성공 시 `user.nickname`도 갱신한다.
- `FOCUSON_API_BASE_URL`이 없거나 Main 안에서 예외가 나면 Channel은 `LOCAL_APP_ERROR`다(2026-11-07, 서버 503인 `SERVICE_UNAVAILABLE`과 구분). Renderer bridge가 없거나 호출이 실패해도 같은 코드다. Main은 호출 창·Main Frame·허용 URL과 `void` 입력을 검사한다. Renderer에 내부 예외 메시지나 Token을 전달하지 않는다.

Google 데스크톱 Client ID 또는 Backend origin이 없으면 `auth:google-login:start`는 `LOCAL_APP_CONFIG_MISSING`(`retryable: false`), 브라우저·listener를 시작할 수 없으면 `LOCAL_BROWSER_OPEN_FAILED`(`retryable: true`)를 반환한다. Google 로그인 창이 오류로 끝나면 `LOCAL_GOOGLE_LOGIN_FAILED`, 로그인·갱신·로그아웃 중 Keychain 읽기·쓰기·삭제가 실패하면 `LOCAL_KEYCHAIN_UNAVAILABLE`을 Snapshot `error`에 담는다(결정 032). 둘 다 설정되면 기본 브라우저·임시 loopback listener 시작 뒤 `{ started: true }`를 반환한다. 이는 **로그인 성공**이 아니라 **인증 시도 시작**만 뜻한다. code callback 뒤 Main이 Backend에 교환을 요청하고 성공 응답의 Refresh Token을 Keychain에 저장한 경우에만 `SIGNED_IN` Event를 보낸다. 서버 API가 아직 없으면 성공 상태를 만들지 않는다. `auth:session:get`은 앱 시작 시 Keychain 복구가 끝난 Snapshot을 반환한다.

Google 로그인은 브라우저 왕복이 필요하므로 `auth:google-login:start`는 흐름을 시작한 직후 `{ started: true }`를 반환한다. 이미 `AUTHENTICATING`이면(브라우저 탭을 닫아 callback이 오지 않은 경우 포함) 이전 시도의 listener를 정리하고 새 `state`·verifier로 다시 시작해 `{ started: true }`를 반환한다. 진행 중이던 code 교환 결과는 버리고 서버 토큰을 폐기한다(2026-10-22). 완료·취소·실패 뒤 상태는 `auth:session:changed` Event로 알린다.

```ts
type AuthSessionChangedPayload = AuthSessionSnapshot
```

- `auth:session:get`은 현재 인증 상태의 화면용 Snapshot만 반환한다. Access Token, Refresh Token, authorization code, PKCE verifier, `state`는 포함하지 않는다.
- `auth:session:retry`는 `OFFLINE` 화면의 재시도 버튼에서 Main의 Keychain 복구·refresh·auth/me를 다시 실행하고 최신 Snapshot을 반환한다. 동시에 요청되면 Main의 같은 복구 작업을 공유한다.
- `auth:google-login:start`는 입력값을 받지 않는다. Main이 브라우저 URL, loopback listener, `state`, PKCE verifier를 직접 만든다.
- Main은 `127.0.0.1` 임시 포트의 기본 주소에서 code와 `state`를 받고 Host·경로·state를 확인한다. Google 취소 또는 5분 timeout이면 `SIGNED_OUT`으로 돌아간다. callback은 code를 화면에 표시하지 않고 listener를 닫는다.
- `auth:logout`은 Main이 `POST /api/v1/auth/logout`을 호출한다. 성공 `204` 또는 계약상 `401`이면 Access Token과 Keychain Refresh Token을 지우고 `{ loggedOut: true }`와 `SIGNED_OUT` Event를 반환한다. 네트워크·서버 오류면 세션은 유지하고 재시도 가능한 오류를 반환한다.
- OAuth 사용자가 취소하면 `SIGNED_OUT` Snapshot을 보내고 오류로 취급하지 않는다. 네트워크 오류나 서버 오류는 기존 오류 `code`와 `retryable`만 전달한다.
- Event를 구독한 뒤 Snapshot을 조회한다. Renderer는 `revision`이 현재 값보다 큰 Snapshot만 반영해 초기 조회와 Event 도착 순서가 바뀌어도 오래된 상태로 되돌아가지 않게 한다.
- Refresh Token은 Main이 macOS Keychain에서 관리하고 Access Token은 Main 메모리에만 둔다. 현재 인증 API 요청은 Main이 처리하며, 이후 인증이 필요한 API도 같은 경계를 사용한다. 토큰 원문은 Renderer로 넘기지 않는다.
- Preload는 `window.focusOn.auth.getSession()`, `retrySession()`, `startGoogleLogin()`, `logout()`, `onSessionChanged(callback)`처럼 기능별 API만 노출한다. Event 구독 함수는 해제 함수를 반환한다.
- 공통 Type은 `electron/shared/`에 정의했다. Main은 `sender`와 입력값을 검증한다. OAuth·IPC 전용 오류 코드를 새로 만들 필요가 생기면 공통 Error Code 계약과 함께 먼저 확정한다.

### 리포트 Channel (2026-10-24, Issue #41)

| Channel | 입력 | 성공 data | Backend |
| --- | --- | --- | --- |
| `report:calendar:get` | `{ month: 'YYYY-MM' }` | `{ month, studyDayCount, days[{ date, totalActiveMs, sessionCount, hasStudyActivity, dailyTargetAchieved? }] }` | `GET /api/v1/reports/calendar` |
| `report:reminder:estimate` | 없음 | `ReminderEstimate` | 최근 세션 목록·분석 기록·요약·일시정지 조회 |
| `report:progress:get` | `{ date }` | `FocusProgress` | `GET /api/v1/reports/progress` |
| `report:retrospective:save` | `{ sessionId, rating, reasonCodes?, note? }` | `{ saved: true }` | `PUT /api/v1/sessions/{id}/retrospective` |
| `report:session-summary:get` | `{ sessionId }` | `SessionSummary` (결정 027, 없는 값은 null) | `GET /api/v1/sessions/{id}/summary` |
| `report:previous-focus-rate:get` | `{ sessionId, startedAt }` | 직전 비교 가능 회차의 정수 비율 또는 null | `GET /api/v1/sessions` · 이전 회차 summary · 필요 시 pauses |
| `report:off-task-breakdown:get` | `{ sessionId }` | `OffTaskReport` (종류 비율과 연속 이탈 시각 후보) | `GET /api/v1/sessions/{id}/analysis-runs` |
| `report:session-pauses:get` | `{ sessionId }` | `SessionPause[]` (재개 없이 끝난 구간의 `resumedAt`은 null) | `GET /api/v1/sessions/{id}/pauses` |
| `report:learning-summary:get` | `{ sessionId }` | `{ status: QUEUED·GENERATING·READY·INSUFFICIENT_DATA·FAILED, overview, keyConcepts: [{ name, briefExplanation, sessionEvidence }] (최대 5), nextStartPrompt }` | `GET /api/v1/sessions/{id}/learning-summary` (핵심 개념·다음 시작 지점은 Issue #129에서 추가) |
| `report:learning-notes:list` | `{ cursor: string \| null }` | `{ items: [{ sessionId, goalText, studyDate, accumulatedActiveMs, keyConcepts, goalCount? }], nextCursor }` | `GET /api/v1/learning-summaries?cursor=` (READY 노트만, endedAt 최신순, 형식이 다른 항목만 버림) |
| `report:daily:get` | `{ date: 'YYYY-MM-DD' }` | `{ date, totalActiveMs, sessions[{ sessionId, goal, startedAt, endedAt, activeMs }], flow? }` | `GET /api/v1/reports/daily` |
| `report:patterns:get` | `{ days: 7 \| 30 }` | 검증한 시간대·종류별 비율, 첫 이탈 표본, 선택 `firstOffTaskHistogram: [{ minute, count }]` | 제안 `GET /api/v1/reports/patterns?days=…&timeZone=…` |

- Preload는 `window.focusOn.reports.getCalendar()`, `getDaily()`로 노출한다. Main은 실제로 있는 월·날짜만 받고, `AuthService.authorizedRequest`(X-Device-Id, GET 재시도)로 조회한다.
- 일간 리포트 `sessions[]` 항목 필드는 Notion에 없어 `{ sessionId, goalTextSnapshot, startedAt, endedAt, accumulatedActiveMs }`로 읽는다(2026-10-24 확정, 결정 020). 형식이 다르면 `INVALID_RESPONSE`로 실패를 보여 준다.

### 목표 Channel (2026-10-24, Issue #44)

| Channel | 입력 | 성공 data | Backend |
| --- | --- | --- | --- |
| `goal:clarify` | `{ goalText, conversationTurn(0~2), clarificationSessionId?, previousAnswers[{ question, answer }] }` | `{ decision, normalizedGoalText, question, suggestions, goalCandidates, conversationTurn, clarificationSessionId, goalProfileDraft? }` | `POST /api/v1/goals/clarify` |
| `goal:create` | `{ goalText, confirmationSource: AI_CONFIRMED \| MANUAL_CONFIRMED, clarificationSessionId?, goalProfile?, idempotencyKey(UUID v4)? }` | `{ goalId, goalText, confirmationSource }` | `POST /api/v1/goals` |
| `goal:listOpen` | 커서 또는 `null` | `{ items, nextCursor }` (항목에 `goalProfile` 선택) | `GET /api/v1/goals?todoStatus=OPEN` |
| `goal:remove` | `goalId` | `{}` | `DELETE /api/v1/goals/{goalId}` (204, 진행 중 세션이 쓰면 409 `GOAL_UPDATE_BLOCKED`) |
| `goal:complete` | `goalId` | `{}` | `PATCH /api/v1/goals/{goalId}` `{ todoStatus: DONE }` (200, 세션 중에도 가능) |
| `goal:listDone` | 커서 또는 `null` | `{ items, nextCursor }` (`goal:listOpen`과 같은 형식) | `GET /api/v1/goals?todoStatus=DONE` |
| `goal:reopen` | `goalId` | `{}` | `PATCH /api/v1/goals/{goalId}` `{ todoStatus: OPEN }` (200) |
| `goal:updateProfile` | `{ goalId, goalProfile }` (목록 각 최대 5개·100자·중복 불가) | 저장된 할 일 | `PATCH /api/v1/goals/{goalId}` `{ goalProfile }` (통째 덮어쓰기, 409 `GOAL_UPDATE_BLOCKED`) — 서버 #336 |
| `goal:regenerateProfile` | `goalId` | 저장된 할 일 | `POST /api/v1/goals/{goalId}/profile` (503·504면 기존 범위 유지) — 서버 #336 |

- Preload는 `window.focusOn.goals.clarify()`, `create()`, `listOpen()`, `remove()`로 노출한다. Main은 목표 2~40자·질문 2회·허용 필드만 받는다. POST라 자동 재전송하지 않는다(AI 재시도는 Backend).
- Renderer는 같은 목표 저장을 재시도할 때 같은 키를 사용한다. Main은 키를 `Idempotency-Key` 헤더로 보낸다.
- `clarificationSessionId`·`previousAnswers`는 AI 분석 계약 3.2와 같은 필드다(2026-10-24 확정, 결정 020). 응답에 `clarificationSessionId`가 없으면 null로 읽는다.
- 결정에 필요한 값이 없는 응답(예: `UNKNOWN_TERM`인데 `question` 없음, `MULTI_GOAL` 후보 1개 이하)은 `INVALID_RESPONSE`로 처리한다.
- Renderer는 `electron/shared`에서 타입만 가져온다(`goal-setting-shared-runtime-import-ERROR.md`).

### 세션 Channel (2026-10-24, Issue #46)

| Channel | 입력 | 성공 data | Backend |
| --- | --- | --- | --- |
| `session:focus-settings:get` | `void` | `{ interventionLevel, notificationChannels, cameraAnalysisEnabled, breakSuggestionEnabled }` (2026-10-27 휴식 제안 추가, 4개 모두 필수) | `GET /api/v1/users/me/focus-settings` |
| `session:start` | `{ goalId 또는 goalIds(1~3), goalText(화면 표시용, 서버로 안 보냄), targetDurationMs(5~720분, 분 단위), timeZone(IANA), sessionOptions: { interventionLevel, notificationChannels(1개 이상·중복 없음), cameraAnalysisEnabled }, idempotencyKey(UUID v4) }` | `{ sessionId, status, version, targetDurationMs, accumulatedActiveMs, startedAt, interventionPolicyVersion, goals?, goalVersion? }` | `POST /api/v1/sessions` |

- Main은 `Authorization`(Bearer Access Token, 모든 인증 요청 공통)·`Idempotency-Key`·`X-Device-Id` 헤더를 붙이고, `startReadiness: { screenAnalysisReady }`는 Main이 macOS 권한을 직접 확인해 넣는다(Renderer 입력 아님). POST라 자동 재전송하지 않는다. Renderer는 같은 선택으로 다시 누르면 같은 키를 보낸다.
- `session:start`는 알림 확인 기록이 없으면 서버에 요청하지 않고 `LOCAL_NOTIFICATION_NOT_CONFIRMED`를 돌려준다(결정 022).
- `sessionOptions`는 focus-settings와 같은 필드 이름(`breakSuggestionEnabled` 제외), `startReadiness`는 `{ screenAnalysisReady }`다(2026-10-24 확정, 결정 021).
- `AuthorizedRequest.headers`로 요청별 헤더를 붙인다. 토큰 만료로 한 번 다시 보낼 때도 같은 값이다.

### 집중 세션 Channel (2026-10-25, Issue #48)

| Channel | 입력 | 성공 data | Backend |
| --- | --- | --- | --- |
| `session:current:get` | `void` | `SessionSnapshot \| null` (Main에 없으면 활성 세션 복구) | `GET /api/v1/sessions/active` (204 = 없음) |
| `session:addGoal` | `{ sessionId, goalId, goalVersion }` | `SessionSnapshot` | `POST /api/v1/sessions/{id}/goals` |
| `session:pause` | `void` | `SessionSnapshot` | `POST /sessions/{id}/pause` `{ pauseReason: USER, accumulatedActiveMs }` |
| `session:resume` | `void` | `SessionSnapshot` | `POST /sessions/{id}/resume` `{ readiness: { screenAnalysisReady } }` |
| `session:extend` | `{ minutes: 5~720 }` | `SessionSnapshot` | `POST /sessions/{id}/extend` `{ additionalDurationMs }` |
| `session:end` | `void` | `SessionSnapshot` | `POST /sessions/{id}/end` |
| `session:changed` (Event) | — | `SessionSnapshot \| null` | — |

- `SessionSnapshot = { sessionId, goalText, status, targetDurationMs, accumulatedActiveMs(정수 ms), error, busy, goals?, goalVersion? }`. Renderer는 `RUNNING`일 때만 받은 뒤 흐른 시간을 더해 그린다.
- Main `SessionRuntime`이 monotonic clock으로 누적 시간을 세고, 1초마다 목표 시간 도달(→ `AWAITING_END_CONFIRMATION`, 누적 멈춤)을, 10초마다 `POST /sessions/{id}/heartbeats`(`Authorization`·`X-Device-Id`, `{ clientObservedAt, accumulatedActiveMs }`)를 처리한다.
- 상태 명령은 `Authorization`·`Idempotency-Key`·`If-Match-Version`을 붙이고 자동 재전송하지 않는다. 같은 의도(명령·사유·연장 시간)로 다시 누를 때만 처음 보낸 키와 본문을 그대로 쓰고, 의도가 바뀌면 새 키를 만든다. `SESSION_VERSION_CONFLICT`면 `GET /sessions/{id}`로 서버 최신값에 맞춘다. `SESSION_ABANDONED`면 되살리지 않는다.
- 로그아웃(`SIGNED_OUT`)하면 Main은 세션 상태를 비운다. 복구 조회 중 새 세션이 시작되면 늦게 온 복구 결과로 덮어쓰지 않는다.
- 앱 재실행 시 서버가 `RUNNING`이면 서버 확정 시간으로 `pauseReason: APP_RESTART` 일시정지한다(꺼져 있던 시간을 추정해 더하지 않음).
- 재개도 알림 확인 기록이 없으면 서버에 요청하지 않는다(결정 022).
- `GET /sessions/active`·`GET /sessions/{id}` 응답 필드는 Notion에 없어 `{ sessionId, status, version, goalTextSnapshot, targetDurationMs, accumulatedActiveMs }`로 읽는다(2026-10-25 확정, 결정 023).
- 목표 시간 도달은 별도 API 없이 heartbeat(`accumulatedActiveMs = targetDurationMs`)로 서버가 판단한다(결정 023).
- 공통 요청 함수는 200을 기대한 요청이 204를 받으면 `parse(null)`로 '없음'을 판단한다.

### 화면 분석 Channel (2026-10-25, Issue #54, 결정 024)

| Channel | 입력 | 성공 data | Backend |
| --- | --- | --- | --- |
| `analysis:installed-apps:list` | `void` | `{ apps: { bundleId, name, icon(data URL \| null), running }[] }` (실행 중인 앱 먼저) | — |
| `analysis:installed-bundle-ids:list` | `void` | `{ bundleIds: string[] }` (아이콘 없이 설치 여부만. 메신저 확인용) | — |
| `analysis:excluded-apps:get` | `void` | `{ apps: { bundleId, name }[] }` | — |
| `analysis:excluded-apps:save` | `{ apps: { bundleId, name }[] }` (최대 50개, 중복 불가) | `{ apps }` | — (이 기기 `userData/excluded-apps.json`에만 저장) |

- 분석 제외 앱은 서버로 보내지 않는다. 서버는 관측 결과의 `guardStatus: EXCLUDED`만 받는다(2단계).
- 세션이 `RUNNING`이면 Main이 1초마다 Swift 도우미(`build/native/focuson-observer`)로 맨 앞 앱을 보고, 같은 화면이 15초 유지되면 관측 1건(`APP_META` / `EXCLUDED` / `PRIVACY_BLOCKED`)을 만든다. Chrome은 관측하지 않는다(Extension 담당). FocusOn 자기 창과 지원하지 않는 브라우저(Safari 등)는 내용 없이 `EXCLUDED`로 만든다.
- 관측은 Main `AnalysisSender`가 바로 `POST /sessions/{id}/analysis-runs`(`Authorization`·`X-Device-Id`)로 보낸다(Issue #56). 본문은 `{ clientRunId(UUID v4), contentSource: APP_META, observedAt, sequence(세션별 1부터, 재시작해도 같은 세션이면 이어서 `userData/analysis-sequence.json`), guardStatus, metadata? }`이고 제외·민감이면 `metadata`를 넣지 않는다. 다시 보내거나 쌓지 않고, `TOO_MANY_REQUESTS`면 60초 쉰다. Renderer IPC는 없다.
- 세션이 `RUNNING`일 때 10초마다 화면 기록 권한을 확인한다. 꺼졌으면 `SessionRuntime`이 바로 `AUTO_PAUSED`(오류 `LOCAL_SCREEN_PERMISSION_REVOKED`)로 멈추고 `POST /sessions/{id}/local-events` `{ localEventCode, occurredAt }`(`Authorization`·`X-Device-Id`)을 보낸다. 일시 실패는 다음 heartbeat 주기에 다시 보낸다. 권한이 없으면 재개 요청을 보내지 않는다.

Notification은 Renderer가 임의의 문장을 보내는 방식이 아니라 Main이 허용한 `titleCode`와 `bodyCode`를 실제 문구로 변환하는 방식으로 제한한다.

### 화면 OCR (2026-10-26, Issue #71)

- Renderer IPC는 없다. Main이 `APP_META` 결과가 `UNRELATED`·`UNCERTAIN`이고 아직 같은 화면·같은 RUNNING 세션이면, Swift 도우미 `ocr { windowId }`로 그 창 하나만 캡처(`SCScreenshotManager`)해 Vision OCR 글자만 받는다. 이미지는 도우미 밖으로 나오지 않는다.
- 글자는 주소·이메일·전화번호·긴 토큰을 지우고 2,000자로 줄여 `DESKTOP_APP_OCR { metadata, contentPayload: { text } }`로 보낸다. 민감 글자면 `guardStatus: PRIVACY_BLOCKED`만 보낸다. 응답·OCR 사이 화면이 바뀌면 보내지 않는다.
- 순서 번호는 `contentSource`별(`APP_META`·`DESKTOP_APP_OCR`)로 `userData/analysis-sequence.json`에 둔다.

### 화면 위 포키 Channel (2026-10-26, Issue #63)

| Channel | 방향 | 입력·Payload | Backend |
| --- | --- | --- | --- |
| `floating:show` (Event) | Main → 포키 창 | `{ interventionId, kind, level, goalText, say, sub, presentation? }` 또는 `null` | — |
| `intervention:act` | 포키 창 → Main | `{ interventionId, action: RECENTER \| ACK \| REST \| CLOSE \| OPEN_APP \| NOT_OFF_TASK }` → `{ done: true }` | `POST /interventions/{id}/acknowledgements { action: ACKNOWLEDGED \| DISMISSED \| NOT_OFF_TASK }` |

- Main `InterventionWatcher`가 세션 `RUNNING` 동안 10초마다 `GET /sessions/{id}/interventions`를 조회해 처음 보는 `PENDING` 하나를 보여 준다. 채널은 알림 값, 없으면 세션 시작 때 고른 값(`MOLE_UI` 포키 창, `MACOS_NOTIFICATION` 알림, `SOUND` 알림 소리).
- 포키 창은 `/floating/`을 띄운 macOS panel 창(투명·테두리 없음·다른 앱 위·포커스를 빼앗지 않음)이며, 이 창에서 온 `intervention:act`만 받는다. 문구는 Main이 정해 보낸다.
- `kind`는 `OFF_TASK`·`BREAK`·`DISCONNECTED`다. 딴짓 알림의 `presentation`에는 화면 단계와 필요한 좌우 위치 또는 적극 팻말 번호가 담긴다. `null`은 보관한 알림과 Renderer 타이머를 지우는 신호다.
- `RECENTER`·`REST`는 `ACKNOWLEDGED`, `CLOSE`는 `DISMISSED`, 딴짓 알림의 「이것도 공부야」(`NOT_OFF_TASK`)는 오판 신고 `NOT_OFF_TASK`로 기록한다(카메라 알림 제외). 딴짓 알림의 `ACK`는 내려가는 모션 또는 토스트가 끝난 뒤 창만 닫는다. `REST`는 세션을 일시정지하고, 연결 끊김의 `OPEN_APP`은 메인 창을 연다. 기록 실패는 다시 보내지 않는다.
- 알림 목록 응답 형식은 Notion에 필드만 있어 `{ interventionId, type, status, channels }` 배열 또는 `{ interventions: [] }`로 읽는다(백엔드 확인 필요).

### 설정 Channel (2026-10-27, Issue #80, 결정 029)

| Channel | 입력 | 성공 data | Backend |
| --- | --- | --- | --- |
| `settings:focus-settings:save` | `{ interventionLevel, notificationChannels(1개 이상·중복 없음), cameraAnalysisEnabled, breakSuggestionEnabled }` (4개 필드만) | 저장된 전체 값 | `PUT /api/v1/users/me/focus-settings` |
| `settings:excluded-domains:get` | `void` | `{ domains }` | `GET /api/v1/users/me/analysis-excluded-domains` (`X-Device-Id`) |
| `settings:excluded-domains:save` | `{ domains }` (최대 50개, 정규화한 host) | `{ domains }` | `PUT /api/v1/users/me/analysis-excluded-domains` (전체 교체, `X-Device-Id`) |
| `app:theme:get` | `void` | `{ theme: light \| dark \| system }` | — |
| `app:theme:set` | `{ theme: light \| dark \| system }` | `{ theme }` | — (`nativeTheme.themeSource` + `userData/preferences.json`) |
| `settings:consents:get` | `void` | `{ currentVersion, items: [{ type, granted, version, grantedAt, withdrawnAt }] }` | `GET /api/v1/users/me/consents` |
| `settings:screen-consent:set` | `{ granted: boolean }` | 동의 목록 | `PUT /api/v1/users/me/consents/SCREEN_ANALYSIS` (서버 `currentVersion`, `consentSource: DESKTOP_SETTINGS`) 뒤 readiness를 다시 읽어 `onboardingStatus` 반영 |
| `settings:devices:get` | `void` | `{ extension: { deviceId, name, lastUsedAt } \| null }` | `GET /api/v1/devices` 중 `type=EXTENSION`·`linkedDesktopDeviceId`가 이 Desktop인 항목 |
| `settings:extension:unlink` | `{ deviceId }` (숫자 문자열) | 기기 상태 | 이 Desktop에 연결된 Extension일 때만 `DELETE /api/v1/extension-pairings/{id}`(204) 뒤 readiness 반영 (Issue #127) |

- 집중 설정 조회는 기존 `session:focus-settings:get`을 쓴다. 저장은 바꿀 때마다 전체 객체를 보내고, `cameraAnalysisEnabled`는 읽은 값을 그대로 돌려보낸다(카메라 분석 미구현).
- 설정 화면의 제외 사이트 저장은 온보딩 `onboarding:excluded-domains:save`와 달리 `onboarding-readiness` 단계 완료를 기록하지 않는다.
- 화면 모드는 앱 시작 때 창을 만들기 전에 저장값을 적용한다. 파일이 없거나 깨졌으면 `system`이다.

## 보안 규칙

- Preload는 Channel 이름을 인자로 받는 범용 `send(channel, data)`를 노출하지 않는다.
- 기능별 이름이 있는 함수만 `contextBridge`로 노출한다.
- Main은 Sender, Payload Type, Session 상태, 권한을 다시 확인한다.
- Renderer가 전달한 File Path와 URL을 검증 없이 사용하지 않는다.
- Content가 큰 원본 Image·Video·Page Text를 반복 IPC로 전송하지 않는다.

## Event 구독

- 구독 함수는 반드시 해제 함수를 반환한다.
- React Effect Cleanup에서 Listener를 해제한다.
- 같은 Window 재실행으로 Listener가 중복 등록되지 않게 한다.
- Main은 닫히거나 파괴된 Window에 Event를 보내지 않는다.

초기 Event 이름은 `permission:changed`, `session:changed`, `analysis:activity-changed`, `window:floating:visibility-changed`, `auth:session:changed`, `app:update:state-changed`로 사용한다. Event Payload도 `electron/shared/`의 Type으로 제한한다.

## 공식 참고

- [Electron IPC](https://www.electronjs.org/docs/latest/tutorial/ipc)
- [Electron Context Isolation](https://www.electronjs.org/docs/latest/tutorial/context-isolation)
