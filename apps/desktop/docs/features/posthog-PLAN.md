# Desktop 기능 기획서 — PostHog 사용자 지표·오류 수집

> 기획 확인 전까지 개발하지 않는다. 2026-12-09 승인한 설계(`FocusOn-design/plans/monitoring-design.md`)를 저장소로 옮기고, 그 뒤 바뀐 사실을 반영했다.
> Datadog은 쓰지 않는다(2026-12-16 사용자 결정). 도구는 PostHog 하나다.

## 기본 정보

- 기능명: PostHog 사용자 지표·오류 수집
- 기능 ID: DESKTOP-POSTHOG
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 작성자: 허재원
- 작성일: 2026-12-16
- 우선순위: MVP - 기본
- 관련 Issue: #614
- 예정 Branch: `feat/614-posthog`
- 관련 Notion·Figma: 없음

## 기능 목적

- 사용자의 문제: 어디서 그만두는지, 버튼을 누른 뒤 얼마나 기다리는지, 어느 버전에서 깨지는지 알 수 없다. 지금 오류는 로컬 로그에만 남는다.
- Desktop에서 제공할 가치: 배포 뒤 문제를 수치로 보고, 바꾼 뒤 수치 변화로 확인한다.

## 먼저 풀어야 할 것 (설계 이후 바뀐 사실)

1. **(해결됨: 2026-12-17 동의 문서에 포함, 아래 2번) 동의 문서에 PostHog가 없다.** 12/9 설계는 "#524·#530에 PostHog를 넣어 동의 버전을 두 번 올리지 않는다"였다. 그러나 2026-12-16에 병합된 동의 문서(버전 `2026-12-05`)와 `docs/DATA_PRIVACY.md`에는 PostHog가 없다. 따라서 수집 전에 동의 문서(국외 이전 고지)에 PostHog를 넣고 동의 버전을 한 번 더 올려야 한다. Desktop(`consent-document.json`)과 서버(`CURRENT_CONSENT_VERSION`)를 같은 날 배포한다.
2. **동의 방식(2026-12-17 확정).** 개인정보 처리방침(필수 동의) 문서에 포함한다. 별도 선택 항목과 설정 스위치는 없고, 거부하려면 동의 철회·계정 삭제다. 코드의 `choice`(`undecided`·`on`·`off`)는 그대로 두며, Main은 현재 버전의 필수 동의와 권한 단계가 서버에 저장된 뒤 `on`으로 바꾼다. IP는 저장하지 않고 보관은 1년이다.
3. **지역과 프로젝트(확정, 2026-12-16).** US Cloud(호스트 `https://us.i.posthog.com`), 프로젝트 `FocusOn Desktop`, 무료 요금제(Capped usage)로 만들었다. Project token(`phc_`, 쓰기 전용 공개 키)은 빌드 환경 변수로 넣고 저장소 파일에는 쓰지 않는다. 미국은 기존 동의 문서의 이전 대상 국가라 고지에는 항목만 추가한다.
4. **`@posthog/electron`은 beta다.** 설치 전에 현재 버전과 Electron 44 지원, 동의 전 큐 방식을 다시 확인한다. 안 맞으면 `posthog-js`를 renderer에서만 쓰는 방안과 비교한다.

## 사용자 흐름

1. 앱 실행 → 동의 전: 이벤트는 기기에만 두고 보내지 않는다.
2. 동의 후: 쌓아 둔 이벤트를 보내고 이후 이벤트를 바로 보낸다.
3. 화면 분석 동의 철회가 성공하거나 계정을 삭제하면 대기열을 비우고 진행 중인 요청을 취소한다.
3. 동의 철회·계정 삭제: 큐를 비우고 수집을 멈춘다(계정 삭제 시 중단은 #619로 반영).

## Desktop 상세 동작

- 수집 모듈은 Main에 한 곳으로 두고 renderer는 `window.focusOn` IPC로 이벤트 이름과 허용된 속성만 넘긴다. renderer가 PostHog에 직접 보내지 않는다.
- 이벤트 이름과 속성은 허용 목록(allowlist)으로 고정한다. 목록에 없는 속성은 버린다.
- 사용자 식별: 서버 사용자 ID를 그대로 쓰지 않고 기기에서 만든 임의 ID를 쓴다(결정 필요: 계정과 연결할지).
- 전송 실패는 사용자에게 보이지 않고 로컬 로그에 `component`/`code`만 남긴다. 앱 동작을 막지 않는다.
- 개발·QA 빌드는 운영 프로젝트로 보내지 않는다(별도 키 또는 비활성).
- 릴리스 빌드에 키를 넣으려면 사용자가 GitHub secret `FOCUSON_POSTHOG_KEY`를 등록해야 한다. 등록 전에는 키 없이 빌드되고 전송하지 않는다.

## 보낼 것

| 구분 | 이벤트 | 속성 |
| --- | --- | --- |
| 퍼널 | `app_first_launch`, `login_done`, `permissions_done`, `extension_connected`, `focus_first_start` | 앱 버전, macOS 버전 |
| 반응 속도 | `focus_start_latency` | 집중 `시작` 클릭 → 집중 화면 표시 ms |
| 반응 속도 | `goal_confirm_latency` | 목표 확인 요청 → 응답 ms, 응답 전 이탈 여부 |
| 오류 | `renderer_error`, `render_process_gone`, `main_error` | 오류 코드, 앱 버전, macOS 버전. 메시지 원문과 스택 경로는 코드 이름만 남기고 정리한다 |

## 이벤트별 전송 지점

| 이벤트 | 속성 | 전송 지점(파일) | 중복 방지 |
| --- | --- | --- | --- |
| `app_first_launch` | 없음 | Main 시작 시 상태 파일이 없을 때(`electron/main/index.cts`) | 첫 실행 한 번 |
| `login_done` | 없음 | 로그인 진행 중(`AUTHENTICATING`)이던 창이 `SIGNED_IN`·`LINK_REQUIRED`로 바뀔 때(`app/page.tsx`). 앱을 다시 열어 복구되는 로그인은 세지 않는다 | 이 기기에서 한 번 |
| `permissions_done` | 없음 | 동의·권한 저장 성공 직후(`features/onboarding/PermissionsStep.tsx`) | 이 기기에서 한 번 |
| `extension_connected` | 없음 | 연결된 확장이 확인돼 `connected`가 될 때(`features/onboarding/ExtensionStep.tsx`) | 이 기기에서 한 번 |
| `focus_first_start` | 없음 | 처음 `focus_start_latency`를 보낼 때 함께 | 이 기기에서 한 번 |
| `focus_start_latency` | `ms` | 시작: 집중 `시작` 클릭(집중 준비의 `집중 시작하기`, 홈의 다시 시작) 직후 시작 API 요청 직전. 끝: 집중 화면이 시작한 세션 상태를 받는 순간(`features/session/FocusSession.tsx`). 시작 API가 실패하면 보내지 않는다 | 클릭 한 번에 한 번 |
| `goal_confirm_latency` | `ms`, `abandoned` | 시작: 목표 확인(`clarify`) 요청 직전. 끝: 응답을 받은 순간. 응답 전에 입력이 바뀌어 결과를 버렸으면 `abandoned=true`(`features/goal/GoalSetting.tsx`) | 요청마다 한 번 |
| `renderer_error` | `code` | 잡히지 않은 화면 오류·거부된 Promise에서 기존 코드 `LOCAL_APP_ERROR`만(`shared/ui/RendererErrorReporter.tsx`). 메시지·스택은 읽지 않는다 | 화면을 연 동안 코드당 한 번 |
| `render_process_gone` | `reason` | Renderer 프로세스 종료 시(`electron/main/index.cts`) | - |
| `main_error` | `code` | ERROR 로그의 기존 `code`(상태 전이는 도착 상태 이름, 예 `RENDERER_CRASH_LOOP`)를 로거 감싸기에서(`electron/main/index.cts`). 코드 형식이 아니면 허용 목록이 버린다 | 없음(ERROR 로그 건수만큼) |

## 보내지 않는 것

- 할 일 문장, 창 제목, URL, OCR 글자, 카메라 정보, 이메일, 이름, 토큰
- 오류 메시지·스택 안에 들어 있을 수 있는 파일 경로, 사용자 이름이 들어간 경로
- 서버 DB에 이미 있는 값(세션 수, 알림 반응)은 다시 모으지 않는다.
- 세션 리플레이·자동 클릭 수집(autocapture)은 끈다.

## macOS 권한 및 시스템 기능

- 필요한 권한: 없음

## 화면 및 사용자 경험

- 설정에 수집 켜기·끄기 항목은 두지 않는다. 현재 버전의 필수 동의와 권한 단계가 서버에 저장되면 사용 통계를 켠다.
- 개인정보 처리방침 `자세히`에 PostHog와 보내는 항목을 추가했고 동의 문서 버전을 `2026-12-17`로 올렸다.
- 새 화면이 생기면 상태별 캡처로 디자인 확인을 먼저 받는다.

## 데이터 및 IPC/API

- Renderer 입력: 이벤트 이름 + 허용된 속성(IPC 한 개, 계약은 `IPC_CONTRACT.md`에 추가)
- Main: 동의 상태 확인 → 허용 목록 검사 → 큐 → 전송
- Server·AI 요청 여부: 동의 버전 변경으로 서버 `CURRENT_CONSENT_VERSION` 변경 필요(BE 선행 조건)
- 저장 데이터: 동의 전 이벤트 큐(기기 로컬, 크기·보관 기간 상한 필요)

## 예외 처리

| 상황 | 사용자에게 보여줄 내용 | Desktop 처리 |
| --- | --- | --- |
| 동의 전 | 없음 | 큐에만 쌓고 상한을 넘으면 오래된 것부터 버린다 |
| 화면 분석 동의 철회 성공 | 화면 분석 동의 상태 갱신 | 대기열 삭제, 전송 중단 |
| 계정 삭제 성공 | 없음 | 설정 계정 탭이 `setEnabled(false)` 호출: 큐 삭제, 전송 중단. 실패는 무시 |
| 전송 실패·오프라인 | 없음 | 재시도 후 포기, 로컬 로그에 코드만 |
| 허용 목록 밖 속성 | 없음 | 속성 제거, 개발 빌드에서는 경고 로그 |

## 보안·개인정보

- 카메라·화면 원본 저장·전송: 하지 않는다.
- 로컬 로그와 PostHog 모두 `docs/DATA_PRIVACY.md`의 금지 항목을 지킨다. 허용 목록 테스트로 금지 필드가 나가지 않음을 확인한다.
- 이 기능이 병합되면 `docs/DATA_PRIVACY.md`에 PostHog 전송 표를 추가한다.
- 한계: 네이티브 크래시와 utility process 오류는 잡히지 않는다. Swift 도우미·위젯도 대상이 아니다. 필요하면 Sentry 도입을 따로 검토한다.
- 읽는 법: 사용자가 약 8명이므로 비율은 항상 인원수와 함께 쓴다.

## 완료 조건

- [ ] 기획 내용 확인(먼저 풀어야 할 것 1~4 결정)
- [x] 동의 문서(개인정보 처리방침)·`DATA_PRIVACY.md` 갱신(#614 UI)
- [x] 동의 버전 `2026-12-17`로 올림(서버와 같은 날 배포 필요)
- [ ] 허용 목록과 동의 전 큐 구현
- [ ] 동의 철회·오프라인·전송 실패 예외 확인
- [ ] 금지 필드가 나가지 않는다는 테스트
- [ ] 개인정보 처리방침 `자세히` 캡처로 디자인 확인(`FocusOn-design/captures/telemetry-consent/`)
- [ ] 테스트 완료
- [ ] 실제 오류가 발생했다면 오류별 `기능명-오류명-ERROR.md` 작성
- [ ] `posthog-REPORT.md` 작성
- [ ] `CONTEXT.md`, `NEXT_TASK.md`, `DECISION_RECORD.md` 갱신
