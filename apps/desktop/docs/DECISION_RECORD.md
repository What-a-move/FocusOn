# Desktop 결정 기록

> Desktop 설계·기술·권한 처리에 관한 합의를 기록한다.
> 기존 결정을 삭제하지 않고 새로운 번호로 추가한다.

## 결정 001 - Desktop 실행 환경

- 결정일: 2026-09-03
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

macOS 전용 Desktop 앱은 Electron + Next.js + React + TypeScript 기반으로 개발한다.

### 결정 이유

Next.js 정적 빌드 기반의 React 화면 기술을 유지하면서 macOS 앱 확인, 화면 캡처, 알림, 권한 처리를 Electron에 연결하기 쉽다.

### 영향 범위

- Renderer 화면 구조
- Main·Preload·Renderer 분리
- macOS 권한 처리
- Extension과의 상태 연결

## 결정 002 - 민감 데이터 기본 처리

- 결정일: 2026-09-03
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

원본 카메라 영상과 원본 화면을 기본 저장하지 않고, 분석에 필요한 상태값과 최소 메타데이터만 사용한다.

### 결정 이유

사용자의 개인정보 노출과 불필요한 저장을 줄이기 위해서다.

### 후속 확인

- [x] 카메라 권한 거부 UX 확정
- [ ] 화면 캡처 데이터의 메모리 처리 범위 확정
- [ ] Server 전송 필드 확정

### 결정 003 - Desktop 중심 학습 세션과 Extension 동기화

- 결정일: 2026-09-05
- 담당 영역: Frontend(`apps`)·Server
- 대상 앱: Desktop·Extension
- 상태: 확정

#### 결정 내용

Desktop이 발급한 일회용 연결 코드를 Extension이 입력해 같은 사용자 기기로 pairing한다. 두 클라이언트는 동일한 학습 세션을 공유하고, 상태와 시간은 Server가 관리한다. Desktop은 학습 시작·카메라·화면 분석을 주로 담당하며 Extension은 타이머 조회와 일시정지·재개·종료 명령을 제공한다.

#### 결정 이유

두 클라이언트가 각자 타이머를 계산하면 시간 차이가 발생할 수 있다. Server를 기준으로 두면 Desktop에서 시작한 세션을 Extension에서 확인하거나, Extension에서 일시정지한 상태를 Desktop에 동일하게 반영하기 쉽다.

#### 고려한 대안

- Desktop과 Extension을 Native Messaging으로 직접 연결하는 방식
- 각 클라이언트가 독립적으로 타이머를 계산하는 방식

#### 후속 확인

- [x] 일회용 연결 코드 기반 Extension pairing 확정
- [ ] 초기 MVP 동기화 방식(API 주기 조회 또는 WebSocket) 확정
- [x] 상태 명령의 idempotency key와 version, Heartbeat 예외 확정

### 결정 004 - 화면 부유형 두더지 피드백

- 결정일: 2026-09-05
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

#### 결정 내용

학습 시작 시 Desktop 화면 위에 떠 있는 두더지 마스코트를 표시한다. 집중 상태에서는 파인 땅에서 한 손으로 팻말을 들고 응원 문구를 보여주고, 집중 이탈 상태에서는 표정·자세·말풍선을 바꿔 복귀를 안내한다. 상단 메뉴 막대 아이콘은 상태 확인·설정·앱 종료를 위한 보조 메뉴로만 사용한다.

#### 결정 이유

분석 결과를 숫자나 경고창만으로 전달하는 대신 FocusOn만의 반복 사용 가능한 화면 부유형 피드백 경험을 제공하기 위해서다.

#### 사용자 설정

- 팻말에 `남은 시간` 표시
- 팻말에 매번 바뀌는 `응원 문구` 표시
- 응원·경고 피드백 표시 여부
- 피드백 강도와 알림 빈도

#### 후속 확인

- [ ] 두더지 상태별 디자인 목록 확정
- [ ] 문구 생성·선택 방식과 금칙어 기준 확정
- [ ] 동일 사이트 재방문 시 문구 강도 기준 확정

## 결정 005 - Electron Build·Loading·배포 방식

- 결정일: 2026-09-13
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

- Main·Preload는 TypeScript Compiler로 `dist-electron/`에 Build한다.
- Renderer는 Next.js Static Export의 `out/`을 사용한다.
- 개발 환경은 `http://127.0.0.1:3000`, Production은 보안 설정된 `app://` Custom Protocol로 Renderer를 연다.
- Packaging은 현재 설치된 electron-builder를 사용한다.
- 배포 시 `arm64`와 `x64`를 각각 Build해 `dmg`와 `zip`을 제공한다.
- 정식 배포는 Developer ID Application 서명, Hardened Runtime, Apple Notarization과 Stapling을 적용한다.
- 자동 Update는 MVP에서 제외한다.

### 결정 이유

현재 설치된 도구를 활용하면서 Main·Preload와 Next.js Renderer의 Build 책임을 분리할 수 있다. Production에서 `file://`보다 접근 범위를 제한한 전용 Protocol을 사용하고, Architecture별 Build를 분리하면 이후 Native Module이 추가될 때 Universal Merge 문제를 줄일 수 있다.

## 결정 006 - Window와 앱 생명주기

- 결정일: 2026-09-13
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

- 앱은 Single Instance로 실행한다.
- Main Window를 닫으면 Window만 숨기고 앱과 학습 세션은 유지한다.
- `Cmd+Q` 또는 명시적인 종료 메뉴에서만 앱을 완전히 종료한다.
- Settings는 MVP에서 Main Window의 `/settings` Route로 구현한다.
- Floating Window는 기본적으로 클릭 가능하며 지정된 Handle에서만 Drag한다.
- 위치는 Display ID와 화면 내부 비율로 저장하고 화면 구성이 바뀌면 Primary Display 안으로 보정한다.

### 결정 이유

학습 세션과 Floating Feedback을 유지하면서 macOS 앱의 일반적인 닫기·종료 동작을 제공하고, 초기 Window 수와 상태 복잡도를 줄이기 위해서다.

## 결정 007 - IPC 오류와 macOS 권한 UX

- 결정일: 2026-09-13
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

- Preload에는 기능별 IPC 함수만 노출하고 범용 Channel 전송 함수를 제공하지 않는다.
- IPC 실패 응답은 `code`와 `retryable`만 전달하며 Renderer가 사용자 안전 문구로 변환한다.
- Camera·Screen Recording·Notification은 실제 사용 직전에 각각 이유를 설명하고 요청한다.
- 권한 거부 시 Timer와 앱은 유지하고 해당 분석 기능만 중지한다.
- 제외 앱 또는 제외 도메인 상태에서는 화면·OCR·AI 콘텐츠 분석을 중지하고 타이머와 동의된 Camera 분석은 유지한다. 민감 화면 `PRIVACY_BLOCKED`에서는 Camera 분석도 중지한다. Notion DR-019 정책을 따른다.

### 결정 이유

Renderer에 내부 오류와 강한 Electron 권한이 노출되는 것을 막고, 사용자가 권한을 이해하고 선택할 수 있게 하기 위해서다.

## 결정 008 - 온보딩 제외 설정 단계와 첫 세션 시간 선택

- 결정일: 2026-10-13
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

- 온보딩에서 분석 제외 사이트 설정 단계를 반드시 보여준다. 사용자가 사이트를 등록하거나 빈 목록으로 건너뛰기를 선택하면 이 단계를 완료하고 온보딩을 끝낼 수 있다. 이후 설정에서 목록을 수정할 수 있다.
- 대시보드 `오늘 학습`의 첫 세션 시간 선택지는 `30분`, `1시간`, `2시간`, `직접 입력`이다. 직접 입력은 `5~300분`으로 제한한다.
- `종료 시간 없이 시작`은 MVP 대시보드 선택지로 제공하지 않는다. 당시에는 저수준 API의 `targetDurationMs = null` 계약을 유지했으나, 2026-10-25 재확인한 세션 생성 정본은 MVP null 거절로 변경됐다. 현재 적용 기준은 루트 `docs/API_CONTRACT.md`다.

### 결정 이유

제외 목록을 설정할 기회를 모든 신규 사용자에게 제공하면서 등록 자체를 강제하지 않고, 확정된 세션 시간 선택지를 로그인·첫 세션 흐름에서 일관되게 사용하기 위해서다.

### 고려한 대안

- 제외 설정 단계를 통째로 생략: 제외 기능을 알아차리지 못할 수 있어 채택하지 않는다.
- 기존 `25·50·90분` 및 무기한 시작 프리셋 유지: 확정된 사용자 선택과 달라 채택하지 않는다.

### 영향받는 파일

- `docs/PROJECT_CONTEXT.md`
- `docs/API_CONTRACT.md`
- `apps/desktop/docs/DECISION_RECORD.md`
- Notion 로그인·기능 카탈로그·Figma 화면 가이드

## 결정 009 - Google 로그인 callback과 인증 IPC 경계

- 결정일: 2026-10-17
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

- Google 인증은 macOS 기본 시스템 브라우저에서 진행하고, Desktop Main이 임시 loopback listener(`http://127.0.0.1:<임시 포트>`)로 authorization code를 받는다.
- Main이 OAuth `state`와 PKCE verifier를 생성·검증하고, code 교환과 토큰 저장을 담당한다. 앱 내부 BrowserView/WebView와 커스텀 URI scheme callback은 사용하지 않는다.
- Renderer는 Preload가 제공하는 이름 있는 인증 함수만 호출한다. 범용 IPC Channel 전송 API는 노출하지 않는다.
- 로그인 상태 조회·로그인 시작·로그아웃은 `auth:session:get`, `auth:google-login:start`, `auth:logout`을 사용한다. 로그아웃은 기존 `POST /api/v1/auth/logout` 계약을 호출한다.
- 로그인 시작은 요청·응답 IPC로 접수하고, 완료·취소·실패·인증 상태 변화는 `auth:session:changed` Event와 `auth:session:get` Snapshot으로 전달한다.
- Renderer에는 화면에 필요한 인증 상태, 사용자 요약, `onboardingStatus`만 전달한다. Token과 OAuth 임시 비밀값은 전달하지 않는다.
- Access Token과 인증된 서버 요청은 Main에서 관리한다. Refresh Token은 macOS Keychain에 저장한다.

### 결정 이유

설치형 앱의 Google 인증을 기본 브라우저로 분리하고, Node.js·macOS 권한을 가진 Main과 웹 UI인 Renderer 사이에 최소 권한 경계를 유지하기 위해서다.

### 영향받는 파일

- `apps/desktop/docs/IPC_CONTRACT.md`
- `apps/desktop/docs/ELECTRON_ARCHITECTURE.md`
- `apps/desktop/docs/features/login-onboarding-auth-flow-PLAN.md`

## 결정 010 - Sandbox Preload 단일 파일 Build

- 결정일: 2026-10-18
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

결정 005의 Main·Preload Build 방향 중 Preload 부분을 구체화한다. Main은 TypeScript Compiler로 컴파일하고, `sandbox: true`인 Preload는 TypeScript 타입 검사 후 esbuild로 공유 런타임 코드를 단일 `.cjs` 파일에 묶는다. 두 결과는 모두 `dist-electron/`에 둔다.

### 결정 이유

TypeScript Compiler만 사용하면 Preload의 상대 경로 import가 런타임에 남아 실제 Electron Sandbox에서 로딩되지 않았다. 단일 파일로 묶으면 Sandbox 보안 설정을 유지하면서 공유 계약 코드를 사용할 수 있다.

### 영향받는 파일

- `apps/desktop/package.json`
- `apps/desktop/scripts/build-electron-preload.cjs`
- `apps/desktop/docs/ELECTRON_ARCHITECTURE.md`

## 결정 011 - Issue #22의 온보딩 완료 경계

- 결정일: 2026-10-19
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

- Issue #22는 Desktop Google 로그인, 인증 상태 복구·갱신·로그아웃, 로그인 성공 후 온보딩 시작 화면 또는 홈 화면 진입까지 구현한다.
- 닉네임 저장, Extension 연결, 권한·동의, 분석 제외 사이트 설정과 온보딩 완료 처리는 별도 Issue에서 구현한다.
- Notion의 전체 온보딩 순서·필수 단계·완료 조건은 바꾸지 않는다. 이번 결정은 Issue의 작업 종료 지점만 정한다.

### 결정 이유

인증을 끝낸 사용자를 올바른 화면으로 보내는 작업과, 이후 여러 온보딩 단계를 구현하는 작업의 완료 기준을 분리하기 위해서다.

### 영향받는 파일

- `apps/desktop/docs/features/login-onboarding-auth-flow-PLAN.md`
- `apps/desktop/docs/NEXT_TASK.md`

## 결정 012 - Google callback 수신의 실패 경계

- 결정일: 2026-10-19
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

- Google 데스크톱 Client ID는 Electron Main의 `FOCUSON_GOOGLE_CLIENT_ID` 환경 변수로 받는다. 값이 없으면 브라우저를 열지 않고 `SERVICE_UNAVAILABLE`을 반환한다.
- Main은 `127.0.0.1` 임시 포트의 기본 주소만 받고 Host·`state`를 검증한다. PKCE verifier와 `state`는 시도마다 새로 만든다. listener는 완료·취소·5분 timeout·앱 종료에 정리한다.
- `{ started: true }`는 브라우저 인증 시작만 뜻한다. Backend code 교환이 없으므로 callback을 받아도 인증 상태를 `SIGNED_IN`으로 만들지 않는다.

### 결정 이유

서버가 준비되기 전에 OAuth 수신 경계를 검증하면서도 실제 로그인 성공이나 Token 발급을 가장하지 않기 위해서다.

### 영향받는 파일

- `apps/desktop/electron/main/google-oauth.cts`
- `apps/desktop/electron/main/auth-ipc.cts`
- `apps/desktop/docs/IPC_CONTRACT.md`

## 결정 013 - Google code 교환의 redirectUri 계약

- 결정일: 2026-10-19
- 담당 영역: Frontend(`apps`)·Backend(`server`)
- 대상 앱: Desktop·Backend
- 상태: 확정

### 결정 내용

- Desktop Main은 Google 인증 요청에 사용한 `http://127.0.0.1:<임시 포트>` 주소를 `redirectUri`로 보관하고, callback의 `state` 일치를 검증한다.
- `POST /api/v1/auth/google/exchange`에는 `authorizationCode`, `codeVerifier`, `state`, `redirectUri`, `device`를 보낸다.
- Backend는 `redirectUri`를 loopback 기본 주소로 제한하고 서버 설정의 Desktop Google Client ID, code, verifier, 동일한 `redirectUri`를 Google token endpoint에 전달한다. 반환된 Google ID token을 검증한 뒤 FocusOn 토큰을 발급한다.
- Backend가 이전 `state`를 저장하지 않았다면 요청에 담긴 `state`만으로 일치 여부를 검증했다고 간주하지 않는다.

### 결정 이유

Google token endpoint는 code 교환에 최초 인증 요청의 `redirect_uri`를 요구한다. Desktop의 임시 포트는 시도마다 달라지므로 Desktop이 정확한 주소를 Backend에 전달해야 한다.

### 영향받는 문서

- Notion `POST /api/v1/auth/google/exchange`, `인증 · 토큰 · 디바이스 정책`
- `docs/API_CONTRACT.md`
- `apps/docs/AUTH_SESSION_FLOW.md`
- `apps/desktop/docs/features/login-onboarding-auth-flow-PLAN.md`
- `server/docs/CONTEXT.md`, `server/docs/NEXT_TASK.md`

## 결정 014 - Desktop 인증 토큰 저장과 서버 요청 경계

- 결정일: 2026-10-19
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

- `@napi-rs/keyring`의 비동기 API로 Refresh Token 원문을 macOS Keychain에 직접 저장한다. Backend origin별로 Keychain 항목을 분리한다.
- Access Token은 Electron Main 메모리에만 둔다. 인증 API 요청과 응답 검증도 Main에서 처리하며 Renderer에는 `AuthSessionSnapshot`만 전달한다.
- `FOCUSON_API_BASE_URL`은 HTTPS 또는 로컬 개발용 loopback HTTP origin만 허용한다. 설정이 없으면 Google 브라우저 인증을 시작하지 않는다.
- Google code 교환 성공이라도 Keychain 저장이 실패하면 `SIGNED_IN`으로 전이하지 않는다. 앱 재실행 때 저장된 Refresh Token을 1회 회전하고 `auth/me`를 조회한다.
- 로그아웃은 Backend 응답 `204` 또는 명시적 재로그인 오류가 확인된 뒤 Keychain을 비운다(결정 026). 네트워크·서버 오류라면 토큰을 유지한다.

### 결정 이유

Refresh Token을 Keychain에만 보관한다는 Notion 정책과 Renderer에 토큰을 노출하지 않는 IPC 계약을 지키면서, 서버 인증 API가 없는 동안에도 성공을 가장하지 않기 위해서다.

### 영향받는 파일

- `apps/desktop/electron/main/auth-api.cts`, `auth-service.cts`, `auth-keychain.cts`, `desktop-identity.cts`
- `apps/desktop/electron/main/index.cts`, `auth-ipc.cts`
- `apps/desktop/.env.example`, `apps/desktop/package.json`

## 결정 015 - 온보딩 완료와 대시보드 목표 설정 경계

- 결정일: 2026-10-21
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop·Extension
- 상태: 확정

### 결정 내용

- 온보딩 순서는 닉네임 → Extension 연결 → 필수 권한·동의 → 분석 제외 사이트 설정이다.
- 분석 제외 사이트는 저장하거나 빈 목록 건너뛰기를 선택할 수 있다. 두 경우 모두 설정 단계를 완료한 것으로 기록한다.
- 필수 단계 완료 후 대시보드로 이동한다. 목표 입력·AI 명확성 확인·시간·개입 설정은 대시보드 `오늘 학습`에서 시작하며 온보딩 완료 상태에 포함하지 않는다.
- 앱 재실행 뒤 이어갈 단계는 `GET /api/v1/users/me/onboarding-readiness`의 `currentStep`으로 복구한다. 앱 시작·복귀 때 Desktop Main은 로컬 필수 권한을 다시 확인하고 서버에 갱신한다.
- Extension 연결 상태는 서버 pairing, 필수 동의는 서버 consent 기록으로 판정한다. 클라이언트가 완료 상태를 임의로 표시하지 않는다.
- 카메라 동의는 선택 사항이며 온보딩 완료를 막지 않는다. 알림 권한은 결정 018(2026-10-23)에 따라 필수다.

### 결정 이유

필수 계정·기기·권한 준비와 학습 세션 구성을 분리하고, 앱이 종료된 뒤에도 사용자가 마지막 미완료 단계부터 이어갈 수 있게 한다. 빈 제외 목록은 미방문과 건너뛰기를 나타내므로 완료 marker를 별도로 보관한다.

### 영향받는 문서

- Notion `로그인 → 학습 목표 설정`
- Notion `GET /api/v1/users/me/onboarding-readiness`
- Notion `PUT /api/v1/users/me/onboarding-readiness`
- `docs/PROJECT_CONTEXT.md`, `docs/API_CONTRACT.md`
- `apps/desktop/docs/CONTEXT.md`, `NEXT_TASK.md`
- `apps/extension/docs/CONTEXT.md`, `NEXT_TASK.md`

## 결정 016 - 온보딩 macOS 권한 IPC 구현 방식

- 결정일: 2026-10-22
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정

### 결정 내용

- `IPC_CONTRACT.md`의 확정 Channel(`permission:screen:get-status`, `permission:screen:open-settings`, `permission:camera:get-status`, `permission:camera:request`, `notification:show`)을 그대로 구현하고 Type은 `electron/shared/permission-contract.cts`에 둔다. Sender 검증은 인증 IPC와 같은 `isTrustedAuthSender`를 쓴다.
- 화면 기록은 가짜 요청 API를 만들지 않는다. 허용 전에는 캡처 목록을 조회해 시스템 설정 목록에 앱이 나타나게 한 뒤 설정 화면을 연다. 처음 실행한 앱도 `denied`로 보고될 수 있다(#493).
- 카메라는 `not-determined`일 때만 OS 허용 창을 띄운다. 이미 거부했으면 상태만 돌려준다.
- macOS는 알림 허용 상태를 조회할 수 없으므로 온보딩에서는 Main이 정한 code의 시험 알림을 보내 허용 창을 띄우고, 화면에는 허용 여부를 단정하지 않고 `요청했어요`로 표시한다.
- 개발 실행에서만 `FOCUSON_DEV_START_PATH`로 첫 화면 경로를 지정할 수 있다. 같은 앱 출처 경로만 허용하고 패키징 앱에서는 무시한다.

### 결정 이유

실제 macOS 동작을 그대로 보여 주고, OS가 알려 주지 않는 상태(화면 기록 요청 여부·알림 허용)를 화면에서 성공으로 꾸미지 않기 위해서다.

### 영향받는 파일

- `apps/desktop/electron/main/permission-ipc.cts`, `electron/shared/permission-contract.cts`, `electron/preload/index.cts`, `electron/main/index.cts`
- `apps/desktop/features/onboarding/onboarding-api.ts`, `PermissionsStep.tsx`
- `apps/desktop/docs/IPC_CONTRACT.md`, `MACOS_PERMISSION_FLOW.md`

## 결정 017 - 온보딩 Backend 연결 구조

- 결정일: 2026-10-22
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정 (실제 Backend 왕복 QA 전)

### 결정 내용

- 온보딩 Backend 호출은 Renderer가 직접 하지 않고 Main `OnboardingService`가 Desktop 토큰으로 처리한다. 공통 토큰 처리는 `AuthService.authorizedRequest` 하나로 모은다.
- Notion API에 닉네임 중복 확인 전용 endpoint가 없으므로, 화면의 `중복 확인`은 `PUT /users/me/profile` 저장 요청이며 409 `PROFILE_NICKNAME_DUPLICATE`로 중복을 알린다. 성공하면 다음 단계에서 다시 저장하지 않는다.
- Extension 연결 완료는 별도 알림 채널이 없어 Extension 단계에서 3초마다 `onboarding-readiness`의 `extensionLinked`를 확인한다.
- 동의 저장 버전은 `GET /users/me/consents`의 `currentVersion`을 쓰고, 응답에 없을 때만 `2026-09-17`을 쓴다. 출처는 `ONBOARDING`이다(2026-10-22 변경, 결정 019 확정).
- 앱 진입 시 `onboarding-readiness.currentStep`으로 이어갈 화면을 정한다. 조회 실패 시 첫 단계로 보내며, 각 저장은 서버가 다시 검증한다.

### 결정 이유

토큰을 Main에만 두는 기존 인증 경계를 지키면서, 서버 계약이 없는 기능(중복 확인·연결 완료 알림)을 임의 API로 만들지 않기 위해서다.

### 영향받는 파일

- `apps/desktop/electron/main/auth-service.cts`, `auth-api.cts`, `onboarding-service.cts`, `onboarding-ipc.cts`, `index.cts`
- `apps/desktop/electron/shared/onboarding-contract.cts`, `auth-contract.cts`, `electron/preload/index.cts`
- `apps/desktop/features/onboarding/*`, `app/page.tsx`

## 결정 018 - 알림 권한 필수와 확인 방식

- 결정일: 2026-10-23
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정 (사용자 결정)

### 결정 내용

- 알림 권한은 필수다. 온보딩 권한 확인 화면은 화면 기록과 알림이 모두 준비되어야 다음 단계로 넘어간다.
- macOS가 알림 허용 상태를 알려 주지 않으므로 시험 알림을 보내고 사용자가 `보였어요`를 눌렀을 때만 준비됨으로 본다. 화면에 허용 여부를 단정해 표시하지 않는다.
- 서버 준비 상태에는 알림 필드가 없어 이 조건은 Desktop 화면에서 확인한다. 서버에도 기록하지 않는다(2026-10-24 확정, 결정 019).
- 결정 016의 "알림은 `요청했어요`로만 표시" 부분을 이 결정으로 대체한다.

### 결정 이유

알림은 집중 이탈 안내의 핵심 경로라 필수로 둔다. OS가 상태를 주지 않는 상황에서 성공을 꾸미지 않으려면 사용자의 직접 확인이 가장 정확하다.

### 영향받는 파일

- `apps/desktop/electron/main/permission-ipc.cts`, `electron/shared/permission-contract.cts`, `electron/preload/index.cts`
- `apps/desktop/features/onboarding/PermissionsStep.tsx`, `onboarding-api.ts`, `onboarding.css`
- `FocusOn-design/onboarding.html`, `apps/desktop/docs/MACOS_PERMISSION_FLOW.md`

## 결정 019 - Backend·AI·기획 확인 항목 확정

- 결정일: 2026-10-24
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정 (사용자 결정, Notion 반영)

### 결정 내용

- `GET /users/me/consents` 응답은 `{ currentVersion, consents: [{ consentType, isGranted, consentVersion, grantedAt, withdrawnAt }] }`다. 현재 `OnboardingService.parseConsents`와 같다.
- 알림 준비 상태는 서버 `onboarding-readiness`에 기록하지 않는다. 세션 시작 때 막는 방식은 결정 022로 바뀌었다(서버가 아니라 Desktop이 막음).
- MVP 온보딩은 제외 사이트(도메인)만 저장한다. 제외 앱은 다음 단계로 미루며, 정할 때 bundleId 문자열 배열(전체 교체)로 제안한다.
- 권한 목록에서 "macOS 활성 앱 확인"을 뺀다. 앞에 띄운 앱 이름 확인은 macOS 권한이 필요 없다.
- 개입 임계값은 정책 `v1`로 서버에서만 관리한다. Desktop은 판단 결과만 받고 숫자를 들고 있지 않는다. 세션에는 `interventionPolicyVersion`으로 고정된다.
- 세션 시작 요청(`POST /sessions`)에는 기기 시간대 IANA 이름(`Intl.DateTimeFormat().resolvedOptions().timeZone`)을 `timeZone`으로 보낸다. 서버는 IP로 추정하지 않고, 값이 없거나 이상하면 `Asia/Seoul`을 쓴다. 시작·종료·일시정지 시각은 서버 시계(UTC)로 확정한다.
- 학습 정리 `keyConcepts`는 리포트 설계서 5.3의 `{ name, briefExplanation, sessionEvidence }`(최대 5개)다. 근거가 부족하면 `INSUFFICIENT_DATA` 상태다.

### 결정 이유

확인 대기로 남아 있던 항목을 Frontend 추천안으로 확정해 Desktop 구현 기준을 하나로 맞춘다.

### 영향받는 파일

- `apps/desktop/electron/main/onboarding-service.cts` (변경 없음, 기준 확인)
- `apps/desktop/docs/MACOS_PERMISSION_FLOW.md`, `docs/features/onboarding-flow-PLAN.md`, `docs/NEXT_TASK.md`
- 이후 세션 시작·리포트 구현 시 이 결정을 따른다.

## 결정 020 - 일간 리포트 세션 항목과 목표 확인 요청 형식

- 결정일: 2026-10-24
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정 (사용자 결정, Notion API 명세 반영)

### 결정 내용

- `GET /api/v1/reports/daily`의 `sessions[]` 항목은 `{ sessionId, goalTextSnapshot, startedAt, endedAt, accumulatedActiveMs }`다. ERD `learning_sessions` 컬럼 이름을 따른다. 홈 지난 목표가 쓴다.
- `POST /api/v1/goals/clarify` 요청은 `{ goalText, conversationTurn, clarificationSessionId?, previousAnswers: [{ question, answer }] }`, 응답은 기존 필드에 `clarificationSessionId`를 더한다(AI 분석 계약 3.2와 같은 필드). 저장(`POST /goals`)에도 같은 `clarificationSessionId`를 보낸다.
- Desktop은 목표 확인 POST를 자동 재전송하지 않는다. AI 재시도(1초 → 3초, 최대 2회)는 Backend가 맡고, 최종 실패면 Desktop이 수동 확정을 보여 준다.

### 결정 이유

API 명세에 항목 필드와 질문 답 전달 방법이 없어 화면을 만들 수 없었다. 이미 정한 ERD 이름과 AI 계약 필드를 재사용해 새 이름을 만들지 않는다.

### 영향받는 파일

- `apps/desktop/electron/shared/report-contract.cts`, `goal-contract.cts`
- `apps/desktop/electron/main/report-ipc.cts`, `goal-ipc.cts`
- `apps/desktop/docs/IPC_CONTRACT.md`, `features/dashboard-home-PLAN.md`, `features/goal-setting-PLAN.md`

## 결정 021 - 세션 시작 요청 형식

- 결정일: 2026-10-24
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정 (사용자 결정, Notion `POST /api/v1/sessions` 반영)

### 결정 내용

- `POST /api/v1/sessions` 본문은 `{ goalId, targetDurationMs, timeZone, sessionOptions: { interventionLevel, notificationChannels, cameraAnalysisEnabled }, startReadiness: { screenAnalysisReady } }`다. 헤더는 `Idempotency-Key`·`X-Device-Id`.
- `sessionOptions`는 focus-settings와 같은 필드 이름을 쓰고 `breakSuggestionEnabled`는 넣지 않는다.
- `startReadiness`는 Main이 확인한 화면 기록 상태만 보낸다. 알림은 서버에 기록하지 않는다(결정 019와 같은 이유).
- `targetDurationMs`는 5~300분(분 단위)만 보낸다. MVP에는 종료 없는 세션이 없어 명세의 null 설명을 지웠다.
- 시작 요청은 자동 재전송하지 않고, 같은 선택으로 다시 누르면 같은 `Idempotency-Key`를 보낸다.

### 결정 이유

Notion에 `sessionOptions and startReadiness` 이름만 있어 화면을 만들 수 없었다. 이미 정한 focus-settings 필드와 알림 미기록 결정을 재사용한다.

### 영향받는 파일

- `apps/desktop/electron/shared/session-contract.cts`, `electron/main/session-ipc.cts`, `electron/main/auth-service.cts`
- `apps/desktop/features/session/`, `docs/IPC_CONTRACT.md`, `docs/features/session-setup-PLAN.md`

## 결정 022 - 알림 준비는 Desktop이 막고 서버는 검증하지 않음

- 결정일: 2026-10-25
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정 (사용자 결정, Notion 반영)

### 결정 내용

- `startReadiness`에는 화면 기록 상태만 보내므로 서버는 알림 준비 여부를 알 수 없다. 서버는 알림 권한을 검증했다고 처리하지 않고, `SESSION_START_REQUIREMENT_MISSING`의 누락 항목은 `SCREEN_PERMISSION`·`EXTENSION_LINK`뿐이다.
- Desktop은 사용자가 시험 알림을 보고 누른 `보였어요`/`안 보였어요`를 Main이 `userData/notification-readiness.json`에 기록한다(온보딩 권한 화면, 세션 설정 화면).
- `SessionService.start`는 기록이 없거나 `안 보였어요`면 서버에 요청하지 않고 `LOCAL_NOTIFICATION_NOT_CONFIRMED`를 돌려준다. 세션 설정 화면은 그 자리에서 시험 알림 → 확인(안 보이면 시스템 설정 › 알림) 흐름을 보여 준다.
- 세션 시작 헤더는 `Authorization`·`Idempotency-Key`·`X-Device-Id` 세 개다. `Authorization`은 `AuthService.authorizedRequest`가 모든 인증 요청에 붙인다.

### 결정 이유

macOS는 앱에 알림 허용 상태를 알려 주지 않는다. 서버가 검증한다고 적어 두면 실제로는 아무도 막지 않는 빈틈이 생기므로, 사용자 확인을 기록한 Desktop이 시작을 막는다.

### 한계

- 사용자가 확인 뒤 시스템 설정에서 알림을 끄면 Desktop도 알 수 없다. macOS가 상태 API를 주면 그걸로 바꾼다.

### 영향받는 파일

- `apps/desktop/electron/main/notification-readiness.cts`, `permission-ipc.cts`, `session-ipc.cts`, `index.cts`, `electron/shared/permission-contract.cts`, `preload/index.cts`
- `apps/desktop/features/onboarding/PermissionsStep.tsx`, `onboarding-api.ts`, `features/session/`

## 결정 023 - 집중 세션 조회·목표 도달·재개 형식

- 결정일: 2026-10-25
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 상태: 확정 (사용자 결정, Notion API 명세 반영)

### 결정 내용

- `GET /api/v1/sessions/active`(없으면 204)·`GET /api/v1/sessions/{id}` 응답 data는 `{ sessionId, status, version, goalTextSnapshot, targetDurationMs, accumulatedActiveMs }`다(상세는 `interventionPolicyVersion` 포함).
- 목표 시간에 닿으면 Desktop이 누적을 멈추고 사용자 확인(끝내기·연장)을 기다리며, heartbeat는 `accumulatedActiveMs = targetDurationMs`로 계속 보낸다. 서버는 이 값으로 `AWAITING_END_CONFIRMATION`을 판단하고 별도 전이 API는 없다.
- `POST /sessions/{id}/resume` 본문은 `{ readiness: { screenAnalysisReady } }`다. Chrome 연결은 서버가 직접 확인하고, 알림은 보내지 않는다(결정 022).
- heartbeat는 10초마다 보낸다. 처음에는 20초로 정했으나 정본(학습 세션 설계서·세션 상태 전이 정책)이 10초라 2026-10-25에 10초로 통일했다.
- MVP에서 세션 명령(일시정지·재개·연장·종료)과 heartbeat는 Desktop만 보낸다. Chrome Extension 팝업은 표시만 한다(Extension 결정 012).

### 결정 이유

Notion에 조회 응답 필드와 목표 도달 전이 방법이 없어 앱 재실행 복구와 시간 종료 처리를 만들 수 없었다. 새 API 없이 이미 있는 heartbeat로 판단해 계약을 늘리지 않는다.

### 영향받는 파일

- `apps/desktop/electron/main/session-runtime.cts`, `electron/shared/session-contract.cts`, `electron/main/auth-api.cts`(204 처리)
- `apps/desktop/docs/IPC_CONTRACT.md`, `docs/features/focus-session-PLAN.md`

## 결정 024 - 화면 분석 수집·전송 방식

- 결정일: 2026-10-25
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop (Extension 결정 013과 함께)
- 상태: 확정 (사용자 결정, Notion 화면 분석·AI 분석 계약·Chrome·macOS 권한 정책·`POST /sessions/{id}/analysis-runs` 반영). 백엔드·AI·PM에 통보함.

### 결정 내용

- Desktop은 Chrome 밖의 앱을 맡는다. 맨 앞 앱이 Chrome이면 관측·전송하지 않고 Extension에 맡긴다.
- MVP는 macOS + Chrome만 지원한다. Chrome이 아닌 브라우저(Safari·Arc·Edge 등)와 FocusOn 자기 창은 15초 유지 뒤 `guardStatus: EXCLUDED`만 보낸다(앱 이름·창 제목·OCR 없음). 아무것도 보내지 않으면 서버가 직전 판정(UNRELATED 등)을 이어 가 이탈로 셀 수 있기 때문이다. 리포트에는 분석 제외 시간으로 잡히고, 다른 브라우저에서의 이탈은 감지하지 못한다(MVP 제한, 2026-10-25 추가).
- Swift 도우미 프로세스를 앱에 넣는다. Main이 띄우고 JSON 줄 단위로 통신한다. 도우미가 맨 앞 앱(`NSWorkspace`)·창 제목(`CGWindowList`)을 확인하고, 대상 창 하나만 캡처(`SCScreenshotManager`)해 Apple Vision으로 OCR한다. 캡처 이미지는 도우미 메모리에서만 다루고 OCR 직후 버린다. Node·Renderer에는 텍스트만 넘긴다.
- 창 하나만 캡처하므로 Floating Poki가 이미지에 들어가지 않는다. 지원 macOS는 14 이상이다.
- 먼저 `APP_META`만 보낸다. 결과가 `RELATED`면 확정하고, `UNRELATED`·`UNCERTAIN`이면 항상 `DESKTOP_APP_OCR`로 다시 보내 그 결과로 확정한다(2026-10-26 변경). 정확도 테스트에서 정보가 부족한 제목에도 AI가 `UNRELATED`를 낸 경우가 있어, 메타데이터만으로는 관련 없음을 확정하지 않는다. 서버도 메타데이터만 근거인 `UNRELATED`는 이탈 시간에 넣지 않는다. OCR 텍스트는 최대 2,000자, 이메일·전화번호·긴 토큰 형태 문자열은 지운다.
- 늦게 도착한 이전 AI 결과는 최신 상태를 덮지 않는다(2026-10-26). 관측마다 번호를 붙이고, 응답이 지금 화면의 관측이 아니면 화면에 반영하지 않으며 그 응답으로 다음 단계도 보내지 않는다. 예: 화면 A의 2차 요청 중 제외 대상으로 옮겨 `EXCLUDED`를 보냈다면, 늦게 온 A 결과는 버린다. 서버도 같은 기기에서는 `contentSource`와 관계없이 `observedAt`이 가장 늦은 관측을 현재 상태로 본다(AI 분석 계약 8).
- 앱·창 제목이 바뀌고 15초 유지되면 보낸다. 같은 화면은 다시 보내지 않고, 같은 창의 내용 변경은 최대 30초에 한 번 보낸다.
- 분석 제외 앱은 MVP에 포함한다. 번들 ID 목록을 Desktop 로컬 파일에만 저장하고 서버에 보내지 않는다. 설정(분석·권한)과 온보딩 제외 단계(선택)에서 고른다. 맨 앞 앱이 제외 앱이면 `guardStatus: EXCLUDED`만 보낸다.
- 민감 화면은 고정 민감 앱 목록·창 제목 단어로 관측 전에, OCR 텍스트 패턴으로 보내기 전에 걸러 `guardStatus: PRIVACY_BLOCKED`로 보낸다.
- 관측 전송(2026-10-25, Issue #56): 관측마다 새 `clientRunId`, 세션별 `sequence`, `contentSource: APP_META`로 보낸다. 실패하면 다시 보내지 않고 쌓지 않는다(서버가 기록하지 못한 시간은 판단 보류와 같다). 429는 60초 쉰다.
- 진행 순서(2026-10-25): 메인 흐름을 먼저 잇는다. 2단계 Desktop 전송 → 3단계 Extension 탭·DOM → 4단계 개입 표시 → 5단계 Desktop OCR(정확도 보강).
- 개입은 10초마다 `GET /sessions/{id}/interventions`로 조회해 Floating Poki·macOS 알림으로 표시하고 `POST /interventions/{id}/acknowledgements`로 기록한다.
- 세션 중 화면 기록 권한 철회는 10초마다 권한 확인 + 캡처 실패로 감지하고, 즉시 로컬 타이머를 멈춘 뒤 `local-events`에 `LOCAL_SCREEN_PERMISSION_REVOKED`를 보낸다.

### 결정 이유

알림 판단은 서버 Policy Engine만 하므로 클라이언트는 최소 정보를 정확히 걸러 보내는 데 집중한다. 화면 변화 때만 보내 분당 8회 제한과 AI 비용을 지키고, 원본 이미지를 Node 밖 도우미에 가둬 개인정보 노출 범위를 줄인다. 제외 앱 목록은 그 자체가 민감할 수 있고 기기마다 달라 서버에 두지 않는다.

### 서버 쪽 전제 (통보함)

- `analysis-runs` 요청에 `metadata`·`guardStatus`, 응답에 `reasonCode`를 추가한다.
- Policy Engine은 새 관측 전까지 마지막 판정이 계속된다고 보고 heartbeat마다 이탈 시간을 다시 계산한다.

## 결정 025 - 서버 계약 타입은 shared-types로 공유한다 (타입만)

- 결정일: 2026-10-26
- 담당 영역: Frontend(`apps`)·Shared(`packages/shared-types`)
- 대상 앱: Desktop·Chrome Extension
- 상태: 확정 (Issue #69)

### 결정 내용

- 두 앱이 함께 쓰는 서버 계약 타입(`Relation`, `ContentSource`, `GuardStatus`, `ReasonCode`, `SessionStatus`, `AnalysisRunRequest`·`AnalysisRunResponse`)은 `@focuson/shared-types`에 두고 `import type`으로만 가져온다. 기존 이름(`SessionStatus`, `GuardStatus`, `RunBody`, `AnalysisRun`)은 각 앱에서 다시 내보내 사용처를 바꾸지 않았다.
- 확인(parse) 함수·허용 값 배열 같은 **실행 코드는 공유하지 않고** 각 앱에 둔다.

### 결정 이유

같은 계약을 두 앱이 따로 적으면 계약이 바뀔 때 한쪽을 놓친다. 다만 `shared-types`는 빌드 없이 TS 원본을 내보내므로, Desktop Main(`.cjs`)이나 Extension `node --test`에서 실행 값을 가져오면 깨진다. `import type`은 컴파일 때 사라져 이 문제가 없다(빌드 결과에 `shared-types` 참조가 남지 않음을 확인).

### 영향받는 파일

- `packages/shared-types/src/index.ts`
- `electron/shared/session-contract.cts`, `electron/main/screen-observer.cts`, `electron/main/analysis-sender.cts`

## 결정 026 - 로그아웃 도중 Access Token 만료 처리

- 결정일: 2026-10-26 / 상태: 기존 로그인 계약의 버그 수정 / Issue #59·PR #60.
- AuthApiClient는 logout의 모든 401을 성공으로 바꾸지 않고 서버 오류 code를 전달한다.
- AuthService는 유효한 token으로 logout을 먼저 요청하고, 서버 AUTH_ACCESS_TOKEN_EXPIRED에는 single-flight refresh 뒤 logout을 한 번만 재시도한다. 두 번째 만료·알 수 없는 401·네트워크/서버 실패는 성공 표시와 Keychain 삭제를 하지 않는다.
- 204 또는 명시적 AUTH_RELOGIN_REQUIRED·AUTH_TOKEN_REUSE_DETECTED·AUTH_OAUTH_REAUTH_REQUIRED만 로컬 정리를 완료한다. API 형식과 서버 계약은 그대로다.
- 실제 만료 JWT/서버/Keychain QA에서 401→refresh200→logout204와 연결 Extension 폐기·활성 기기 슬롯 반환을 확인했다. 실제 Google 인증 완료를 뜻하지 않는다.

## 결정 027 - 세션 결과 summary 응답은 제안 형식으로 받고 빠진 값은 "기록 없음"으로 둔다

- 결정일: 2026-10-27 / 상태: 제안 (백엔드 확인 대기) / Issue #73.
- Notion 리포트 설계서 3.1에는 시간 필드 이름만 있어, `GET /sessions/{id}/summary`를 `sessionId`·`goalSnapshot`·`targetDurationMs`·`accumulatedActiveMs`(필수)와 `status`·`startedAt`·`endedAt`·`totalPausedMs`·`related/unrelated/uncertainDurationMs`·`extensionCount`·`extendedDurationMs`·`pauseCount`·`autoPauseCount`·`autoPauseReasons[]`·`interventionCount`(선택)로 받는다.
- 필수 값이 없으면 조회 실패로 보고, 선택 값이 없거나 형식이 다르면 null로 두어 화면에 "기록 없음"으로 표시한다. 흐름 막대는 관련·무관·보류 세 값이 모두 있을 때만 그린다.
- 분석 안 됨 시간과 목표 활동 비율은 Desktop이 계산한다(설계서 3.2). 학습 정리는 `/learning-summary`로 따로 받는다.
- 이유: 백엔드가 일부 필드만 먼저 내려도 화면이 열리게 하고, 거짓 값을 만들지 않기 위해서다. 백엔드가 이름을 바꾸면 `parseSessionSummary`만 고친다.
- 영향받는 파일: `electron/shared/report-contract.cts`, `electron/main/report-ipc.cts`, `features/report/*`

## 결정 028 - 인증 작업은 한 줄로 세우고 요청마다 시작 로그인 세대를 확인한다

- 결정일: 2026-10-27 / 상태: 확정 (버그 수정) / Issue #77, 원 검토 #74·팀원 수정안 PR #75.
- Keychain 읽기·쓰기·삭제, Google 교환, 토큰 갱신, 로그아웃은 `runAuthOperation` 큐에서 하나씩 실행한다. 일반 API 요청 전체를 줄 세우지는 않는다.
- 복구(restore)도 같은 single-flight 갱신 경로(`refreshTokens`)를 쓴다.
- 모든 인증 요청은 시작할 때의 로그인 세대(generation)를 기록하고 전송 전·응답 후·재시도 전에 확인한다. 세대가 바뀌었으면 `AUTH_RELOGIN_REQUIRED` 실패로 돌려주고 새 로그인의 토큰·화면은 건드리지 않는다.
- 일반 요청의 재로그인 오류(`AUTH_RELOGIN_REQUIRED`·`AUTH_TOKEN_REUSE_DETECTED`·`AUTH_OAUTH_REAUTH_REQUIRED`)는 현재 로그인일 때만 정리한다. 네트워크·503·알 수 없는 401은 토큰을 유지한다.
- 자동 갱신 중 Keychain 읽기·쓰기가 실패하면 메모리 토큰을 버리고 `OFFLINE`으로 바꾼다. 이 상태의 인증 요청은 다시 복구하기 전까지 `AUTH_RELOGIN_REQUIRED`로 실패한다.
- 이유: "요청을 시작할 때의 로그인 = 지금 로그인인가?"를 Google 교환에서만 확인해 5가지 경쟁이 생겼다. 서버 API·IPC 형식은 바꾸지 않는다.
- 영향받는 파일: `electron/main/auth-service.cts`, `electron/main/auth-ipc.cts`, `tests/electron/auth-races.test.cjs`

## 결정 029 - 설정 화면은 집중·분석·권한·화면 탭만 먼저 만들고 계약에 없는 값은 넣지 않는다

- 결정일: 2026-10-27 / 상태: 확정 (사용자 결정) / Issue #80.
- 범위: `settings.html`의 5개 탭 중 집중·분석·권한·화면만 만든다. 계정(D25)·기기 연결(D24)은 다음 Issue에서 만들고, 그전에는 탭 자체를 보여 주지 않는다.
- 시안의 `기본 집중 시간`은 focus-settings에 필드가 없어 넣지 않는다. 시안 선택지(25·50·90분)도 세션 시간 계약(30분·1시간·2시간·직접)과 다르다. 필요하면 백엔드에 필드 추가를 먼저 묻는다.
- 권한 목록은 Desktop이 직접 확인할 수 있는 화면 기록·알림만 보여 준다. `Chrome 페이지 분석`은 Extension 사이트 권한이고 `활성 앱 확인`은 macOS 권한이 필요 없다. 카메라 분석 스위치는 카메라 분석이 구현될 때 넣는다.
- 집중 설정은 바꿀 때마다 `PUT focus-settings`로 전체 객체를 저장하고 실패하면 되돌린다. 읽지 못하면 기본값을 보여 주거나 저장하지 않는다.
- `FocusSettings` 타입에 `breakSuggestionEnabled`를 넣고, 세션 시작용 `SessionOptions`(3개 필드)와 나눴다. GET 응답에 휴식 제안이 없으면 형식 오류다(Notion GET 응답 필드).
- 화면 모드는 Main이 `nativeTheme.themeSource`로 앱 전체에 적용하고 이 기기에만 저장한다. 기존 CSS의 `prefers-color-scheme`이 그대로 따라간다.
- 영향받는 파일: `electron/shared/settings-contract.cts`, `electron/main/settings-ipc.cts`, `electron/shared/session-contract.cts`, `features/settings/*`, `features/dashboard/AppSidebar.tsx`

## 결정 030 - Main 공용 로거는 허용 필드만 남기고, 서버 요청 한 곳에서 traceId를 붙인다

- 결정일: 2026-10-29 / 상태: 확정 (PM 확정 Notion 모듈 연동 로깅 규칙) / Issue #101.
- 로거는 `electron/main/logger.cts` 하나다. JSON 한 줄을 `userData/logs/focuson.log`에 쌓고 1MB를 넘으면 `focuson.1.log`로 넘긴다. 개발 중에는 터미널에도 찍는다.
- 마스킹은 허용 목록 방식이다. 목록 밖 필드는 버리고 `title`·`windowTitle`·`pageTitle`·`text`는 글자 수로만 바꾼다. 차단 목록 방식은 새 필드가 생길 때마다 빠뜨릴 수 있어 쓰지 않는다.
- 모든 서버 요청이 지나가는 `AuthApiClient.call`·`logout`에서 `X-Trace-Id`를 붙이고 `api.*`(분석은 `decision.*`) OUT·IN·fail을 남긴다. `authorizedRequest`는 재시도·토큰 갱신 뒤 재전송에 같은 traceId를 쓰고, `analysis-runs`는 `clientRunId`를 traceId로 쓴다.
- 상태 전이는 `SessionRuntime.publish()`에서 직전 상태와 비교해 남긴다. 상태를 바꾸는 곳이 여러 곳이라 각각에 넣지 않는다.
- 절전 시간을 집중 시간에 넣을지는 정하지 않았다. `power.resume`과 `state.transition`에 monotonic·벽시계 차이(`heldMono`·`heldWall`·`sleepSuspected`)만 남긴다.
- 쓰기는 동기 `appendFileSync`다. 요청·상태 전이 단위라 양이 적다. 초당 수백 줄이 되면 비동기 버퍼로 바꾼다.
- 영향받는 파일: `electron/main/logger.cts`, `auth-api.cts`, `auth-service.cts`, `analysis-sender.cts`, `session-runtime.cts`, `intervention-watcher.cts`, `index.cts`


## 결정 031 - 빨간색은 실제 오류에만 쓰고, 안내·상태는 기본색으로 보여 준다

- 결정일: 2026-10-31 / 상태: 확정 (PM 결정) / Issue #110.
- 빨간 글씨·테두리·`!` 아이콘은 요청 실패, 입력 형식 오류, 집중 중 권한이 꺼져 세션이 멈춘 경우에만 쓴다.
- `필수` 태그, 다음으로 못 넘어가는 이유, 로그인 진행 중, 연결 코드 만료·남은 시간, 권한 꺼짐 배지, 글자 수 한도처럼 사용자가 할 일을 알려 주는 안내는 기본색(`--ink`·`--muted`)으로 둔다. 화면 안내 상자는 `fo-notice is-info`, 온보딩·목표 안내는 `Notice.info`/`.feedback.is-info`를 쓴다.
- 같은 오류를 두 곳에 띄우지 않는다. 제목이 상황을 말하면 본문에는 할 일 한 줄만 둔다. 불러오기 실패는 제목·할 일·`다시 시도` 버튼을 한 상자(`LoadError`)에 넣는다.
- 안내 문구에는 화면에 실제로 있는 버튼 이름만 쓴다.
- 이유: 정상 흐름인데 빨간 안내가 떠서 오류로 착각한다는 PM 피드백.
- 영향받는 파일: `features/onboarding/*`, `features/goal/*`, `features/session/SessionSetup.tsx`, `features/settings/*`, `features/report/SessionResult.tsx`, `features/dashboard/HomeDashboard.tsx`, `app/page.tsx`, `app/globals.css`

## 결정 032 - 오류 제목은 무엇을 못 했는지, 본문은 원인과 할 일을 공용 함수 하나로 쓴다

- 결정일: 2026-11-01 / 상태: 확정 (PM 요청) / Issue #114.
- 제목은 화면이 정한다(예: `로그인하지 못했어요.`, `목표를 저장하지 못했어요.`). `요청을 마치지 못했어요.`처럼 무엇을 못 했는지 없는 제목은 쓰지 않는다.
- 본문은 `app/lib/error-text.ts`의 `errorText(error)`에서만 만든다. 코드별로 원인 + 할 일 한 문장이다. 기다려도 풀리지 않는 오류(설정 누락·입력 오류·만료)에는 `잠시 후 다시`를 쓰지 않는다.
- 같은 `SERVICE_UNAVAILABLE`로 묶였던 로그인 실패를 Desktop 내부 code로 나눈다: `LOCAL_APP_CONFIG_MISSING`, `LOCAL_BROWSER_OPEN_FAILED`, `LOCAL_GOOGLE_LOGIN_FAILED`, `LOCAL_KEYCHAIN_UNAVAILABLE`. 서버 오류 코드·API는 바꾸지 않는다. 화면 전용 code(`LOCAL_SCREEN_PERMISSION_REVOKED` 등)는 해당 화면이 먼저 처리하고 나머지만 공용 함수로 넘긴다.
- 이유: 앱 설정 누락인데 "잠시 후 다시 시도해 주세요"가 떠서 사용자가 원인을 알 수 없었다(PM 피드백, 2026-10-30).
- 영향받는 파일: `app/lib/error-text.ts`, `app/page.tsx`, `features/*` 오류 표시부, `electron/main/auth-ipc.cts`, `auth-service.cts`, `index.cts`

## 결정 033 - 시스템 문구는 해요체, 집중 기록의 주간 막대는 MVP에 둔다

- 결정일: 2026-11-01 / 상태: 확정 (PM 결정, Notion 정합성 점검) / Issue #121.
- 시스템 문구(로그인·권한·네트워크·오류·안내)는 해요체(`-요`)로 쓴다. `-습니다`는 쓰지 않는다. 포키 말풍선만 반말이다. Notion `UX 문구 · 알림 문구 정책`·`공통 Error Code 정책`의 예시 문구를 해요체로 맞췄다.
- 집중 기록 화면의 주간 막대는 달력 API(`reports/calendar`)로 하루별 합계를 보여 주고 날짜를 고르는 용도라 MVP에 둔다. 주별 비교·추이 분석과 기간 히스토리는 P1로 남는다. Notion 리포트 설계서 1.1·1.2·2.4에 이 구분을 적었다.
- 하루 총합은 서버의 종료 확정 `totalActiveMs`만 쓴다. 진행 중 회차는 목록에 `진행 중`으로만 보인다(리포트 설계서 2.2).

## 결정 034 - 설정 계정·기기 연결 탭: 계정 삭제는 비활성, 철회·해제는 확인 창과 기본 버튼

- 결정일: 2026-11-02 / 상태: 확정 (PM 결정) / Issue #127. 결정 029에서 미룬 계정(D25)·기기 연결(D24) 탭을 만든다.
- 계정 삭제는 서버 API가 없어 줄은 두고 버튼을 비활성으로 둔다(`아직 준비 중이에요`). API가 생기면 확인 창과 함께 연결한다.
- 화면 분석 동의 철회는 넣는다. 철회하면 서버 readiness가 미완료가 되어 홈 대신 동의 화면이 열리고 새 집중을 시작할 수 없다. 같은 자리의 `다시 동의`나 온보딩 동의 단계로 돌아온다. 저장 뒤 readiness를 다시 읽어 화면 상태에 반영한다.
- Extension 연결 해제는 이 Desktop에 연결된 기기만 한다. 다시 연결은 설정에서 받은 코드로 하고, 연결을 감지하면 readiness를 다시 읽는다. 해제 뒤 홈으로 가면 온보딩 Extension 단계가 새 코드를 받아 설정의 코드는 취소된다.
- 철회·해제·삭제는 오류가 아니므로 빨간 버튼을 쓰지 않고 기본 버튼 + 확인 창으로 묻는다(결정 031).
- 동의 문서 요약은 온보딩과 설정이 `features/onboarding/consent-docs.ts`를 함께 쓴다. 문서 표시 버전(`v1.0`)과 서버 동의 버전(`2026-09-17`)이 달라 설정 요약에는 버전을 표시하지 않는다. 둘을 맞추는 일은 별도 작업이다.
- 영향받는 파일: `electron/main/settings-ipc.cts`, `auth-api.cts`(DELETE·204), `auth-service.cts`(`currentDeviceId`), `electron/shared/settings-contract.cts`, `features/settings/AccountPanels.tsx`, `Settings.tsx`

## 결정 035 - 베타 API 형식: 알림 type 두 가지, 리포트 요약 필드, AI 실패는 UNCERTAIN

- 결정일: 2026-11-02 / 상태: 확정 (PM 결정, Notion API 명세 반영) / Issue #135.
- 베타 흐름(목표 → 집중 → 이탈 알림 → 종료 → 집중 리포트)에 필요한 API를 Desktop·Extension 실제 호출 형식 그대로 `apps/docs/BETA-API-HANDOFF.md`에 정리했다. Notion API 명세와 대조해 클라이언트는 명세와 같음을 확인했고, 서버가 이 형식에 맞춘다.
- 상태 명령(pause·resume·extend·end)에는 Notion대로 `X-Device-Id`를 보내지 않는다. resume 본문은 `readiness`, summary 제목은 `goalSnapshot`으로 명세 그대로 둔다.
- 알림 목록 항목에 `interventionId`를 넣고 `type`은 `OFF_TASK`·`BREAK_SUGGESTION` 두 가지로 정한다. Desktop은 그 밖의 type을 표시하지 않는다(예전에는 이름에 `BREAK`가 없으면 모두 이탈 알림으로 보였다).
- AI 장애·시간 초과는 `UNCERTAIN`·`ANALYSIS_UNAVAILABLE`로 응답하고, 베타까지 AI가 없으면 서버 임시 규칙 판정을 같은 응답 형식으로 쓸 수 있다.
- 영향받는 파일: `electron/main/intervention-watcher.cts`, `tests/electron/intervention-watcher.test.cjs`, `apps/docs/BETA-API-HANDOFF.md`, 루트 `docs/API_CONTRACT.md`

## 결정 036 - 로그인 완료 페이지와 동의 원문: 색 배경 없이 포키·글자, 넓은 문서형 창

- 결정일: 2026-11-03 / 상태: 확정 (PM 디자인 확인) / Issue #145.
- Google 로그인 후 브라우저에 뜨는 결과 페이지는 일반 텍스트(`text/plain`) 대신 HTML로 보낸다.
  - 상자 없이 흰(다크: 검은) 배경 가운데에 포키와 글자만 둔다.
  - 결과마다 다른 포키를 쓴다: 성공 손 흔들기, 취소 멈춤, 실패 갸웃. 아이콘은 쓰지 않는다.
  - 브라우저는 앱 파일을 못 읽어 포키를 400px WebP로 줄여 페이지 안에 넣는다. 스크립트·외부 파일은 CSP로 막는다.
- 동의 원문(온보딩 `자세히` · 설정 `전문 보기`)은 같은 문서 컴포넌트(`ConsentDocument`)로 보여 준다.
  - 배경은 창 색(흰·검)만 쓴다. 구분은 선과 글자 굵기로 한다.
  - 창 폭은 720px이고, 소제목은 왼쪽·내용은 오른쪽에 둔다. 버전은 표시하지 않는다(결정 034의 버전 불일치 문제는 표시를 없애 정리).
  - 내용은 Notion `개인정보 · 동의 · 데이터 보관 정책`(REVIEW)에 맞춰 저장하지 않는 것, 보지 않는 화면, 기기 연결·백업 보관 기간을 채웠다. 출시 전 법률 검토로 바뀔 수 있다.
- 영향받는 파일: `electron/main/google-oauth.cts`, `oauth-page.cts`, `oauth-page-poki.cts`, `features/onboarding/consent-docs.ts`, `ConsentDocument.tsx`, `consent-doc.css`, `PermissionsStep.tsx`, `features/settings/AccountPanels.tsx`

## 결정 037 - 폴더 구조는 가벼운 FSD 3층(app → features → shared)

- 결정일: 2026-11-09 / 상태: 확정 / Issue #183.
- 기능 폴더끼리 서로 가져다 쓰던 16곳을 없애려고 FSD의 의존 방향 규칙만 가져왔다. 6층 전체는 쓰지 않는다.
  - 기능 폴더 파일이 2~12개라 층을 더 나누면 층마다 파일이 한두 개뿐이다.
  - Next는 맨 위 `pages/`를 Pages Router로 읽어 FSD `pages` 층과 이름이 겹친다.
  - `electron/`·`native/`는 화면 코드가 아니라 FSD 밖에 둔다.
- 여러 화면이 쓰는 것만 `shared/{api,ui,lib,styles}`로 옮긴다. 한 화면만 쓰는 코드는 기능 폴더에 둔다.
- ESLint `no-restricted-imports`로 `features/` 사이, `shared`·`electron` → `features` import를 막는다.
- CSS 3개(`dashboard`·`settings`·`onboarding`)는 화면이 바뀌지 않게 파일째 `shared/styles/`로 옮겼다. 공용·전용 규칙 분리는 후속.
- 영향받는 파일: `apps/docs/FOLDER_STRUCTURE.md`, `eslint.config.mjs`, `shared/**`, 공용 파일을 쓰던 `features/**`·`app/page.tsx`, `tests/electron/auth-view.test.cjs`

## 결정 038 - 시연 모드: 서버에 없는 API만 Main에서 가짜 응답으로 채운다

- 결정일: 2026-11-09 / 상태: **폐기(2026-11-18, Issue #280)** / Issue #189.
- 폐기 이유: 서버 개입 API(#182)·세션 종료(#163)·일간·달력 리포트(#208)가 dev에 들어와 실제 서버로 같은 흐름을 볼 수 있다. `demo-mode.cts`·`dev:demo`·⌘⇧D를 지웠다. 아래는 당시 기록이다.
- 시연 영상(로그인 → 온보딩 → 목표 → 포키 알림 → 집중 리포트)을 찍어야 하는데 서버에 알림(#182)·세션 종료(#164 미병합)·리포트·기록 API가 아직 없다.
- `pnpm dev:demo`(`FOCUSON_DEMO=1`)로 실행할 때만 `demo-mode.cts`가 `authorizedRequest`를 감싼다. `app.isPackaged`면 환경 변수가 있어도 켜지 않는다.
  - 화면은 빌드한 결과(`FOCUSON_RENDERER_MODE=production`)를 써서 Next 개발 표시가 영상에 나오지 않게 한다.
- 단축키 ⌘⇧D를 누르면 진행 중 세션에 이탈 알림(OFF_TASK) 하나가 생기고, 10초 조회를 기다리지 않고 바로 포키가 뜬다.
- 세션 종료·결과 요약·집중 달력·하루 기록은 실제 서버를 먼저 부르고, 실패할 때만 이 실행에서 기록한 세션으로 답한다. 결과 요약의 다른 활동 시간은 알림 1회당 2분(최대 20%)으로 그린 시연용 값이다.
- 학습 정리는 가짜로 만들지 않는다. 서버에 없으면 리포트에 "학습 정리 상태를 확인하지 못했어요"로 보인다.
- 서버 주소는 바꾸지 않는다. 로그인·온보딩·목표·세션 시작·일시정지·화면 분석은 실제 서버로 간다.
- 한계: #164 병합 전에는 종료가 앱 안에서만 처리돼 서버 세션이 잠시 진행 중으로 남는다.
  - 끝내면 앱은 heartbeat를 보내지 않는다. 서버(#178)는 신호가 180초 끊긴 세션을 `ABANDONED`로 닫으므로, **약 3분 뒤** 다시 찍을 수 있다.
  - 그 3분 안에 새 집중을 시작하면 서버가 막을 수 있고, 앱을 다시 켜면 그 세션이 진행 중으로 복구될 수 있다(실제 재촬영으로는 아직 확인하지 않음).
- 서버 API가 모두 생기면 `demo-mode.cts`와 `dev:demo`를 지운다.
- 영향받는 파일: `electron/main/demo-mode.cts`, `electron/main/index.cts`, `package.json`, `tests/electron/demo-mode.test.cjs`


## 결정 039 - 카메라 분석: Swift 도우미에서 Apple Vision, 알림은 Desktop이 직접

- 결정일: 2026-11-12 / 상태: 확정 / Issue #222.
- 카메라는 화면 OCR과 같은 Swift 도우미 프로세스에서 AVFoundation + Apple Vision으로 본다. 프레임은 도우미 밖으로 나가지 않고, Main은 `faceCount`·`eyesVisible`·`gaze`·`quality`만 받는다.
- 시선은 눈동자 추적이 아니라 머리 yaw·pitch(약 25도)와 얼굴 유무로 보수적으로 추정한다. 어둡거나 얼굴이 여러 개거나 불확실하면 AWAY로 세지 않는다.
- 서버에 카메라 알림 API가 없어서, 90초 확정 뒤 최종 게이트를 통과하면 Desktop이 직접 포키(`local-camera`)를 띄운다. 확인 기록은 보내지 않고 5분 cooldown은 Desktop이 지킨다.
- 서버 카메라 이벤트(설계서 8.1)가 생기면 확정 시점을 서버에 기록하고 서버 알림 cooldown과 합친다.
- 영향받는 파일: `native/observer/main.swift`, `electron/main/camera-monitor.cts`, `electron/main/index.cts`, `electron/main/observer-helper.cts`, `electron/shared/intervention-contract.cts`

## 결정 040 - 포키 알림 창: 화면 맨 아래 고정, 빈 곳 클릭 통과, Dock 높이만큼 '또잉' 올림

- 결정일: 2026-11-13 / 상태: 확정(사용자 화면 확인) / Issue #225.
- 720×300 투명 창 전체가 클릭을 가로채 아래 앱을 누를 수 없었다. 창은 기본 `setIgnoreMouseEvents(true, { forward: true })`이고, 포인터가 포키·카드 위에 있을 때만 포키 창 IPC(`floating:interactive`)로 클릭을 받는다.
- 처음 만든 창 위치는 macOS가 Dock을 피해 작업 영역 안으로 밀어 올린다. 그래서 Dock이 숨겨진 전체 화면에서 포키 몸통이 바닥에서 63px 떠서 잘려 보였다. 띄운 뒤 위치를 다시 줘서 창을 늘 화면 진짜 맨 아래에 둔다.
- 창 레벨은 Dock보다 아래(`modal-panel`)다. Dock이 보이면 창 안에서 포키·카드를 Dock 높이만큼 올리고(`floating:lift`), 전체 화면이면 0으로 내린다. 전체 화면에서 Dock을 불러오면 Dock이 포키를 덮는다.
- 전체 화면은 맨 앞 창이 화면 너비를 채우고 아래 끝이 화면 맨 아래까지 닿는지로 판단한다. 노치 있는 MacBook의 전체 화면 창은 메뉴 막대만큼 짧아(1512×949) 화면 크기와 같지 않다. 포키가 떠 있는 동안에만 0.25초마다 다시 본다.
- 올리고 내릴 때는 CSS 스프링(`cubic-bezier(.34, 1.56, .64, 1)`, 0.6초)으로 살짝 지나쳤다 돌아온다. macOS 창 이동 애니메이션은 직선이라 쓰지 않는다. 동작 줄이기 설정이면 바로 옮긴다.
- 포키는 오른쪽으로 28px 넘겨 살짝 잘리게 붙이고, 몸 아래에 옅은 갈색 바닥 그림자를 깐다. 흙더미 바닥(A안)은 에셋이 생기면 다시 검토한다.
- 영향받는 파일: `electron/main/index.cts`, `electron/preload/index.cts`, `electron/shared/intervention-contract.cts`, `electron/main/screen-observer.cts`, `native/observer/main.swift`, `features/floating/FloatingPoki.tsx`, `features/floating/floating.css`

## 결정 041 - 설정 카메라 스위치: 켤 때 권한·동의를 함께 맞추고, 확실한 오류만 한 줄로 보여 준다

- 결정일: 2026-11-13 / 상태: 확정(사용자 확인) / Issue #228.
- 결정 029대로 카메라 분석 구현(#222) 뒤 설정 › 분석·권한에 스위치를 넣는다.
- 켜면 macOS 권한(처음이면 허용 창) → 카메라 동의(없으면 서버 현재 버전으로 저장) → focus-settings 순서로 맞춘다. 서버가 카메라 켠 세션 시작 때 동의를 확인하기 때문이다. 끄면 focus-settings를 끄고 카메라 동의도 철회한다(계정 탭에 카메라 철회 경로가 없음).
- 오류는 권한 꺼짐·카메라 없음 두 가지만 한 줄 + 버튼으로 보여 준다. 시안의 복구 안내 여러 줄과 `다른 앱이 사용 중`(추정)은 넣지 않는다(사용자 결정).
- 권한이 꺼져도 사용자가 켜 둔 스위치는 그대로 둔다. 권한을 다시 켜면 바로 동작한다.
- 영향받는 파일: `features/settings/Settings.tsx`, `features/settings/settings.css`, `shared/api/onboarding-api.ts`, `features/settings/settings-api.ts`, `electron/main/{camera-monitor,permission-ipc,settings-ipc,index}.cts`, `electron/shared/{permission,settings}-contract.cts`, `electron/preload/index.cts`, `native/observer/main.swift`

## 결정 042 - 토큰 만료 시각은 서버 Date 헤더 기준 남은 수명으로 바꿔 저장

- 결정일: 2026-11-13 / 상태: 확정 / Issue #229.
- 서버가 준 `accessTokenExpiresAt`은 서버 시계 기준이다. 로컬 시계와 바로 비교하면 시계가 15분(Access Token 수명) 넘게 어긋날 때 정상 refresh 응답을 버리고, 이미 회전된 refresh token을 잃어 `AUTH_TOKEN_REUSE_DETECTED`로 강제 로그아웃된다.
- `AuthApiClient.call`이 응답 `Date` 헤더를 파서에 넘기고, `parseTokenPair`는 `만료 시각 − 서버 Date`를 로컬 now에 더해 저장한다. refresh와 Google code 교환 모두 적용된다.
- `Date` 헤더가 없거나 남은 수명이 0 이하면 응답을 버리지 않고 60초 로컬 만료로 저장한다. 형식이 깨진 응답만 `INVALID_RESPONSE`로 버린다.
- 영향받는 파일: `electron/main/auth-api.cts`, `tests/electron/auth-service.test.cjs`

## 결정 042 - 이탈 알림은 카드 대신 팻말 든 포키, 누르면 쏙 들어간다

- 결정일: 2026-11-13 / 상태: 확정(사용자 시안·실제 앱 확인) / Issue #246.
- 흰 카드·버튼 알림은 일반 알림창처럼 보여 차별점이 약했다. 이탈 알림(OFF_TASK)은 포키가 강도별 팻말을 들고 나오고, 포키를 누르는 것이 '확인했어'다. 휴식 제안·연결 끊김은 카드를 유지한다.
- 팻말 글자는 코드 글꼴이 아니라 AI 이미지에 그린다. 코드 글자는 팻말 위에 떠 보여 AI 티가 났다. 문구가 강도별로 고정이라 이미지 3장으로 충분하다. 목표처럼 바뀌는 글자는 마우스를 올렸을 때 나무색 안내에만 쓴다.
- 안내·`잠시 쉬기`는 팻말과 같은 나무색, 단색 + 아래 두께 눌림 버튼으로 맞춘다. 처음 한 번과 마우스를 올렸을 때만 보인다.
- 포키 창은 포커스를 뺏지 않는 패널이라 macOS가 CSS 커서를 무시한다. Swift 도우미가 `SetsCursorInBackground`(비공개 CoreGraphics 연결 속성)를 켜고 포키·버튼 위에서 손가락 커서를 지정한다. 심볼이 없으면 아무것도 하지 않는다. 포키 창에 포커스를 주는 방법은 사용자가 쓰던 앱의 키보드 입력을 빼앗아 쓰지 않는다.
- 영향받는 파일: `features/floating/FloatingPoki.tsx`, `features/floating/floating.css`, `public/design/poki-sign-*.webp`, `native/observer/main.swift`, `electron/main/observer-helper.cts`, `electron/main/index.cts`

## 결정 043 - 앱 아이콘은 macOS 26 형식(Icon Composer `.icon`)으로 넣는다

- 결정일: 2026-11-17 / 상태: 확정(사용자가 빌드 앱 Dock에서 확인) / Issue #269.
- macOS 26(Tahoe)은 옛 `.icns`만 가진 앱 아이콘을 회색 상자 안에 작게 넣는다. 그림 여백을 Apple 격자(1024/824)에 맞춰도 빠지지 않았다.
- `resources/icon.icon`(꽉 찬 정사각형 그림 1장, 유리·그림자·반사 효과 끔)을 만들고 `electron-builder.yml`의 `mac.icon`으로 지정한다. electron-builder가 Xcode `actool`로 `Assets.car`와 `CFBundleIconName`을 만들고, 옛 macOS용 `icon.icns`도 함께 넣는다.
- 모서리는 macOS가 자르므로 그림 바깥 모서리는 가장자리 색으로 채운다. `resources/icon.png`도 같은 그림(1024 캔버스, 824 몸통)으로 바꿔 둔다.
- 설치 파일 빌드에는 Xcode 26 이상(`actool` 26)이 필요하다. 개발 실행(`pnpm preview:electron`)은 Electron 기본 아이콘이 보인다.
- 영향받는 파일: `resources/icon.icon/`, `resources/icon.png`, `electron-builder.yml`

## 결정 043 - 강도별 딴짓 알림과 주 화면 흐림 오버레이

- 상태: 확정 (2026-11-19, [#282](https://github.com/What-a-move/FocusOn/issues/282))
- 동작: 약하게는 자동 숨김 팻말, 보통은 세션의 연속 OFF_TASK 표시에 따라 구석 포키 → 연한 흐림 → 적극 단계로 높인다. 마지막 보통 표시 후 10분, 약하게·적극 표시, 세션 종료·변경은 횟수를 초기화한다. 10분은 서버 OffTaskTimeline의 시간 창과 같은 길이로 맞춘다. 적극 단계는 올라온 뒤 5초 동안 입력을 잠근다.
- 기술: 구석 알림은 Dock 아래 레벨의 투명 패널과 Dock 보정을 사용한다. 화면 전체 알림은 주 화면 크기의 `screen-saver` 패널, `hud` vibrancy와 .22/.38 색 덮기를 쓴다. macOS에서 전체 화면 Space와 일반 Space의 배치를 검증했다.
- 확인 기록: 돌아가기 클릭은 `ACKNOWLEDGED`, 자동 숨김과 `이것도 공부야`는 `DISMISSED`를 쓴다. 서버 기록이 없는 카메라 알림은 포키·팻말 클릭으로만 닫고 공부 표시와 토스트를 보여 주지 않는다. 화면 흐림은 macOS에서 합성하며 화면 데이터를 저장하지 않는다.
- 관련 문서: [강도별 포키 딴짓 알림 기획](features/poki-intensity-PLAN.md)

## 결정 044 - 목표 세부 항목과 세션 할 일 선택

- 2026-11-24, DR-024·DR-030 구현. Desktop은 확인된 프로필의 핵심 주제·보조 주제·예상 활동을 한 줄씩 수정해 보낸다.
- 할 일 1~3개를 선택한다. 서버가 세션에 저장한 목록과 버전만 Main 타이머의 화면 상태에 반영한다. 세션 중 추가 제안은 같은 세션이 실행 중이며 자리가 있을 때 기존 집중 화면의 추가 양식을 연다.
- 앱 메타데이터로 학습 확인과 해당 할 일 확인이 모두 끝난 경우만 OCR 없이 완료한다. 기존 화면 유지 확인, 권한, 민감 정보 검사는 그대로 적용한다.

## 결정 045 - 부스 시연도 실제 서버 세션을 사용한다 (폐기)

- 폐기(2026-12-05): 소프트웨이브 행사가 끝나 배포용으로 전환하면서 시연 시작·시연 코드·Chrome 자동 연결·10초 포키·⌘⇧D를 지웠다(결정 046). 아래는 당시 기록이다.

- #508. 시연 진입은 부스용 빌드에 지정한 계정의 기존 Keychain 로그인과 기기별 온보딩·확장 연결을 검증한다.
- 예시 이력은 서버의 전용 계정에 저장하고 기존 보고서를 읽는다.
- 10초 타이머와 단축키는 포키 창만 표시한다. 서버 개입 ID를 만들거나 전달 결과·확인을 전송하지 않는다.

## 결정 046 - 배포용 앱에서 시연 기능을 지운다

- 2026-12-05. 소프트웨이브 행사(#508)가 끝나 공개 배포용으로 전환한다.
- 지운 것: 로그인 화면의 시연 시작·시연 코드 입력, 시연 티켓 교환(`auth:demo:start`, `exchangeDemo`), 시연 티켓 Keychain, Chrome 자동 연결(`demo-chrome`), 10초 자동 포키(`demo-poki-timer`), 시연 포키 알림(`demo-notification`), ⌘⇧D, 빌드 설정 `demoUserId`, 확장의 `demo-connect` 화면.
- 유지한 것: 시연 작업 중 함께 고친 일반 포키의 알림 창 순서(#521)와 알림 공통 함수(`notifyIntervention`).
- 서버의 시연 로그인 API·티켓 테이블·시연 계정 정리는 서버 담당이 진행한다.
- 영향받는 파일: `app/page.tsx`, `app/globals.css`, `electron/main/index.cts`, `electron/main/auth-*.cts`, `electron/shared/auth-contract.cts`, `electron/shared/intervention-contract.cts`, `electron/preload/index.cts`, `features/floating/OffTaskAlert.tsx`, `shared/lib/error-text.ts`, `scripts/write-build-config.cjs`, Extension `app/demo-connect`

## 결정 047 - 패턴 화면에서 미리 알림을 바꾼다

- 상태: 확정 (2026-12-07, [#538](https://github.com/What-a-move/FocusOn/issues/538))
- D안 패턴 화면의 스위치로 미리 알림을 켜거나 끈다. 기존 집중 설정 API를 통해 같은 설정값을 저장한다.
- 저장 전에 최신 설정을 조회하고, 실패하면 기존 스위치 상태를 유지하고 오류를 표시한다.
- 시간대는 D안대로 7칸이다. 서버가 보내는 slot 0~6을 Electron Main에서 4칸으로 합치던 것을 없앤다. 판정 30분 기준은 칸마다 그대로 적용하며, 서버 계약은 바뀌지 않는다.

## 결정 048 - 공부로 볼 범위는 집중 준비에서 보고 고친다

- 상태: 확정 (2026-12-07, [#541](https://github.com/What-a-move/FocusOn/issues/541))
- 고르기와 집중 준비 사이의 `공부로 볼 범위` 단계를 없앤다. D안의 흐름은 고르기 → 집중 준비 두 단계다.
- 범위는 집중 준비의 `이번에 할 일` 항목을 눌러 창에서 보고 고친다. 저장 API는 그대로다.

## 결정 049 - 집중 시간 최대값을 12시간으로 늘린다

- 2026-12-05. 소프트웨이브 피드백("5시간보다 더 길게")을 반영해 집중 시작·연장 최대값을 300분 → 720분(12시간)으로 늘린다. 결정 008·결정 021의 5~300분 기준을 대체한다.
- 무제한은 앱을 켜 둔 채 잊으면 기록이 망가져서 두지 않는다.
- 서버 `SessionService.MAX_DURATION_MS`·`SessionCommandService.MAX_EXTENSION_MS`는 #528에서 `43_200_000`으로 변경됐다.
- 남은 시간이 10시간 이상이면 D안 링 너비와 창 높이에 맞춰 시계 글자 크기를 줄인다.
- 영향받는 파일: `electron/shared/session-contract.cts`, `shared/api/session-api.ts`, `features/session/SessionSetup.tsx`, `features/session/FocusSession.tsx`, `features/session/focus-session.css`, `tests/electron/session-service.test.cjs`

## 결정 050 - 학습 노트 상세에 다음에 할 일을 표시한다

- 상태: 확정 (2026-12-08, [#555](https://github.com/What-a-move/FocusOn/issues/555))
- D안에서 생략했던 `nextStartPrompt`를 상세 화면에만 되살린다. 값이 있으면 원 그래프 옆 ‘한눈에 보기’ 아래에 제목과 문단으로 표시한다.
- 긴 문단은 키보드로 접근할 수 있는 영역에서 읽는다. 문서 전체 스크롤과 줄 수 말줄임은 사용하지 않는다.
- 목록, 서버 응답, 데이터 저장은 바뀌지 않는다.

## 결정 051 - 설정 계정 탭에서 계정 삭제(DELETE /api/v1/users/me)를 연결한다

- 상태: 확정 (2026-12-09, [#567](https://github.com/What-a-move/FocusOn/issues/567), 서비스 감사 Desktop 항목 1)
- 결정 034에서 서버 API가 없어 비활성(`준비 중`)으로 두었던 계정 삭제를 활성화한다. 서버 `DELETE /api/v1/users/me`(`204 No Content`, 활성 Desktop Bearer)가 구현됐으므로 결정 034의 비활성화 조항을 대체한다.
- 철회·해제·삭제는 오류가 아니므로 빨간 버튼 대신 기본 `fo-small-btn`과 `useConfirm()` 확인 모달을 유지한다(결정 031·결정 034). 확인 문구에는 모든 기기 로그아웃·닉네임 해제·학습 기록 24시간 뒤 삭제·동의 이력 3년 보관·같은 Google 계정 재로그인 시 새 계정 시작을 짧고 정확하게 알린다.
- `auth:account:delete` IPC는 `AuthService.deleteAccount()`에서 토큰 만료 시 1회 refresh 재시도를 거친 뒤, 서버 `204` 확인 시에만 Keychain 정리·`SIGNED_OUT` 전환·`{ deleted: true }`를 반환한다. `AUTH_RELOGIN_REQUIRED` 등은 로컬 세션은 비우되 삭제 성공으로 취급하지 않는다.
- 영향받는 파일: `electron/shared/auth-contract.cts`, `electron/main/auth-api.cts`, `electron/main/auth-service.cts`, `electron/main/auth-ipc.cts`, `electron/preload/index.cts`, `features/settings/AccountPanels.tsx`, `docs/IPC_CONTRACT.md`, `tests/electron/auth-service.test.cjs`

## 결정 052 - 목표 문구 최대 길이를 100자로 늘린다 (신규 입력은 결정 055로 대체)

- 상태: 확정 (2026-12-09, [#569](https://github.com/What-a-move/FocusOn/issues/569), 소프트웨이브 영어 목표 피드백)
- 영어 목표 입력 시 40자 제한으로 문장이 잘리는 문제를 해결하기 위해 목표 문구 최대 길이를 공백 포함 `2~40자`에서 코드 포인트 기준 `2~100자`로 상향한다(BE·AI와 동일 기준).
- Goal 명확화 `previousAnswers.answer`, 질문 중 `scopeAnswer`, 세션 시작 `StartSessionInput.goalText`, 세션 중 할 일 추가(`AddSessionGoal`)까지 동일 상한 `MAX_GOAL_LENGTH = 100`을 적용한다.
- 말줄임이 적용되는 홈 대시보드·기록 목록의 목표 문구에도 `title` 툴팁을 보완한다.
- 영향받는 파일: `electron/shared/goal-contract.cts`, `electron/shared/session-contract.cts`, `shared/api/goal-api.ts`, `features/goal/GoalSetting.tsx`, `features/goal/goal.css`, `features/session/AddSessionGoal.tsx`, `features/dashboard/HomeDashboard.tsx`, `features/records/Records.tsx`, `tests/electron/goal-service.test.cjs`, `tests/electron/session-service.test.cjs`

## 결정 053 - GitHub Releases 기반 Electron 인앱 자동 업데이트와 태그 릴리스 CI/CD를 도입한다

- 상태: 확정 (2026-12-09, [#579](https://github.com/What-a-move/FocusOn/issues/579), 출시 로드맵 6-2단계)
- macOS 자동 업데이트(`electron-updater`)는 `.zip` + `latest-mac.yml` 메타데이터를 사용하므로 `electron-builder.yml`의 `mac.target`에 `dmg(arm64)` 외에 `zip(arm64)`과 GitHub Releases(`What-a-move/FocusOn`) `publish` 설정을 함께 둔다. `.github/workflows/desktop-release.yml`은 `v*` 태그 푸시(및 수동 `workflow_dispatch`) 시 `package.json` 버전 동기화 · 테스트/타입/린트 · Xcode 버전별 아이콘 폴백 · 서명/공증(시크릿 존재 시) · 릴리스 업로드를 자동화한다.
- 앱 실행 후 5초·4시간 주기 백그라운드 확인은 `app.isPackaged === true`일 때만 동작하며, 백그라운드 확인 실패는 `IDLE`로 조용히 되돌리고 로그에도 `component`/`code`만 남긴다(`autoUpdater.logger = null`).
- 인앱 모달(`shared/ui/UpdateModal.tsx`)은 `app/layout.tsx`에 전역 마운트하되 `/floating` 경로에서는 `usePathname()` 가드로 구독·표시하지 않는다. 사용자가 `지금 업데이트`를 누르면 진행률을 보여 주고, 다운로드 완료 뒤 `prepareForQuit()`로 `isQuitting = true`를 먼저 세팅해 `window.on('close')` 숨김 가드에 막히지 않고 `quitAndInstall(false, true)`로 자동 재시작한다.
- 영향받는 파일: `apps/desktop/package.json`, `apps/desktop/electron-builder.yml`, `.github/workflows/desktop-release.yml`, `electron/shared/update-contract.cts`, `electron/shared/auth-contract.cts`, `electron/main/app-updater.cts`, `electron/main/update-ipc.cts`, `electron/main/index.cts`, `electron/preload/index.cts`, `shared/api/update-api.ts`, `shared/ui/UpdateModal.tsx`, `shared/styles/update-modal.css`, `app/layout.tsx`, `tests/electron/app-updater.test.cjs`, `tests/electron/preload-settings.test.cjs`, `docs/IPC_CONTRACT.md`

## 결정 054 - 동의 문서에 국외 이전을 고지하고 동의 버전을 올린다

- 2026-12-05, #479. 개인정보 처리방침·화면 분석 동의에 '국외로 보내는 정보'(TypeSafe JEV·Anthropic Claude, 미국)를 추가한다. 기준은 `docs/DATA_PRIVACY.md`의 외부 AI 제공자 전송 표다.
- 동의 내용이 바뀌어 동의 버전을 `2026-09-17` → `2026-12-05`로 올린다(`electron/shared/consent-document.json`).
- 서버 `UserConfigurationService.CURRENT_CONSENT_VERSION`도 같은 값이어야 한다. 다르면 온보딩·설정이 `LOCAL_CONSENT_VERSION_MISMATCH`로 막히므로 서버 변경과 함께 배포한다.
- 로그인 화면의 이용약관·개인정보 처리방침은 랜딩 `/terms`·`/privacy`로 연결한다. Main은 이 두 주소만 기본 브라우저로 열고 다른 새 창은 계속 막는다.
- 영향받는 파일: `shared/lib/consent-docs.ts`, `electron/shared/consent-document.json`, `app/page.tsx`, `app/globals.css`, `electron/main/index.cts`, 동의 버전을 쓰는 테스트

## 결정 055 - 신규 목표 길이를 한글·한영 혼합 40자, 영어 100자로 정렬한다

- 상태는 확정이다 (2026-12-10 배포 로드맵과 [목표 설정 정본](https://app.notion.com/p/3de0b6e5e64c80b6b067f5547e7dbcfd), [#569](https://github.com/What-a-move/FocusOn/issues/569), [PR #590](https://github.com/What-a-move/FocusOn/pull/590)).
- 목표 확인·생성은 앞뒤 공백을 뺀 코드 포인트 기준으로 한국어·한영 혼합과 영문자가 없는 문구는 2~40자, 한글 없이 영문자가 있는 문구는 2~100자를 허용한다.
- 기존 저장 목표는 언어에 관계없이 2~100자를 읽고 선택한다. 기존 목표 ID로 세션을 시작하거나 할 일을 붙일 때도 다시 만들지 않는다. 질문의 자유 답변 상한은 100자다.
- Desktop 입력 규칙을 배포 로드맵에 맞춘다. Backend·AI 적용과 긴 영어 목표의 실제 연동은 통합 QA에서 확인한다.

## 결정 056 - 로딩 스켈레톤은 250ms 넘게 비어 있을 때만 한 묶음으로 보이고, 이미 보이는 내용은 지우지 않는다

- 상태는 잠정이다(2026-12-15). 숫자(250·150·600ms)는 로컬 모의 IPC 측정과 REPORT의 웜 응답 140~170ms·콜드 430~565ms에서 잡았고 실서버 7.30.5 keep-alive 앱에서는 재측정하지 않았다.
- 화면 셸·제목·홈 기본 버튼은 데이터를 기다리지 않고 바로 보인다. 첫 본문 로딩이 250ms 안에 끝나면 같은 높이의 빈 자리만 두고 콘텐츠를 바로 보인다. 250ms를 넘기면 화면·패널 모양에 맞춘 스켈레톤을 한 묶음으로 보이고, 보인 경우에만 150ms 유지한다(경계의 한두 프레임 깜빡임 제거). 빠른 성공·오류·화면 이탈에는 추가로 기다리지 않는다. 조사안의 최소 400ms는 느린 응답을 그만큼 더 늦추므로 채택하지 않았다.
- 이미 보이는 내용을 새로 고칠 때(홈 달 이동, 기록 날짜 이동, 설정 재요청)는 내용과 높이를 유지하고 600ms가 넘을 때만 한 줄 상태를 보인다. 홈 달력은 불러오는 동안 이전 달의 제목·격자를 함께 유지하고 이동 버튼은 `aria-disabled`로만 막는다. 기록은 이전 날짜 기록을 그 날짜 제목과 함께 유지한다. 새 범위 값이 없고 이전 값을 유지할 수 없으면(패턴 범위 전환) 자리만 둔다.
- 로컬 IPC(테마·권한·제외 목록)와 저장 요청은 별도 스켈레톤을 만들지 않는다. 설정의 `fo-settings-rise` 등장 애니메이션과 `:has(.fo-skel)` 예외를 없애 준비 상태 전환 때 opacity 0부터 다시 시작하던 깜빡임을 제거한다. 홈에서 등장 애니메이션 지연을 없앤 PR #595와 같은 원칙이다.
- 구현: `shared/lib/skeleton-gate.ts`(타이머 로직, 테스트 `tests/renderer/skeleton-gate.test.ts`), `shared/hooks/useSkeletonGate.ts`, `shared/ui/Skeleton.tsx`(`Skel`·`SkelStatus`·`SkelPack`). `aria-busy`와 상태 안내는 `SkelPack` 한 곳에서만 나온다.
- 앱을 켤 때 로그인 확인이 250ms를 넘기면(Keychain 승인 대기 등) 빈 화면 대신 갈색 점 세 개(`StartupWait`)를 보인다. 같은 게이트를 쓰므로 빨리 끝나면 아무것도 보이지 않고, 로그인·Keychain 검증은 그대로다.

## 결정 057 - 화면 이동 본문은 준비되고 200ms가 지났을 때 한 번에 보이고, 그동안은 본문 자리에 갈색 점 하나만 보인다

- 상태는 잠정이다(2026-12-15). 사용자 요청: 이동 뒤 본문이 스켈레톤이나 반쯤 찬 모양으로 깜빡이지 않고 같은 방식으로 열리게 한다.
- 범위: 집중 기록, 학습 노트(목록·상세), 설정의 여섯 탭, 분석 제외 목록 진입. 홈과 집중 시작(`/todo/`·세션 흐름)은 기존 빠른 경로를 그대로 두며 문을 쓰지 않는다. 기록의 날짜·주·패턴 범위 이동과 저장·백그라운드 갱신은 기존대로 이전 내용과 제목을 유지하며 문을 쓰지 않는다.
- 구조: `shared/lib/body-gate.ts`(타이머 로직, 테스트 `tests/renderer/body-gate.test.ts`)와 `shared/ui/BodyGate.tsx`. 사이드바·화면 머리(기록 제목·탭·범위, 설정 탭 막대)는 바로 그려지고, 그 아래 본문만 문 안에 둔다. 문이 닫힌 동안 안의 내용은 그려 두되 `opacity: 0`·`inert`로 보이지도 읽히지도 않고 점 하나와 상태 안내 한 줄만 나온다. 안의 로딩은 `useSkeletonGate`가 `hold`로 문에 알리고, 안의 스켈레톤 시간은 문이 열린 뒤에만 시작하므로 점과 겹치거나 열린 직후 남지 않는다. 설정 탭 막대는 문 밖이라 같은 DOM과 포커스를 유지한다.
- 열림 조건: 준비(모든 hold 해제)와 최소 표시 시간 둘 다. 준비가 더 늦으면 준비된 프레임에 바로 열고, 준비가 먼저면 시간이 찰 때 한 번에 연다. 응답 뒤에 따로 기다리는 타이머는 없다. 오류 화면(`LoadError`)이 나오면 기다리지 않고 바로 연다. 오래 걸려도 준비 전에는 내용을 보이지 않는다.
- 최소 표시 시간 `BODY_MIN_MS = 200`(사용자 결정, 2026-12-15. 처음 정한 0.8초를 600ms로 바꾼 뒤 다시 200ms로 줄였다). 클릭(이동 시작)부터 센다. 준비가 200ms보다 늦으면 준비되는 프레임에 바로 열고 200ms를 더하지 않는다. 아래 측정값은 600ms 빌드 기준이라 200ms에서는 준비가 200ms 안인 화면의 열림 시각만 앞당겨지고 느린 응답은 같다. 참고 측정: Electron production renderer에 가짜 IPC(호출 지연 30·100·200·600·1500ms)를 두고 클릭에서 모든 준비까지(`data-ready-ms`) 잰 값이 호출 지연+10~50ms(지연 30ms→중앙 38·최대 53, 100ms→109·116, 200ms→209·247, 600ms→610·616, 1500ms→1512·1522ms. 화면 10곳×반복, 지연 30·100·200은 40개씩)였다. 모의 지연은 상수라 실서버 편차를 대표하지 못한다(웜 응답 140~170ms·콜드 430~565ms는 REPORT 값). 실서버 측정으로 다시 확인한다.
- 접근성: 점은 `role="status"` 하나, 문 요소는 닫힌 동안 `aria-busy`. 모션 줄이기에서는 점이 돌지 않고 시간은 그대로 지킨다.
- 한계: 쪽마다 `SettingsShell`을 새로 만들므로 쪽을 옮기면 사이드바 DOM은 다시 만들어진다(닉네임은 이전 값으로 바로 그림). 공통 레이아웃으로 올리는 일은 따로 정한다.

- 같은 날 추가(2026-12-15): 할 일 고르기에서 열린 할 일 조회가 성공했고 서버 기준으로 0개(다음 쪽 없음)이면 빈 화면을 거치지 않고 `router.replace('/goal/?first')`로 새 할 일 적기에 바로 간다. 한 번만 가고, 조회 중·실패·삭제로 비워진 경우(서버 목록은 그대로)·끝낸 할 일 화면에서는 가지 않는다. `?first`이면 ✕가 홈으로 가므로 고르기↔적기 반복이 없다.

## 결정 058 - 홈 지난 목표 일간 요청을 필요한 날짜만 동시에 보낸다

- 달력 응답이 있어야 날짜를 알 수 있어 달력과 일간은 동시에 보낼 수 없다. 달력의 `sessionCount` 합이 3에 닿는 날짜까지만 일간 요청을 동시에 보내고, 결과·오류는 날짜 순서로 읽는다.
- 로컬 모의 계측에서 날짜 2개일 때 지난 목표 표시가 약 127ms 줄었고 1개일 때는 같다. 자세한 근거는 [home-recent-sessions-parallel-QA.md](features/home-recent-sessions-parallel-QA.md).

## 결정 059 - 사용 통계는 PostHog(US)로 Main에서만 보내고, 개인정보 처리방침(필수 동의)에 포함한다

- 상태는 잠정이다(2026-12-16, [#614](https://github.com/What-a-move/FocusOn/issues/614)). Datadog은 쓰지 않는다. 기획은 [posthog-PLAN.md](features/posthog-PLAN.md).
- 동의 방식(2026-12-17 변경): 별도 선택 항목·설정 스위치 방식에서 개인정보 처리방침 동의 문서에 포함하는 방식으로 바꿨다. 현재 버전의 필수 동의와 권한 단계가 서버에 저장되면 Main이 사용 통계를 켠다. 그 전(`undecided`)에는 기기에만 최대 200건·7일 쌓는다. 설정에서 화면 분석 동의 철회가 성공하거나 계정을 삭제하면 전송을 중단하고 대기열을 삭제한다. 이전 버전의 서버 동의 기록은 유효하다.
- 동의 문서 버전(`consent-document.json`)은 아래 2026-12-17 항목대로 올렸다. 서버 `CURRENT_CONSENT_VERSION`과 함께 움직여야 한다.
- 저장 상태 `choice`는 `undecided`·`on`·`off`를 지원한다. 꺼짐 설정을 유지하고, 켜짐 상태는 확인한 동의 문구 버전과 함께 저장한다. 설정에서 화면 분석에 다시 동의하면 현재 버전의 필수 동의와 화면 기록 준비 상태를 확인한 뒤 전송을 재개한다. IP는 저장하지 않고 autocapture·세션 리플레이는 쓰지 않으며 보관은 1년이다.
- 저장 상태 `choice`는 `undecided`·`on`·`off`를 지원한다. 현재 UI는 동의 문서에서 `on`으로 설정하는 경로만 있고 `off` 스위치는 없다. 계정 삭제 시 전송 중단은 #619로 반영했다. IP는 저장하지 않고 autocapture·세션 리플레이는 쓰지 않으며 보관은 1년이다.
- 식별: 기기에서 만든 임의 ID만 쓴다. 계정과 연결하지 않는다.
- 전송: `@posthog/electron`(beta) 대신 PostHog `/batch/` HTTP를 Main에서 직접 호출한다. 의존성이 늘지 않고 허용 목록을 Main 한 곳에서 지킨다. 네이티브 크래시는 잡히지 않는다.
- 이벤트·속성은 `electron/shared/telemetry-contract.cts` 허용 목록만 통과한다. Renderer는 IPC(`telemetry:track`)로 이름과 속성만 넘긴다.
- 전송 지점(2026-12-17): Renderer는 `telemetryEvents`(`shared/api/telemetry-api.ts`)로, Main은 `index.cts`의 로거 감싸기로 보낸다. 퍼널 이벤트는 이 기기에서 한 번만 보낸다(localStorage 표시). `renderer_error`는 기존 코드 `LOCAL_APP_ERROR`만, `main_error`는 ERROR 로그의 기존 코드만 쓰고 새 코드를 만들지 않는다. 구간 정의는 posthog-PLAN.md 표.
- Project token은 빌드 환경 변수 `FOCUSON_POSTHOG_KEY`로 `build-config.json`에 넣는다. 저장소 파일에는 쓰지 않는다. 키가 없으면 전송하지 않는다.
- 계정 삭제가 성공하면(서버 204) Renderer가 `telemetryApi.setEnabled(false)`를 호출해 전송을 끄고 쌓인 큐를 지운다. 호출 실패는 삼키고 삭제 흐름을 막지 않는다. 삭제 실패 시에는 호출하지 않는다. 로그아웃은 선택을 바꾸지 않는다. ([#614](https://github.com/What-a-move/FocusOn/issues/614))
- 릴리스 워크플로(`desktop-release.yml`)는 GitHub secret `FOCUSON_POSTHOG_KEY`를 빌드 단계에 넘긴다. 사용자가 이 secret을 등록해야 하며, 비어 있으면 키 없이 빌드된다.
- 속성 키 검사는 `Object.hasOwn`으로 하고(`constructor` 같은 프로토타입 이름은 허용 밖 키로 제거), `telemetry:track` IPC 핸들러는 예외를 삼킨다. ([#614](https://github.com/What-a-move/FocusOn/issues/614))
- 영향받는 파일: `electron/main/telemetry.cts`, `telemetry-ipc.cts`, `electron/shared/telemetry-contract.cts`, `electron/preload/index.cts`, `electron/main/index.cts`, `scripts/write-build-config.cjs`, `shared/api/telemetry-api.ts`, `docs/DATA_PRIVACY.md`

- 2026-12-17 동의 문서 버전을 `2026-12-05` → `2026-12-17`로 올린다(`electron/shared/consent-document.json`). 서버 `UserConfigurationService.CURRENT_CONSENT_VERSION`과 같은 날 배포해야 한다. 다르면 온보딩·설정이 `LOCAL_CONSENT_VERSION_MISMATCH`로 막힌다. 옛 버전 동의는 그대로 유효하다(서버 결정 2026-12-06).

- 2026-12-17 Main 프로세스의 `uncaughtException`·`unhandledRejection`은 `electron/main/main-error-guard.cts`가 받아 코드(`MAIN_UNCAUGHT_EXCEPTION`·`MAIN_UNHANDLED_REJECTION`)만 ERROR 로그(`state.transition`)로 남기고, 기존 로거 연결이 `main_error{code}`로 센다. 오류 객체(메시지·스택)는 읽지 않고, 앱을 종료·재시작하지 않으며, 같은 코드는 60초에 5번까지만 남긴다. 리스너가 있으면 Electron 기본 오류 창이 뜨지 않는다. 세션 감시 루프의 비동기 처리 3곳(관측·카메라·생존 신호)에는 `.catch`를 붙여 예외를 WARN `LOCAL_APP_ERROR`로만 남긴다. `console.*`은 `logger.cts`의 개발용 echo 한 곳만 쓴다. 업데이트 주기 확인은 동작 변화 없이 `update-schedule.cts`로 옮겼다. ([#635](https://github.com/What-a-move/FocusOn/issues/635))

## 결정 060 - 공개 릴리스는 Developer ID 서명·공증과 main/dev 포함 커밋을 요구한다

- 태그 푸시나 `publish=true`(`publish_mode=always`)에서 `CSC_LINK`·`CSC_KEY_PASSWORD`가 없거나 `APPLE_ID`·`APPLE_APP_SPECIFIC_PASSWORD`·`APPLE_TEAM_ID` 중 하나라도 비면 `desktop-release.yml`이 실패한다. 임시 서명 릴리스가 자동 업데이트 대상으로 공개되는 것을 막기 위해서다. 드라이런(`publish=false`)은 경고만 하고 서명 없이도 돈다.
- 같은 경우 릴리스 커밋이 `origin/main` 또는 `origin/dev`에 포함돼야 한다. 위젯 `Info.plist`의 버전은 커밋에 두지 않고 `scripts/build-native.cjs`가 `package.json` 버전(CI가 태그에 맞춰 갱신)으로 주입한다. ([#636](https://github.com/What-a-move/FocusOn/issues/636))

## 결정 061 - 네이티브 크래시 덤프는 기기에만 저장하고 업로드하지 않는다

- `crashReporter.start({ uploadToServer: false })`만 쓴다. 미니덤프에 프로세스 메모리가 들어 제목·URL 같은 개인 정보가 섞일 수 있어 서버 업로드는 만들지 않는다. 업로드가 필요하면 `docs/DATA_PRIVACY.md`와 동의 문서를 먼저 바꾼다(사용자 결정).
- 새 통계 이벤트·설정·UI는 없다. 기존 `render_process_gone`·`main_error` 흐름과 겹치지 않도록 정리 실패 로그는 WARN 코드만 남긴다.
- 보관은 `app.getPath('crashDumps')`의 `pending/`·`completed/`에서 30일 초과분과 최신 5개 밖을 지운다. ([#639](https://github.com/What-a-move/FocusOn/issues/639))

## 결정 062 - test:electron은 테스트 전에 Electron 바이너리를 한 번 설치한다

- Electron 44는 설치 스크립트가 없고 `require('electron')` 시점에 바이너리를 내려받는다. `node --test`의 병렬 프로세스가 동시에 받으면 `os error 17`로 실패하므로 `test:electron`이 `install-electron`을 먼저 실행한다. `pnpm-workspace.yaml`의 `allowBuilds`에 electron을 넣는 방법은 실행할 스크립트가 없어 쓰지 않는다. ([#641](https://github.com/What-a-move/FocusOn/issues/641))

## 결정 063 - 동의 문서에 OpenAI를 추가하고 동의 버전을 2026-12-18로 올린다

- 2026-12-18, #651. AI [#650](https://github.com/What-a-move/FocusOn/pull/650)으로 목표 보조·학습 정리의 LLM은 `OPENAI_API_KEY`가 있으면 OpenAI `gpt-4.1-mini`, 없으면 Anthropic Claude를 쓴다(호출 실패 시 자동 전환은 없다). 목표 판정은 그대로 TypeSafe JEV다. 결정 054의 '국외로 보내는 정보' 문구를 고치고(TypeSafe JEV·OpenAI, 설정에 따라 Anthropic Claude) 개인정보 처리방침 국외 이전 항목은 랜딩과 함께 맞춘다. 기존 054 기록은 그대로 둔다.
- '보낸 정보는 AI 학습에 쓰이지 않아요'는 OpenAI 공식 문서(API 데이터는 기본값으로 모델 학습에 쓰지 않음)로 확인했다. 보관 기간은 문구에 쓰지 않았고, 조직 계정의 보관 설정은 `docs/DATA_PRIVACY.md` 미완료에 남겼다.
- 동의 버전 `2026-12-17` → `2026-12-18`(`electron/shared/consent-document.json`). 서버 `CURRENT_CONSENT_VERSION`과 같은 PR에 담아 병합 순서로 `LOCAL_CONSENT_VERSION_MISMATCH`가 나지 않게 한다. 법률 검토는 대신하지 않는다.

## 결정 064 - 앱 버전 헤더를 보내고 426 APP_UPDATE_REQUIRED를 받으면 업데이트 필요 상태로 둔다

- 모든 서버 요청에 `X-FocusOn-App-Version: x.y.z`를 붙인다(`AuthApiClient`, `logout()` 포함). 서버가 최소 버전보다 낮다고 판단하면 `426` + `APP_UPDATE_REQUIRED`를 돌려주고, 앱은 `UpdateSnapshot.required`로 닫을 수 없는 업데이트 모달을 띄운다. 서버 계약은 `docs/APP_VERSION_CHECK.md`(제안, 백엔드 확인 전).
- 첫 426 이후에는 앱을 다시 켤 때까지 서버 요청을 보내지 않는다(계정 삭제·로그아웃 제외). 하트비트·분석·복구가 같은 클라이언트를 지나므로 한 곳에서 폭주를 막는다. 서버 최소 버전이 내려가도 재시작 전엔 풀리지 않는다.
- 헤더가 없는 요청은 서버가 막지 않는다. `v0.1.0`처럼 헤더·자동 업데이트가 없는 앱과 Extension을 막으면 업데이트 수단이 없는 사용자가 앱을 못 쓰게 된다.
- 릴리스 페이지는 Renderer가 주소를 정하지 못하게 Main 고정 주소로 연다. ([#653](https://github.com/What-a-move/FocusOn/issues/653))

## 결정 065 - 동의 문서에 국외 이전 시기·방법·보관을 넣고 동의 버전을 2026-12-19로 올린다

- 2026-12-19, #671. 개인정보 처리방침과 화면 분석 동의 문서의 '국외로 보내는 정보'에 제공자·국가·항목·목적만 있고 보내는 시기와 방법, 보관 기준이 없었다. 랜딩 개인정보 처리방침의 국외 이전 항목과 맞춰 두 줄을 넣었다.
- OpenAI 보관은 공식 문서의 기본값(악용 모니터링 로그 기본 30일, 법령상 필요하면 더 길 수 있음)으로 적었다. 조직 계정 설정과 TypeSafe 보관 조건은 확인하지 못해 '서비스 정책에 따라'로 적고 `docs/DATA_PRIVACY.md` 미완료에 남겼다.
- 동의 버전 `2026-12-18` → `2026-12-19`. 서버 `CURRENT_CONSENT_VERSION`과 같은 PR에 담는다. 이전 버전의 저장 동의는 유효하다. 법률 검토는 대신하지 않는다.

## 결정 066 - 쓰기 요청도 읽기와 같은 12초 keep-alive 연결 풀을 쓴다

- 상태는 잠정이다(2026-12-21, #690). #598은 읽기에만 12초 풀을 적용했고 그 PR·문서에는 쓰기를 뺀 이유가 없다(확인 못 함). 비멱등 요청 재전송 우려였을 것으로 추정한다.
- 하트비트는 10초 주기라 서버가 keep-alive 힌트를 주지 않으면 기본 4초 유휴 제한에 걸려 매번 새 TCP·TLS 연결을 만든다(추정, 실서버 핸드셰이크 횟수는 확인 못 함). 오늘 Desktop 로그에서 GET p50은 약 220~240ms, 쓰기는 약 650~690ms였다.
- `api-keepalive-fetch.cts`가 모든 메서드를 같은 풀로 보낸다. undici 7.30.5는 RetryAgent 없이는 보낸 요청을 다시 보내지 않고(`client-h1.js` onHttpSocketClose는 진행 중 요청을 오류로 끝낸다), 비멱등 요청은 연결에서 단독으로 실행한다. 끊긴 소켓의 쓰기는 한 번 실패하고 `NETWORK_UNAVAILABLE`로 매핑된다. timeout·redirect·Date 헤더(결정 042)·traceId 로그는 그대로다.
- 로컬 TLS 모의(힌트 없는 서버, 10초 간격 POST 4회): 기본 풀 연결 4개, 공유 풀 연결 1개. 실서버 지연 개선은 측정하지 않았다.

## 결정 067 - 홈으로 돌아올 때는 마지막으로 확인한 로그인 상태와 홈 값을 먼저 그리고 뒤에서 다시 확인한다

- 상태는 잠정이다(2026-12-21, [#695](https://github.com/What-a-move/FocusOn/issues/695)). 결정 056·057의 "이미 보이는 내용은 지우지 않는다"를 화면 이동에도 적용한다.
- `shared/lib/home-memory.ts`가 같은 Renderer 메모리에만(디스크·localStorage 없음) 홈 상태(SIGNED_IN·온보딩 완료)의 로그인 Snapshot과 달력·이번 달 요약·지난 목표·오늘 진행을 기억한다. `app/page.tsx`는 기억한 Snapshot이 있으면 로고·점 없이 바로 `HomeDashboard`를 그리고 `getSession`으로 뒤에서 다시 확인한다. 앱 첫 실행 경로(로고 → `StartupWait`)는 그대로다.
- 지우는 조건: 홈 상태가 아닌 모든 세션 상태(로그아웃·재인증·오프라인·온보딩 미완료·`LINK_REQUIRED`), 다른 계정 Snapshot, `getSession` 실패. 읽기는 `userId`가 같을 때만 되고, 오래된 revision은 무시한다. 홈이 아닌 화면에 있어도 지우도록 전역 `SessionPresetCleanup`의 세션 이벤트 구독에서 `observe`를 부른다.
- 되돌아온 홈은 포키 등장 모션·숫자 세기를 다시 하지 않는다. 숫자는 바뀐 값이 오면 보이던 값에서 이어서 움직인다. 진행 중 집중(`useOngoingSession`)은 계정·세션 상태에 묶인 값이라 기억하지 않고 기존대로 다시 확인한다.

## 결정 068 - Chrome 전경도 창 제목이 아니라 windowId로 구분한다

- 상태는 잠정이다(2026-12-22). 제목 변경·쇼츠 넘기기마다 `observationContextId`가 바뀌어 서버 에피소드와 대기 알림이 끊기던 문제를 막는다.
- 탭별 보호·제외 상태는 Extension 즉시 가드(Extension 결정 019)와 `chromeGuard` 조회(간격 3초 → 1.5초)로 반영한다.
- 남은 위험: 같은 창 안에서 보호 탭을 벗어나도 context가 유지되므로, 안내 해제는 다음 관측이나 만료를 따른다(실기기 확인 못 함).

## 결정 069 - 화면 이동은 빈 화면 없이 이어 그리고, 스켈레톤은 틀이 남는 화면에만 쓴다

- 상태는 잠정이다(2026-12-22). 모든 화면에 로딩을 넣는 안은 화면이 바뀌는 횟수를 늘려 채택하지 않았다.
- 미리 알 수 있는 값은 이전 화면에서 받아 둔다(홈 → 할 일 고르기). 서버를 기다려야 하는 이동은 두 화면이 같은 모습을 이어 그린다(집중 끝 → 리포트의 `ReportBridge`).
- 리포트는 요약과 흐름을 함께 연다. 최소 0.7초, 흐름이 2.5초를 넘기면 요약부터 연다(잠정값). 1.2초를 넘기면 준비 안내와 `기록으로`를 보인다.
- 기록·노트·설정처럼 사이드바 틀이 남는 화면은 기존 스켈레톤을 유지한다. 등장은 `.5s`·10px·`cubic-bezier(.22, 1, .36, 1)`로 맞춘다.

## 결정 070 - 할 일 확인·저장을 기다릴 때 입력 화면을 카드로 바꾸지 않는다

- 상태는 확정이다(2026-12-22, 사용자 결정). 입력칸·질문 답·고른 후보를 그 자리에 두고 테두리와 체크로 보냈음을 보인다. 진행 상황은 포키 말풍선이 말한다.
- 할 일 적기의 카드와 고른 항목은 배경색을 넣지 않는다. 나눈 할 일은 확인 목록 그 자리에서 줄마다 저장 진행을 보인다.

## 결정 071 - 동의 문서의 화면 글자·카메라 문구를 실제 동작에 맞추고 버전을 2027-01-02로 올린다

- 상태는 확정이다(2027-01-02, 사용자 결정). 화면 글자를 `판단하기 어려울 때만` 읽는다고 안내했지만 Mac 앱은 보호·제외 화면과 메신저가 아니면 글자까지 읽는다. Mac 앱과 Chrome을 나눠 적었다.
- 카메라의 `자리 비움 같은 상태 기록은 1년`은 뺐다. 서버에는 카메라 동의와 켜짐 설정만 있고 자리 비움 기록이 없다.
- 기존 사용자에게 다시 동의받지 않는다. 서버는 필수 동의 여부만 보고, 사용 통계는 로그인 상태에서 `restoreLapsedConsent()`가 이어 준다.
- 서버 `CURRENT_CONSENT_VERSION`과 같은 PR에 담는다. 새 서버에 v0.1.3 앱이 붙으면 업데이트 전까지 새 동의 저장이 막히므로 서버 배포와 앱 릴리스를 가깝게 한다.
