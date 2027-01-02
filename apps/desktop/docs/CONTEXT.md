# Desktop 작업 컨텍스트

- 2027-01-02 동의 문서의 화면 글자·카메라 문구를 실제 동작에 맞추고 동의 버전을 `2027-01-02`로 올렸다(결정 071). 서버 `CURRENT_CONSENT_VERSION`과 같은 PR이다.
- 2026-12-22 [#699](https://github.com/What-a-move/FocusOn/issues/699) Chrome 전경을 `windowId`로 구분해 쇼츠를 넘겨도 context를 유지하고(결정 068), 할 일 고르기·집중 끝 리포트의 빈 화면을 없앴다(결정 069). 할 일 확인·저장 대기는 입력 화면 그 자리에서 보인다(결정 070).
- 2026-12-19 [#671](https://github.com/What-a-move/FocusOn/issues/671) 동의 문서 '국외로 보내는 정보'에 보내는 시기와 방법, 보관 기준을 넣고 동의 버전을 `2026-12-19`로 올렸다(결정 065). 서버 `CURRENT_CONSENT_VERSION`과 같은 PR이다.
- 2026-12-18 [#651](https://github.com/What-a-move/FocusOn/issues/651) 동의 문서의 외부 AI 제공자에 OpenAI를 반영하고 동의 버전을 `2026-12-18`로 올렸다(결정 063). 서버 `CURRENT_CONSENT_VERSION`과 같은 PR이다.
- 2026-12-17 [#639](https://github.com/What-a-move/FocusOn/issues/639) 네이티브 크래시 미니덤프를 기기에만 남긴다(`crashReporter`, 업로드 없음). 덤프는 `userData/Crashpad`에 두고 30일·최신 5개만 보관한다(결정 061). [기획](features/crash-reporter-PLAN.md)
- 2026-12-17 [#636](https://github.com/What-a-move/FocusOn/issues/636) 릴리스 워크플로에 가드를 넣었다. 공개 릴리스(태그 푸시, `publish=true`)는 서명 시크릿(`CSC_LINK`·`CSC_KEY_PASSWORD`)이나 공증 시크릿(`APPLE_*`)이 비면 실패하고, 태그 커밋이 `origin/main`·`origin/dev`에 없어도 실패한다. 드라이런(`publish=false`)은 경고만 한다(결정 060). 위젯 버전은 `build-native.cjs`가 앱 버전으로 주입한다.
- 2026-12-17 [#614](https://github.com/What-a-move/FocusOn/issues/614) 허용 목록의 이벤트 8개(`login_done`, `permissions_done`, `extension_connected`, `focus_first_start`, `focus_start_latency`, `goal_confirm_latency`, `renderer_error`, `main_error`)를 앱 흐름에 연결했다. Renderer는 `telemetryEvents`(`shared/api/telemetry-api.ts`) 한 곳을, Main은 `index.cts`의 로거 감싸기 한 곳을 쓴다. 전송 지점과 ms 구간은 [posthog-PLAN.md](features/posthog-PLAN.md)의 `이벤트별 전송 지점` 표를 따른다.
- 2026-12-17 [#614](https://github.com/What-a-move/FocusOn/issues/614) 계정 삭제가 성공하면 설정 계정 탭이 `telemetryApi.setEnabled(false)`를 호출해 사용 통계 전송을 끄고 기기 큐를 지운다(결정 059). 호출 실패는 삼키고 삭제 흐름을 막지 않는다.
- 2026-12-17 [#614](https://github.com/What-a-move/FocusOn/issues/614) 사용 통계를 개인정보 처리방침 동의 문서에 포함했다. 현재 버전의 필수 동의와 권한 단계가 서버에 저장되면 Main이 사용 통계를 켠다. 동의 문서 버전은 `2026-12-17`로 올렸다(서버와 같은 날 배포, 결정 059). 설정에서 화면 분석 동의 철회가 성공하거나 계정을 삭제하면 전송을 중단하고 기기 대기열을 삭제한다. 릴리스 빌드에서 전송하려면 사용자가 GitHub secret `FOCUSON_POSTHOG_KEY`를 등록해야 한다.
- 2026-12-05 #479: 동의 문서에 국외 이전 고지를 넣고 동의 버전을 `2026-12-05`로 올렸다. 서버 동의 버전과 함께 배포해야 한다(결정 054).
- Desktop UX 보완 [PR #590](https://github.com/What-a-move/FocusOn/pull/590)은 기존 저장 목표의 집중 시작·추가·재시작 호환을 유지한다(결정 055). 회고 저장 중 중복 요청을 막고, 같은 리포트에서 완료한 할 일을 새로고침해도 복원한다. 확장 설치 오류와 알림 가이드를 보완했고 로그아웃 시 계정별 재시작 설정을 지운다.
- 2026-12-09 [#579](https://github.com/What-a-move/FocusOn/issues/579) 로드맵 6-2단계(Electron 자동 업데이트 + `v*` 태그 GitHub Actions 릴리스 CI/CD)를 완료해 푸시했다(PR #578 기반 스택 브랜치, 디자인 확인 대기 · `auto-update-REPORT.md` / 결정 053).
- 2026-12-09 [#569](https://github.com/What-a-move/FocusOn/issues/569) 영어 목표 대응을 위해 목표 문구·질문 답변·세션 시작/추가 최대 길이를 `2~40자 → 2~100자`로 상향하고 말줄임 `title` 툴팁을 보완했다(결정 052). [기획](features/goal-length-100-PLAN.md) · [결과](features/goal-length-100-REPORT.md)
- 2026-12-09 [#567](https://github.com/What-a-move/FocusOn/issues/567) 배포 전 9개 영역 전 기능 점검 및 서비스 감사 Desktop 항목 1·6을 완료했다: ① Preload `saveFocusSettings` `preDistractionReminderEnabled` 누락 수정, ② 설정 › 계정 삭제(`auth:account:delete` → `DELETE /api/v1/users/me`) 종단 연결(결정 051), ③ 메인 창 `render-process-gone` 크래시 복구(`main-window-recovery.cts`), ④ `SettingsShell` 사이드바 로그아웃 실패 시 홈 이동 차단·오류 토스트 표시, ⑤ `retained-notification.cts`로 `PreDistractionReminder`·`GOAL_ADD` 알림 참조 유지. [결과](features/pre-release-full-audit-REPORT.md)
- [#561](https://github.com/What-a-move/FocusOn/issues/561) 패턴 첫 이탈 막대는 선택 기간 전체 집계를 사용하고, 누락·오형식이면 최근 10회 표본을 사용한다. [결과](features/first-off-task-histogram-REPORT.md)
- 2026-12-08 [#555](https://github.com/What-a-move/FocusOn/issues/555): 학습 노트 상세의 ‘한눈에 보기’ 아래에 ‘다음에 할 일’을 표시하고 근거 부족 제목을 수정했다. 목표 입력을 바꿀 때 확인 질문 횟수와 소진 상태를 초기화한다(결정 050). [결과](features/team-feedback-notes-goal-REPORT.md)
- [#560](https://github.com/What-a-move/FocusOn/issues/560) 자정 이후 조회에 실패하면 같은 계정의 전날 위젯 기록을 마지막 날짜 표시용으로 유지한다. 계정 전환과 로그아웃은 기존처럼 비운다.

- 2026-12-07 확정 시안을 반영했다(#531): 설정 카드 레이아웃·포키 제거·빨간 저장 실패 토스트, 메신저 안내 두 줄(설정·온보딩 공용 `MessengerEffect`), 기록 달력 팝업. 동작·API는 그대로다. [결과](features/design-comp-apply-REPORT.md)

- 2026-12-07 집중 화면과 그 안의 창에 D안을 적용했다(#542). 상태·전환 규칙은 그대로다. [결과](features/session-screen-d-REPORT.md)

- 집중 중 끝내기 실패 안내(제목·타이머 아래 문구)와 카메라 멈춤 `설정에서 확인`을 넣었다(#535). [결과](features/session-end-camera-REPORT.md)

- 2026-12-07 할 일 고르기·집중 준비에 D안을 적용했다(#541). 공부로 볼 범위는 집중 준비의 `이번에 할 일`에서 보고 고친다(결정 048). [결과](features/pick-setup-d-REPORT.md)

- 할 일 고르기에서 끝낸 할 일을 볼 수 있다(#533). 다시 하기는 `goal:reopen`(PATCH OPEN), 지우기는 5초 뒤 DELETE이며 둘 다 되돌릴 수 있다. [결과](features/finished-todos-REPORT.md)

- 2026-12-07 [#537](https://github.com/What-a-move/FocusOn/issues/537) 집중 리포트·회고 D안 작업에서 집중 직후의 리포트는 사이드바 없이, 홈·기록·노트 진입은 기록 사이드바와 함께 표시한다. [결과](features/report-layout-d-REPORT.md)

- 2026-12-07 [#538](https://github.com/What-a-move/FocusOn/issues/538) 학습 노트 목록·상세와 패턴에 D안을 적용했다. 패턴은 7개 시간대와 첫 이탈 표본으로 그리며 화면에서 미리 알림을 저장할 수 있다. [결과](features/notes-pattern-d-REPORT.md)

- 2026-12-05: 집중 시작·연장 최대값을 12시간(720분)으로 늘렸다. 서버의 12시간 지원은 #528에서 반영했다(결정 049).

- 2026-12-05 배포용 전환: 소프트웨이브 시연 기능(시연 시작·시연 코드·Chrome 자동 연결·10초 포키·⌘⇧D)을 지웠다(결정 046).

- 포키가 macOS 알림 배너를 가리는 문제를 줄이도록 일반 포키 창을 낮은 높이로 표시한다. 일반 세션과 전체 화면 앱에서는 실기기 확인이 필요하다. [#520](https://github.com/What-a-move/FocusOn/issues/520)

- 목표 시간 도달 시 macOS 알림과 소리로 알리고, 클릭하면 집중 화면을 연다(#503). 실기기 알림 QA는 남았다.

- Discord 데스크톱은 창 주제와 관계없이 OCR 없이 고정 메신저 ID만 보낸다. YouTube 수집 논의와 로그인 API 논의 두 합성 사례를 관측·전송 회귀 테스트에 추가했다. [#502](https://github.com/What-a-move/FocusOn/issues/502)

- 화면 기록 설정을 열 때 허용 전 상태면 캡처 목록을 조회해 macOS 설정에 앱을 등록한다(#493). 새 Mac 실기기 확인은 남았다.

- 리포트 흐름에서 서버의 연장 대기 구간을 일시정지처럼 빼고 시간순으로 배치한다. 자동 테스트로 확인했고 실계정 확인은 남아 있다. [#477](https://github.com/What-a-move/FocusOn/issues/477)
- 재동의 후 제외 사이트·앱 단계는 기존 목록을 복원한다. 조회에 실패하면 빈 목록을 저장하지 않고 재시도한다.

- Chrome 제외·민감 안내의 Desktop 소비 및 Extension 탭 전환 보호를 구현했다. BE #428 전경 상태를 소비한다. 등록한 사이트만 제외로 표시하고, 분석 제한 화면은 공통 보호로 안내한다. [#398](https://github.com/What-a-move/FocusOn/issues/398)

> Frontend(`apps`) 담당자가 Desktop 작업을 시작할 때 읽는 플랫폼 전용 문서다.
> 작업이 끝나면 현재 상태와 다음 담당자가 알아야 할 내용을 갱신한다.

## 담당 영역

- Frontend 공통 담당 범위: `apps/`
- 이 문서의 대상 앱: `apps/desktop/`
- macOS Electron 데스크톱 앱
- React + TypeScript 화면
- 학습 세션과 타이머
- 화면 부유형 두더지 마스코트와 집중 상태 피드백
- Google 로그인 및 Chrome Extension 연결 상태
- 활성 앱 확인과 화면 분석 연결
- 카메라 권한 및 로컬 카메라 분석(AVFoundation + Apple Vision, Notion AI 분석 계약 5) 결과 연결

## 현재 상태

### 완료된 작업

- `test:electron`이 테스트 전에 Electron 바이너리를 한 번 설치해 병렬 테스트의 동시 설치 충돌(os error 17)을 막았다. [#641](https://github.com/What-a-move/FocusOn/issues/641) · [오류 문서](features/desktop-test-electron-install-race-ERROR.md)

- Main 프로세스 잡히지 않은 예외·거부를 코드만 기록(`main_error`)하고, 세션 감시 루프 비동기 예외를 막았다. auth-api·감시 루프·IPC 신뢰 발신자·업데이트 주기 테스트를 추가했다. [#635](https://github.com/What-a-move/FocusOn/issues/635)

- 재동의 화면은 현재 문서에 동의한 필수 항목과 기존 카메라 동의를 불러온다. 바꾸지 않은 카메라 동의는 저장 대상에서 제외한다. [#461](https://github.com/What-a-move/FocusOn/issues/461)

- Desktop 할 일 교체, 목표 진행·하루 달성·연속 기록, 종료 회고, 설정·온보딩에서 설치된 학습용 메신저 선택을 지원한다. 지원 메신저는 캡처·OCR 없이 보호 상태와 고정 ID만 보낸다. 달성일 포키와 체크 배지의 표시 영역을 분리했다. [#391](https://github.com/What-a-move/FocusOn/issues/391) · [결과](features/desktop-session-redesign-REPORT.md)
- macOS 메뉴바와 WidgetKit 소형·중형 목표 진행률을 서버 진행 요약에 연결했다. [#412](https://github.com/What-a-move/FocusOn/issues/412) · [결과](features/progress-surfaces-REPORT.md)

- 날짜별 집중 기록에 선택 일간 흐름을 표시하고 학습 노트의 돌아가기·복사 안내를 개선했다. [#410](https://github.com/What-a-move/FocusOn/issues/410) · [결과](features/daily-flow-note-REPORT.md)
- 회차 리포트와 일간 흐름의 활동 시간 표기를 통일했다. 연장 대기 구간을 확인할 수 없는 회차는 서버가 확정한 판정별 합계로 막대를 표시한다. [#460](https://github.com/What-a-move/FocusOn/issues/460)
- 집중 기록 패턴 탭에서 기간별 요일·시간대/할 일 종류 집중률과 첫 이탈 변화를 표시한다. 서버 집계는 제안 단계다. [#408](https://github.com/What-a-move/FocusOn/issues/408) · [결과](features/record-patterns-REPORT.md)
- 종료 리포트에 직전 비교 가능 회차 대비 목표 활동 비율 차이를 표시한다. [#406](https://github.com/What-a-move/FocusOn/issues/406) · [결과](features/report-comparison-REPORT.md)
- 종료 리포트의 포키 반응·복귀 시간은 전송과 복귀가 확인된 종료 이력으로 표시한다. [#404](https://github.com/What-a-move/FocusOn/issues/404) · [결과](features/report-poki-REPORT.md)

- 집중 리포트 흐름에 제외 사이트 구간(`EXCLUDED`)과 범례를 더하고, 분석 안 됨에서 `excludedDurationMs`를 뺀다. 필드가 없는 구버전 서버는 기존 계산을 쓴다. BE #446과 배포 시점을 맞춘다.
- 집중 리포트의 시간순 흐름과 최장 연속 집중은 서버 확정 구간을 기준으로 보여 준다. [#402](https://github.com/What-a-move/FocusOn/issues/402) · [결과](features/report-timeline-REPORT.md)

- 집중 리포트의 할 일별 시간·이탈 경로를 구현했다. 서버에서 회차별 집계와 분석 출처를 공개하면 실계정에서 확인한다. [#400](https://github.com/What-a-move/FocusOn/issues/400) · [결과](features/report-detail-REPORT.md)
- 목표·기록 설정의 미리 알림과 최근 첫 이탈 기록을 사용한 macOS 알림을 연결했다. [#395](https://github.com/What-a-move/FocusOn/issues/395) · [결과](features/pre-distraction-reminder-REPORT.md)

- Desktop 할 일 교체, 목표 진행·하루 달성·연속 기록, 종료 회고, 설정·온보딩의 학습용 메신저 선택을 연결했다. 달성일 포키와 체크 배지의 표시 영역을 분리했다. [#391](https://github.com/What-a-move/FocusOn/issues/391) · [결과](features/desktop-session-redesign-REPORT.md)

- 집중 리포트에 분류된 딴짓 기록 건수 비율과 첫 연속 이탈 시각을 표시하고 화면 분석 동의 상세에 저장 목적을 추가했다. [결과](features/report-off-task-category-REPORT.md)

- 집중 중 오프라인·제외 앱·민감 화면·카메라 사용 불가 안내를 연결했다. macOS 앱 기동과 브라우저에서 안내 4종 및 해제를 확인했다. 실제 계정으로 집중을 시작한 뒤 기기 상태를 바꾸는 검증은 남아 있다. [결과](features/session-notices-REPORT.md)

- DR-024·DR-030: 목표 확인에서 AI 프로필 목록을 검토·편집하고, 집중 준비에서 할 일을 최대 3개 골라 시작한다. 집중 화면에서 기존·새 할 일을 추가할 수 있으며, GOAL_ADD_PROMPT는 같은 활성 세션의 추가 화면으로 안내한다. 앱 메타데이터는 RELATED와 MATCHED가 모두 있을 때 재수집 없이 통과한다. [결과](features/session-goal-profile-REPORT.md)

- 이슈 [#282](https://github.com/What-a-move/FocusOn/issues/282)(2026-11-19): 약하게 자동 숨김, 보통 연속 1·2·3차, 적극 5초 잠금과 공부 표시 토스트를 구현했다. 주 화면의 Electron 흐림 오버레이를 macOS 전체 화면 Space와 일반 Space에서 확인했다. [결과 리포트](features/poki-intensity-REPORT.md) · 결정 043. 상태별 캡처 디자인 확인 대기.

- Issue #173(2026-11-08): 화면 위 포키 알림 개편. 포키가 먼저 화면 오른쪽 아래에서 크게 고개를 내밀어 표정으로 알리고, 0.6초 뒤 흰 카드(이름표·말·설명·버튼)가 포키 왼쪽에 뜬다. 상황별 이미지 `poki-peek-*.png` 6장, 포키 대사 반말(적극은 약 올리는 말투), F07 오류는 존댓말 유지. 버튼 `확인했어`(→목표 안내)·`알겠어`. 서버 알림 API 전이라 실제 왕복은 미검증.
- Issue #175(2026-11-08): 큰 글자(h1·h2·집중 타이머·목표 문구·큰 숫자·연결 코드)에 페이퍼로지 적용, 작은 글자는 Pretendard 유지. 글꼴은 `public/fonts/`(TTF 2종)에 넣어 인터넷 없이도 보인다. 토큰 `--fo-font-display`.
- Issue #179(2026-11-08): 상황별 새 포키 이미지로 교체. 오류는 걱정, 없음은 두리번, 온보딩·설정은 플러그·동의·열쇠, 완료는 축하 포키. 집중 달력·프로필 얼굴은 기존 유지.
- Issue #183(2026-11-09): 폴더 구조를 가벼운 FSD(`app` → `features` → `shared`)로 정리. 여러 화면이 쓰던 API·사이드바·설정 틀·오류 문구·공용 CSS를 `shared/{api,ui,lib,styles}`로 옮기고 `features/` 사이 import를 없앴다(16곳 → 0). ESLint `no-restricted-imports`가 규칙을 검사한다. 화면·동작 변경 없음. 규칙은 `apps/docs/FOLDER_STRUCTURE.md`, 결정 037.
- Issue #185(2026-11-09): 공용 CSS 3개를 공용·화면 전용으로 나눴다. `dashboard.css` → `shared/styles/app-shell.css`+홈 전용, `settings.css` → `settings-shell.css`+설정 전용, `onboarding.css` → `onboarding-window.css`+온보딩 전용. 값·클래스는 그대로이고, dev 빌드와 모든 요소의 계산된 스타일을 비교해 같음을 확인했다(라이트·다크, 창 크기 4개, 화면 상태 38개).
- Issue #189(2026-11-09) 시연 모드는 Issue #280(2026-11-18)에서 지웠다. 서버 알림·종료·리포트 API가 생겨 실제 서버로 시연한다(결정 038 폐기).
- Issue #214(2026-11-10): 서버 세션 종료 API(#164) 연동. 집중 끝내기 요청에 종료 시점 전체 누적값 `{ accumulatedActiveMs }`를 보내고(재시도는 처음 값·키 유지), 명령 응답이 `409 SESSION_ABANDONED`면 heartbeat와 같이 ABANDONED로 정리한다. 실제 서버 연동 QA는 로컬 서버를 최신 dev로 다시 빌드한 뒤 진행.
- Issue #229(2026-11-13): 잠자기 뒤 서버(Docker) 시계가 15분 넘게 뒤처지면 정상 refresh 응답을 버려 다음 갱신에서 `AUTH_TOKEN_REUSE_DETECTED`로 강제 로그아웃되던 문제 수정. 토큰 만료 시각을 응답 `Date` 헤더 기준 남은 수명으로 바꿔 저장한다(결정 042). 실제 잠자기 재현 QA는 남음.
- Next.js 기본 화면을 FocusOn 로그인·온보딩 시작·홈 화면으로 교체했다.
- Desktop 앱 기본 실행·빌드 구조를 확인했다.
- 공통 모노레포와 pnpm Workspace·Turborepo를 사용한다.
- Next.js App Router와 Tailwind CSS v4 기반 화면 구조를 확인했다.
- Main·Preload TypeScript Build, Next.js Static Export, `app://` Production Loading 방향을 확정했다.
- Single Instance, Main Window 닫기, Settings Route, Floating Window 위치·Drag 기준을 확정했다.
- IPC Channel·오류 형식과 macOS 권한 요청 UX를 확정했다.
- Google OAuth 기본 브라우저·loopback callback 방식과 로그인용 Main·Preload IPC 계약을 확정했다.
- Electron Main·Preload 진입점과 전용 TypeScript Build를 추가했다. 개발 `127.0.0.1:3000` 및 정적 `app://focuson/` 화면을 실제 앱에서 확인했다.
- Main Window 닫기 시 숨김, 두 번째 실행 시 기존 창 재표시, 외부 Navigation·새 Window 차단과 기본 권한 거부를 구현했다.
- `window.focusOn.auth`의 상태 조회·로그인 시작·로그아웃·상태 Event 구독 경계와 공통 Type을 구현했다. Main은 현재 창의 Main Frame과 입력값을 검증한다.
- 초기 IPC 경계만 있을 때는 인증 정보 저장소와 Backend API가 없어 `SERVICE_UNAVAILABLE`을 반환했다. 이후 Main에 Backend 인증 요청과 macOS Keychain 보관을 연결했다.
- Issue #22 범위는 로그인 완료 후 온보딩 시작 화면 진입까지로 정리했다. 닉네임·Extension 연결·권한·제외 사이트 설정은 후속 Issue로 분리한다.
- 2026-10-19 원격 `dev`(`0776ce3`)에서 Backend Access JWT 서비스 병합을 확인했다. exchange·refresh·auth/me·logout API는 여전히 미구현이며 서버 담당 일정은 미확인이다.
- Google 데스크톱 Client ID가 있을 때 Main이 기본 브라우저를 열고 `127.0.0.1` 임시 callback에서 state·code를 검사하는 흐름을 구현했다. 5분 timeout·취소·중복 요청·listener 정리도 다룬다. 서버가 실제 토큰을 발급하기 전에는 로그인 성공으로 바꾸지 않는다.
- Main에 Google code 교환, refresh rotation, auth/me 복구, 서버 로그아웃 요청과 macOS Keychain Refresh Token 보관을 연결했다. `FOCUSON_API_BASE_URL` 설정이 필요하다. 서버 인증 API는 원격 `dev`에서 아직 미구현이므로 실제 Google 계정 왕복은 확인하지 못했다.
- Renderer에 Google 로그인 버튼, 오프라인 재시도, 로그아웃과 `onboardingStatus` 기반 온보딩 시작 화면·홈 전환을 연결했다. 온보딩 단계 진행은 Issue #22에 포함하지 않는다.
- `FocusOn-Design`의 로그인·온보딩·홈 HTML과 동일한 로고·포키·메뉴 에셋을 사용해 Renderer 시안을 맞췄다. 브라우저에서 세 화면을 원본 HTML과 대조하고 Production Electron `app://focuson/` 로그인 화면의 에셋 로딩도 확인했다. Figma `Desktop UI` 캔버스 구조·스크린샷은 확인했지만 세부 `get_design_context`는 Figma Starter 호출 한도에 막혀 HTML 시안을 세부 기준으로 삼았다.

### 진행 중인 작업

- #508 부스용 시연 진입과 포키 로컬 트리거 구현, EC2 전용 계정·설치본 실기 리허설 대기. [기획](features/software-wave-demo-PLAN.md) · [결과](features/software-wave-demo-REPORT.md)

- #391 QA 후속으로 분석 제외 사이트에 파비콘을 표시한다. Electron에서 YouTube·X·Netflix 및 로딩 실패 시 첫 글자 대체를 확인했다.

- Issue #29(2026-11-26): Desktop에서 모의 응답으로 학습 정리 상태와 노트 열기·복사를 확인했다. #129 디자인 검토용으로 대기·생성·근거 부족·완료·실패 화면을 캡처했다. 신규 사용자용 화면 분석 동의에 복습 노트 생성 목적과 저장 범위·보관 기간을 반영했다. 현재 사용자가 없어 기존 사용자 이관은 생략한다. 실제 동의·근거 저장과 30초 경계 QA는 [다음 작업](NEXT_TASK.md#issue-29-학습-정리-동의와-실제-연동-qa)에 정리했다.

- [#370](https://github.com/What-a-move/FocusOn/issues/370) 집중 리포트 일시정지 표시: Desktop 조회·시간 축·실제 시각 목록을 구현했다. 서버 [#356](https://github.com/What-a-move/FocusOn/pull/356)를 반영한 테스트 환경에서 멈춤·재개·멈춘 채 종료·이전 회차·조회 재시도를 확인했다. [기획](features/report-pause-timeline-PLAN.md) · [결과](features/report-pause-timeline-REPORT.md)

- Issue #101 모듈 연동 로거(2026-10-29): Main 공용 `log()`가 JSON 한 줄을 `userData/logs/focuson.log`에 쌓는다(1MB 회전, 허용 필드만, 제목·본문은 글자 수). 모든 서버 요청에 `X-Trace-Id`와 `api.*`/`decision.*` OUT·IN·fail, 세션 `state.transition`, `notify.fire`, `power.suspend/resume`을 남긴다. 서버 쪽 traceId 기록이 붙으면 추적표로 실제 확인한다(결정 030).
- Issue #36에서 `FocusOn-design/onboarding.html` 시안(2026-10-21 합의 순서)에 맞춰 온보딩 4단계 UI를 구현했다: 닉네임(`/onboarding`) → Extension 연결(`/onboarding/extension`) → 권한·동의(`/onboarding/permissions`, 동의 → 권한 확인) → 분석 제외 사이트(`/onboarding/sites`). 서버 호출은 Main `OnboardingService`가 Desktop 토큰으로 처리한다(만료 시 refresh 1회·재시도 1회). Backend 온보딩 API가 아직 없어 실제 왕복은 미검증이다. macOS 권한(화면 기록·카메라·시험 알림)은 Main IPC로 실제 연결했다. 로그인 뒤 온보딩이 필요한 사용자는 `/onboarding/`으로 이동한다(2026-10-22).
- 서버 API 병합 뒤 실제 Google 계정 왕복, Keychain 저장·복구, 신규·기존 사용자 화면 진입의 수동 QA가 필요하다.
- 로그인 후 온보딩은 닉네임 → Extension 연결 → 필수 권한·동의 → 분석 제외 사이트 설정 순서로 진행하며, 완료 뒤 대시보드에 진입한다. 목표·시간·개입 설정은 대시보드 `오늘 학습`의 별도 흐름이다.
- 온보딩 재개는 `GET /api/v1/users/me/onboarding-readiness`의 `currentStep`으로 결정한다. 앱 시작·복귀 때 Desktop Main이 OS 권한을 다시 확인하고 준비 상태를 갱신한다. API 구현은 Backend 담당 범위다.
- 화면 위 포키는 F04 이탈·F05 휴식 제안(Issue #63)과 F07 연결 끊김(2026-11-03)을 구현했다. F07은 실행 중이던 세션을 서버가 확장 연결 끊김(`EXTENSION_UNLINKED`)·Chrome 사이트 접근 꺼짐(`REQUIRED_PERMISSION`)으로 멈췄을 때만 띄우고 `앱 열기`로 FocusOn을 연다. F06(분석 제외·민감)은 시안대로 아무것도 띄우지 않고, 위치 옮기기는 시안에 없어 만들지 않는다. heartbeat가 멈춤을 주면 Desktop도 서버 시간으로 멈춘다(`focus-session-heartbeat-status-ignored-ERROR.md`). 휴식 포키 에셋이 남아 있다.
- Desktop 연결 코드 발급·readiness polling과 Extension의 최초 pairing 클라이언트는 구현돼 있다. 세션 상태 명령·Heartbeat 동기화는 Issue #48에서 구현했다. 실제 Backend 왕복 QA가 남아 있다.

- Issue #41(2026-10-24): 홈 대시보드를 `FocusOn-design/main.html`대로 `features/dashboard/`에 구현했다. 집중 달력·오늘 집중 분·이번 달 일수·지난 목표는 Main `ReportService`(리포트 IPC)로만 받고, 로딩·오류·오프라인(마지막 확인 시각)·빈 상태를 보여 준다. 리포트 API가 dev에 없어 실제 왕복은 미검증이며, 가짜 bridge로 라이트·다크·오프라인 화면을 확인했다.

- Issue #44(2026-10-24): 목표 설정(D06·D07)을 `FocusOn-design/goal-setting.html`대로 `/goal/`에 구현했다. 홈 `목표 설정하기`에서 들어오고 ✕로 홈에 돌아간다. AI 결과 4종·질문 최대 2회·AI 장애/오프라인/질문 소진 시 수동 확정·저장 성공 후 완료 화면을 Main `GoalService`(목표 IPC)로 처리한다. 목표 API가 dev에 없어 실제 왕복은 미검증이며, 가짜 bridge로 약어 확인→확정→저장, AI 장애, 추천 선택(다크)을 확인했다. 완료 화면 `집중 시간 정하기`는 세션 설정 Issue에서 연결한다.

- Issue #46(2026-10-24): 세션 설정(D09)을 `FocusOn-design/session-setup.html` 레이아웃으로 `/session-setup/`에 구현했다. 시간 선택지는 Notion 계약(30분·1시간·2시간·직접 5~300분)을 따른다. 기본값은 집중 설정 API, 시작은 Main `SessionService`(Idempotency-Key·X-Device-Id·기기 시간대)로 보낸다. 목표 설정 완료 화면에서 들어오고 `홈으로`로 나간다. 세션 API가 dev에 없어 실제 시작은 미검증이며, 가짜 bridge로 키보드 이동·범위 제한·알림 0개 차단·오프라인 뒤 같은 키 재시도·시작 성공(다크)을 확인했다. 집중 화면(타이머)은 다음 Issue다.

- Issue #48(2026-10-25): 집중 화면(D10·D11·D15·D16)을 `FocusOn-design/session.html`대로 `/session/`에 구현했다. 타이머는 Main `SessionRuntime`이 monotonic clock으로 세고 1초 목표 도달·10초 heartbeat를 처리한다. 일시정지·재개·연장·종료는 Idempotency-Key·If-Match-Version, 버전 충돌 시 최신 조회, 앱 재실행 시 APP_RESTART 일시정지, 서버 자동 종료(ABANDONED) 안내를 처리한다. 세션 API가 dev에 없어 실제 왕복은 미검증이며, 가짜 bridge로 실행·멈춤·끝내기 확인·시간 종료(Esc로 안 닫힘)·연장·완료(다크)를 확인했다. 개발 중 오류 2건(Tailwind `ring` 클래스 충돌, dialog margin 초기화)을 ERROR 문서로 남겼다.

- Issue #54(2026-10-25): 화면 분석 1단계. Swift 도우미(`native/observer`, macOS 14+)로 맨 앞 앱·창 제목·설치된 앱 목록을 읽고, Main `ScreenObserver`가 세션 `RUNNING` 중 같은 화면 15초 유지 시 관측 1건(Chrome 건너뜀, 제외 앱·FocusOn 창·지원하지 않는 브라우저 `EXCLUDED`, 고정 민감 앱·창 제목 단어 `PRIVACY_BLOCKED`, 그 외 `APP_META`)을 만든다. 서버 전송은 2단계다. 분석 제외 앱은 번들 ID로 이 기기에만 저장하고 온보딩 제외 단계에서 고른다(`exclusions.html` 앱 대화상자). 세션 중 화면 기록 권한이 꺼지면 바로 `AUTO_PAUSED` + `local-events`를 보내고 집중 화면에 `권한 꺼짐` 안내를 보여 준다. dialog 가운데 정렬을 `globals.css`에서 한 번에 고쳤다(ERROR 문서). `local-events` API가 dev에 없어 실제 왕복은 미검증이다.

- Issue #56(2026-10-25): 화면 분석 2단계. 관측을 Main `AnalysisSender`가 `POST /sessions/{id}/analysis-runs`로 바로 보낸다(clientRunId·세션별 sequence·`APP_META`, 제외·민감은 상태만). 다시 보내거나 쌓지 않고 429면 60초 쉰다. `analysis-runs` API가 dev에 없어 실제 왕복은 미검증이다.

- Issue #63(2026-10-26): 화면 분석 4단계. Main `InterventionWatcher`가 10초마다 서버 알림을 조회해 화면 위 포키 창(`/floating/`, `floating-poki.html` F04·F05)과 macOS 알림으로 보여 주고, `조금 더 보기`·`잠시 쉬기`·닫기를 acknowledgements로 기록한다. 평소에는 아무것도 띄우지 않는다. 알림 API가 dev에 없어 실제 왕복은 미검증이며, 가짜 bridge로 말풍선·목표 안내 흐름을 확인했다.

- Issue #71(2026-10-26): 화면 분석 5단계. Swift 도우미 `ocr`이 맨 앞 창 하나만 `SCScreenshotManager`로 캡처해 Vision(`ko-KR`·`en-US`)으로 글자만 돌려준다(이미지는 도우미 안에서 버림). Main `analyzeObservation`이 `APP_META` 결과가 관련 없음·판단 보류이고 아직 같은 화면이면 정리한 글자를 `DESKTOP_APP_OCR`로 다시 보낸다(늦은 응답 버림, 민감 글자는 `PRIVACY_BLOCKED`). Vision 한국어 인식은 저장된 화면 캡처로 확인했고, 창 캡처는 화면 기록 권한이 있는 실제 앱에서 확인이 남아 있다.

- 실제 앱 QA(2026-11-03): 화면 분석 1·2·4·5단계를 실제 Electron + 로컬 서버(없는 분석·알림 API만 QA 중계 서버)로 끝까지 확인했다(`features/screen-analysis-REPORT.md`). 같은 날 목표 직접 확정 → 세션 설정 → 시작(중복 클릭에도 세션 1개) → 멈추기·재개를 실제 서버로 확인했다(`features/session-setup-REPORT.md`). 온보딩 제외 앱 대화상자 아이콘·폭·제목 오류 2건을 고쳤다(ERROR 문서).

- Issue #73(2026-10-27): 세션 결과 화면(`/session-result/`, `session-result.html` D16·D18). 세션이 끝나거나 자동 종료되면 집중 화면이 결과 화면으로 넘긴다. Main이 `GET /sessions/{id}/summary`·`/learning-summary`를 조회하고, 화면은 시간·집중 흐름(분석 안 됨 = 실제 시간 − 분석 구간, 목표 활동 비율은 관련+무관 1분 이상일 때만)·기록·학습 정리 상태를 보여 준다. 정리가 대기·생성 중이면 5초마다 다시 조회한다. summary 응답 형식은 Notion에 시간 필드 이름만 있어 제안 형식(결정 027)으로 만들었고 백엔드 확인을 기다린다. 실제 API가 없어 가짜 bridge로 6가지 상태를 확인했다.

- Issue #77(2026-10-27): 로그인·인증 경계 5건 수정(결정 028). 재로그인 오류 정리, Keychain·Google 교환 순서 보장, 복구·갱신 중복 소비 방지, 로그아웃 뒤 늦은 갱신 재저장 방지, 계정 전환 뒤 이전 요청 격리. 팀원 수정안(PR #75)의 Desktop 코드와 회귀 테스트 27개를 가져와 확인했다(수정 전 20개 실패 → 수정 후 통과). 실제 Google 계정 왕복은 미검증이다.

- Issue #80(2026-10-27): 설정 화면(`/settings/`, `settings.html`) 집중·분석·권한·화면 탭과 분석 제외 목록(`/settings/exclusions/`, `exclusions.html`)을 구현했다(결정 029). 홈 사이드바를 `AppSidebar`로 꺼내 `홈`·`설정`을 링크로 연결했다. 집중 설정은 `PUT focus-settings`로 바꿀 때마다 저장하고 실패하면 되돌린다. 제외 사이트는 서버 전체 교체, 제외 앱은 이 기기에 저장한다. 화면 모드는 `nativeTheme`으로 앱 전체에 적용한다. focus-settings·제외 도메인 API가 dev에 없어 실제 왕복은 미검증이며, 가짜 bridge로 6가지 상태와 저장·되돌리기·권한 다시 확인을 확인했다. 계정·기기 연결 탭은 다음 Issue다.
- Issue #80 QA(2026-10-31): 실제 Google 계정과 로컬 Docker 서버로 집중 설정·제외 사이트 저장, 제외 앱·화면 모드 재실행 유지, 서버 끊김 시 조회 재시도를 로그·DB로 확인했다(`settings-REPORT.md`). 서버에 없는 API가 `401 AUTH_RELOGIN_REQUIRED`로 응답해 홈에서 로그아웃되는 문제는 백엔드에 요청했다(`settings-missing-api-relogin-ERROR.md`). 권한 QA는 `open -a`로 실행해야 한다(README).
- 오류 표시 정리(2026-11-01): 빨간색은 실제 오류에만 쓴다(결정 031, #111). 오류 제목은 무엇을 못 했는지, 본문은 `shared/lib/error-text.ts`의 원인·할 일 문구다(결정 032, #115). 로그인 실패는 `LOCAL_APP_CONFIG_MISSING`·`LOCAL_BROWSER_OPEN_FAILED`·`LOCAL_GOOGLE_LOGIN_FAILED`·`LOCAL_KEYCHAIN_UNAVAILABLE`로 나뉜다. 시험 알림은 macOS가 거절하면 `shown: false`다(#118). 서버는 없는 API에 `404 NOT_FOUND`를 준다(백엔드 #112). Desktop은 "아직 준비 중"으로 안내하고 로그아웃하지 않는다(#119).

### 아직 진행하지 않은 작업

- 같은 창에서 글자만 바뀌는 경우(스크롤 등) 30초 재전송 (OCR 텍스트 비교, 결정 024에서 미룸)
- 설정 › 계정(닉네임·동의 철회·로그아웃)·기기 연결(코드 받기·연결 해제) 탭
- 카메라 분석 연동(AVFoundation + Apple Vision 로컬, 선택 동의)
- 인증·온보딩·리포트 외 Server API 클라이언트와 실제 Backend 왕복 QA
- 화면 위 포키 F06·F07 말풍선과 위치 옮기기
- 세션 결과의 `정리 보기`(학습 정리 상세)·`집중 기록` 이동 (해당 화면이 생길 때)
- 실제 Backend를 통한 Desktop 코드 발급·Extension 연결·readiness 반영 검증

## 현재 기술

- 프레임워크: Next.js, React, Electron
- 언어: TypeScript
- 스타일: Tailwind CSS v4, PostCSS, `app/globals.css`
- 패키지 관리: pnpm Workspace, 작업 실행: Turborepo
- 실행: Renderer는 `pnpm dev:desktop`, Electron은 별도 터미널에서 `pnpm --filter @focuson/desktop dev:electron`
- 빌드: `pnpm build:desktop` 또는 `pnpm turbo run build --filter=@focuson/desktop`
- 정적 앱 미리보기: `pnpm --filter @focuson/desktop preview:electron`
- 확정한 Build 방향: Main·Preload는 `dist-electron/`, Renderer는 Next.js `out/`, Packaging은 electron-builder

## 현재 데이터 흐름

```text
사용자
  → Desktop Renderer
  → Electron Main / macOS 기능
  → Server API 또는 AI 분석
  → 집중 상태·화면 부유형 마스코트·알림·리포트 화면

학습 세션의 시작·일시정지·재개·종료 상태와 기준 시간은 Server를 기준으로 관리하고,
Desktop은 카메라·화면·활성 앱 결과를 반영하는 주 클라이언트로 동작한다.
```

## 반드시 지켜야 하는 조건

- macOS 권한이 없는 상태에서도 앱이 비정상 종료되지 않아야 한다.
- 사용자가 분석 제외 앱이나 도메인으로 지정한 대상에서는 화면·OCR·AI 콘텐츠 분석을 중지하고, 타이머와 동의된 로컬 카메라 분석은 유지한다. 민감 화면 `PRIVACY_BLOCKED`에서는 카메라 분석도 중지한다.
- 카메라 분석은 명시적인 동의 후에만 시작한다.
- 원본 카메라 영상과 원본 화면을 기본 저장하지 않는다.
- 화면 부유형 마스코트 피드백은 집중 상태를 돕기 위한 안내이며 사용자를 모욕하거나 단정하지 않는다.
- 응원·경고 문구와 표시 모드는 사용자가 설정에서 변경할 수 있어야 한다.
- Extension에서 세션을 일시정지하면 Desktop도 동일한 세션 상태를 반영해야 한다.
- 기능 추가 전 `features/` 안에 기획서를 먼저 만든다.

## 참고 문서

- Desktop: `apps/desktop/docs/ELECTRON_ARCHITECTURE.md`
- Desktop: `apps/desktop/docs/IPC_CONTRACT.md`
- Desktop: `apps/desktop/docs/MACOS_PERMISSION_FLOW.md`
- Desktop: `apps/desktop/docs/WINDOW_LIFECYCLE.md`
- 루트: `docs/ARCHITECTURE.md`
- 루트: `docs/API_CONTRACT.md`
- 루트: `docs/DATA_PRIVACY.md`
- 루트: `docs/WORKFLOW.md`
- Extension: `apps/extension/docs/README.md`

## 작업 종료 시 갱신

- 완료·진행 중·미착수 작업
- 변경된 결정과 관련 문서
- 발생한 오류 보고서
- 다음 작업과 선행 조건

### 로그인 최종 연동 QA (2026-10-26)

- Server Google exchange·auth/me는 PR #51로 dev에 병합됐다. refresh/logout은 PR #60의 검토 브랜치이며 dev 미병합이다. 위의 과거 미구현 기록과 구분한다.
- 같은 PR의 최종 QA에서 logout 만료 401을 성공으로 처리하던 P2를 고쳤다. 결정 026과 auth-lifecycle-logout-expiry-ERROR.md를 따른다.
- Desktop 전체 Electron 89개 테스트, 실제 서버/PG/Keychain 33건 통과. 전체 Desktop build는 옛 SwiftBridging 중복 modulemap을 가린 임시 VFS QA 환경에서 통과했다. 일반 환경 복구·실제 UI·Google 계정 완료는 별도다.
