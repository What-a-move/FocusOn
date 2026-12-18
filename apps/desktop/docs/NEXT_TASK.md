# Desktop 다음 작업

- [#651](https://github.com/What-a-move/FocusOn/issues/651) 동의 화면 문구(OpenAI 표기) 디자인 확인 뒤 병합. OpenAI 조직 계정의 데이터 보관 설정 확인이 남았다.
- [#639](https://github.com/What-a-move/FocusOn/issues/639) 서명된 패키지 앱에서 크래시를 일으켜(`process.crash()` 등) `~/Library/Application Support/FocusOn/Crashpad/pending`에 덤프가 생기는지, 개발 실행의 덤프 위치를 확인한다. [결과](features/crash-reporter-REPORT.md)
- [#614](https://github.com/What-a-move/FocusOn/issues/614) 개인정보 처리방침 `자세히` 디자인 확인. 동의 문서 버전은 `2026-12-17`로 올렸으므로 서버 `CURRENT_CONSENT_VERSION`과 같은 날 배포한다. 계정 삭제 시 전송 중단은 #619로 반영했다.
- [PR #590](https://github.com/What-a-move/FocusOn/pull/590) 통합 QA에서 기존 한글 41~100자 목표 재사용, 새 영어 100자 목표의 서버·AI 연동, 첫 설치 macOS 알림 및 회고 저장 중 상태를 확인한다. 가이드 디자인은 후속 확인한다.
- [#579](https://github.com/What-a-move/FocusOn/issues/579) 자동 업데이트 모달 디자인 확인 · PR `#578` 병합 후 `#579` PR 생성, 릴리스 시크릿 등록(`FOCUSON_API_BASE_URL` · `FOCUSON_GOOGLE_CLIENT_ID` · `CSC_*` · `APPLE_*`) 뒤 단계 7 QA 진행
- [#569](https://github.com/What-a-move/FocusOn/issues/569) 디자인 확인 후 `dev` 병합(결정 052). BE·AI 100자 상향 반영 뒤 통합 QA(7단계)에서 41~100자 영어 목표의 명확화·저장·세션 시작·세션 중 할 일 추가를 함께 확인한다. [결과](features/goal-length-100-REPORT.md)
- [#567](https://github.com/What-a-move/FocusOn/issues/567) PR #568 병합 완료. 통합 QA(7단계)에서 실계정 탈퇴(204·재로그인 시 새 계정 생성), 설정·패턴 `미리 알림` 끄기 저장·재조회, 사이드바 로그아웃 오프라인 토스트, 미리 알림 배너 클릭 포커스를 확인한다. [결과](features/pre-release-full-audit-REPORT.md)
- [#561](https://github.com/What-a-move/FocusOn/issues/561) 디자인 확인(2026-12-08). 통합 QA에서 서버 #546 응답과 7일·30일 실제 값을 확인한다.
- [#555](https://github.com/What-a-move/FocusOn/issues/555) 디자인 확인(2026-12-08). 통합 QA에서 실제 계정의 다음에 할 일과 목표 질문 횟수를 확인한다.
- [#523](https://github.com/What-a-move/FocusOn/pull/523) 위젯 디자인 확인(2026-12-08). 서명된 통합 QA에서 App Group 읽기·발행, 자정, 파일 없음, 주간 목표 없음, 로그아웃·계정 전환을 확인한다. [절차](features/progress-surfaces-REPORT.md)

- [#531](https://github.com/What-a-move/FocusOn/issues/531) 패키지 앱에서 새 설정 화면과 기록 달력 팝업을 실계정으로 확인한다. 설정 새 행(이 Mac·메뉴 막대 남은 시간·자동 실행·언어)은 별도 기능 Issue로 진행한다.

- [#542](https://github.com/What-a-move/FocusOn/issues/542) D안 집중 화면의 실제 앱 확인 뒤 병합한다(#536 먼저). [결과](features/session-screen-d-REPORT.md)

- [#535](https://github.com/What-a-move/FocusOn/issues/535) 실제 앱에서 끝내기 실패(오프라인)·카메라 멈춤 안내를 확인한다. 다음은 회고·리포트 재배치(C)다.

- [#541](https://github.com/What-a-move/FocusOn/issues/541) D안 고르기·집중 준비의 실제 앱 확인 뒤 병합한다(#534 먼저). [결과](features/pick-setup-d-REPORT.md)

- [#533](https://github.com/What-a-move/FocusOn/issues/533) 실제 계정에서 끝낸 할 일 목록·다시 하기·지우기를 확인한다. 다음은 집중 준비·집중 중 상태와 문구(B), 회고·리포트 재배치(C)다.

- [#537](https://github.com/What-a-move/FocusOn/issues/537) 리포트·회고 D안 디자인은 확정했다. 집중 화면 D안과 합칠 때 `FocusSession.tsx`의 직접 리포트 진입에 `from=session`이 남는지 확인한다. [결과](features/report-layout-d-REPORT.md)

- [#538](https://github.com/What-a-move/FocusOn/issues/538) 학습 노트·패턴 D안을 실제 앱에서 확인하고 병합한다. 첫 이탈 전체 집계는 후속 계약으로 검토한다. [결과](features/notes-pattern-d-REPORT.md)

- [#520](https://github.com/What-a-move/FocusOn/issues/520) 일반 세션의 강도별 포키와 전체 화면 앱 위 표시, macOS 알림과 소리를 실제 Mac에서 확인한다.

- #503: 서명된 패키지 앱에서 목표 시간 도달·연장·알림 클릭과 실제 소리를 확인한다.

- #502: 패키지 앱과 Backend를 연결한 QA에서 Discord를 학습 메신저로 선택하거나 해제한 상태의 이탈 집계를 확인한다.

- #493: 새 Mac의 패키지 앱에서 화면 기록 설정 목록 등록과 권한 변경 후 재실행을 확인한다.

> Frontend(`apps`) 담당자는 Desktop 작업 시작 전에 이 문서를 확인하고, 작업 종료 후 다음 작업을 갱신한다.

## 가장 먼저 진행할 작업

- 배포 서버 QA 후속: 목표 `+` 연타·확장 연결 대기 중 요청 수(1분 60회 한도), 사이드바 이름, 4/4 메신저 영역 위치 고정, 파비콘·확장 아이콘을 실기기에서 확인한다. [오류](features/settings-target-stepper-rate-limit-ERROR.md) · [오류](features/onboarding-extension-poll-rate-limit-ERROR.md)

- 재동의 후 실제 계정에서 기존 제외 사이트·앱과 메신저 선택이 유지되는지 확인한다.

- 연장 대기 구간은 마감 전까지 흐름 막대 끝의 합계로 둔다(#467). 마감 후 서버 #480(`waitingIntervals`, 대기 구간)과 Desktop #482(일시정지처럼 빼고 시간순 표시)를 함께 검토해 반영한다.

- 할 일 종류별 집중률은 서버 분류 결과가 있을 때만 표시한다. 실제 분류 기준과 데이터가 준비되면 실계정으로 확인한다.

- [#461](https://github.com/What-a-move/FocusOn/issues/461) 실제 계정에서 화면 분석만 철회하고 재동의한다. 이용약관·개인정보 동의와 카메라 설정이 유지되는지 확인한다.

- [#391 QA 후속] 실제 계정의 분석 제외 사이트에서 파비콘과 아이콘 없는 사이트의 첫 글자 대체를 확인한다.
- [#395](https://github.com/What-a-move/FocusOn/issues/395) 미리 알림 실기기 QA. 유효한 첫 이탈 기록 3건 이상인 계정으로 예정 시각, 끄기, 일시정지·재개, 알림 클릭과 동일 회차 중복 방지를 확인한다. [결과](features/pre-distraction-reminder-REPORT.md)

- [#391](https://github.com/What-a-move/FocusOn/issues/391) 실기기 QA. 집중 중 교체, 목표 저장·달성·연속 기록 표시, 종료 회고, 달성 포키 표시, 온보딩과 설정의 메신저 선택을 실제 계정으로 확인한다. [결과](features/desktop-session-redesign-REPORT.md)

- [#391](https://github.com/What-a-move/FocusOn/issues/391) 실기기 QA. 집중 중 교체, 목표 저장·달성·연속 기록 표시, 종료 회고, 달성 포키 표시, 온보딩과 설정의 메신저 선택을 실제 계정으로 확인한다. [결과](features/desktop-session-redesign-REPORT.md)
- [#391 QA 후속] 같은 메신저를 학습용으로 선택한 회차와 해제한 회차에서 보호 표시, 카메라 중지, 이탈 시간 차이를 확인한다. Chrome 확장에서도 같은 흐름을 확인한다.

- [#398](https://github.com/What-a-move/FocusOn/issues/398) Chrome 제외·민감 상태 알림. BE #428 적용 환경에서 제외 사이트, 내부 페이지·권한 없음, 민감 화면, 정상 탭으로 복귀를 Chrome↔Desktop으로 확인한다.

- [#412](https://github.com/What-a-move/FocusOn/issues/412) 메뉴바와 위젯의 목표 진행률을 서명된 앱에서 QA했다. 디자인과 배포용 공증은 별도 작업이다. [결과](features/progress-surfaces-REPORT.md)

- [#410](https://github.com/What-a-move/FocusOn/issues/410) 일간 흐름·노트 목록/상세 흐름을 모의 응답으로 검증했다. 실제 계정 QA는 일간 집계와 노트 선택 필드 반영 뒤 진행한다. 다음 구현은 메뉴바·위젯의 목표 진행률이다. [결과](features/daily-flow-note-REPORT.md)
- [#408](https://github.com/What-a-move/FocusOn/issues/408) 누적 패턴 탭은 모의 응답으로 확인했다. 제안 집계 API 연동 후 실계정 QA를 진행한다. [결과](features/record-patterns-REPORT.md)
- [#406](https://github.com/What-a-move/FocusOn/issues/406) 지난 회차 비교 실계정 QA는 서버 활동 시간 집계가 반영된 뒤 모아서 진행한다. [결과](features/report-comparison-REPORT.md)
- [#404](https://github.com/What-a-move/FocusOn/issues/404) 포키 반응과 복귀 시간은 모의 응답으로 확인했다. 서버 종료 이력 반영 뒤 실계정 QA를 한다. [결과](features/report-poki-REPORT.md)

- [#402](https://github.com/What-a-move/FocusOn/issues/402) 집중 흐름 타임라인과 최장 집중은 모의 응답 검증을 마쳤다. 확정 구간이 제공되면 실기기에서 확인한다. [결과](features/report-timeline-REPORT.md)
- [#460](https://github.com/What-a-move/FocusOn/issues/460) 실제로 멈췄다가 재개하고, 목표 도달 뒤 잠시 기다려 연장한 회차에서 리포트의 활동 시간을 서버 요약과 대조한다.

- [#400](https://github.com/What-a-move/FocusOn/issues/400) 이탈 경로와 할 일별 시간 화면은 모의 응답으로 확인했다. 서버 필드 반영 후 실제 회차 QA를 한다. [결과](features/report-detail-REPORT.md)

- [#387](https://github.com/What-a-move/FocusOn/issues/387) 딴짓 종류 비율: 실제 집중 세션에서 두 종류의 딴짓과 연속 판정을 만든 뒤 종료 리포트의 비율과 첫 이탈을 확인한다. 이전 회차의 빈 상태와 설정 동의 상세도 확인한다. [결과](features/report-off-task-category-REPORT.md)

- [#370](https://github.com/What-a-move/FocusOn/issues/370) 집중 리포트 일시정지 표시: Desktop 조회·시간 축·실제 시각 목록을 구현했다. 서버 [#356](https://github.com/What-a-move/FocusOn/pull/356)를 반영한 테스트 환경에서 멈춤·재개·멈춘 채 종료·이전 회차·조회 재시도를 확인했다. [기획](features/report-pause-timeline-PLAN.md) · [결과](features/report-pause-timeline-REPORT.md)

- 작업명: 집중 중 안내 말풍선 — 오프라인·제외한 앱·민감한 화면·카메라 (PR #351)
- 상태: 자동 테스트와 모의 응답에서 안내 4종·해제를 확인했다. 실제 macOS 집중 세션에서 제외 앱과 민감 화면 안내를 확인했다(2026-11-26). [결과](features/session-notices-REPORT.md)
- 다음 검증: 실제 세션에서 연결 끊김·복구, 카메라 복구를 확인한다. Chrome 제외 사이트·민감 페이지와 세션 중 알림 권한 변경 표시에는 Desktop이 받을 상태 신호가 필요하다.

- 작업명: 목표 확인 범위 고치기 (PR #348)
- 상태: 서버 #336을 반영한 로컬 서버에서 실제 계정으로 범위 추가·삭제·다시 만들기와 재조회, 빈 할 일에서 작성 화면으로 이동을 확인했다(2026-11-26). dev에 머지했다.

- 작업명: 집중 화면 멈춘 상태 말풍선 (`feat/desktop-session-state-bubble`)
- 상태: 시안 `session-states.html`대로 직접 멈춤(`잠깐 쉬는 중이야`)·앱 재시작·Chrome 연결 끊김(`다시 연결` → 설정 #devices)·Chrome 사이트 접근 꺼짐·화면 기록 꺼짐(`설정 열기`→`다시 열기`)을 포키 옆 말풍선으로, 자동 멈춤 캡션은 `자동으로 멈춤 · 마지막 확정 시간`. 기존 halt-notice 대체. 브라우저 가짜 응답 확인(2026-11-25). 남은 일: 오프라인·제외 사이트·민감한 화면·카메라·알림 꺼짐 상태는 집중 화면이 신호를 받지 않아 연결 뒤에.
- 보류: 동의 상세 v1.1의 아직 반영하지 않은 문장(메신저 등)은 해당 기능이 생길 때 동의 버전과 함께 반영(2026-11-25 사용자 결정).

- 작업명: 학습 노트 모아 보기 (`feat/desktop-notes-list`)
- 상태: `/notes/`(회차 없이)를 준비 중 안내에서 노트 목록으로 바꿈 — 시안 `notes.html` 공책 카드(날짜·할 일·핵심 개념 3개·개념 수·분), 노트 더 보기, 빈 상태(졸린 포키 + `집중 시작하기`), 불러오기 실패. `report:learning-notes:list` → `GET /learning-summaries`. 브라우저 가짜 응답 확인(2026-11-25). 남은 일: 서버 목록 응답에 할 일이 하나(goalSnapshot)라 `외 n개`는 못 넣음, 실제 서버 확인.

- 작업명: 리포트 학습 정리 블록 새 디자인 (`feat/desktop-learning-summary-block`)
- 상태: 시안 `session-report.html` `.learn`대로 아이콘 원을 빼고 요약 본문(18px) + `다음 시작 지점 →` 줄 + `정리 보기`·`복사`, 다른 상태는 한 줄. AI 정리 실패는 결정 031대로 기본색(시안은 빨강). 브라우저 가짜 응답으로 5가지 상태 확인(2026-11-25). 남은 일: 정리 중 `업데이트 시각` 표시(시안)는 넣지 않음, 리포트 전체 재설계(session-report.html)는 별도.

- 작업명: 서버 #306·#307·#322 반영 (`fix/desktop-not-off-task`)
- 상태: 「이것도 공부야」를 오판 신고 `NOT_OFF_TASK`로 기록(전엔 DISMISSED), 안내 `공부로 표시했어요.`. 휴식 제안은 `breakEvidence`가 있으면 `최근 N분 동안 M번 흐트러졌어.`. 세션 끝 「다 했어요」(`/todo-done/`, `goal:complete` → PATCH DONE) 추가 — [기획](features/todo-done-PLAN.md). 테스트 207개 통과, 브라우저 가짜 응답 확인(2026-11-25). 남은 일: 실제 서버 확인, 완료한 할 일 보기(시안 없음).

- 작업명: 새 할 일 적기 흐름 시안 반영 (#329 위)
- 상태: `/goal/`을 시안 `todo-goals.html?view=add`대로 바꿈 — `어떤 할 일을 적을까요?`·`저장`, 할 일 하나는 바로 저장 후 /todo/에서 골라 둠 + 한 줄 안내, 같은 글은 재사용, 나눈 할 일만 확인 화면. 완료 화면·세부 항목 편집 삭제. 사용자 보고 "골라지지 않음·선택 안 됨"은 재현 불가(`todo-pick-picked-lost-ERROR.md`).

- 작업명: 집중 준비 시작 실패 안내 (`feat/desktop-setup-start-errors`, #329 위)
- 상태: 시안 START_ERRORS대로 진행 중 집중(→`진행 중인 집중 보기`), 끝난 할 일 `GOAL_NOT_FOUND`(→`할 일 다시 고르기`), 오프라인, 조건 빠짐 중 화면 기록 권한 꺼짐(→`시스템 설정 열기`→`앱 다시 열기`) 안내. 서버는 빠진 조건을 알려 주지 않아 화면 권한만 이 기기에서 확인, 나머지는 기존 묶음 안내. 브라우저 가짜 응답으로 5가지 확인(2026-11-24).

- 작업명: 집중 준비 미리보기 팻말 포키 (`feat/desktop-setup-sign-preview`, #329 위)
- 상태: 오른쪽 미리보기를 시안대로 `딴짓이 이어지면` + 강도별 팻말 포키(`poki-sign-gentle`·`poki-sign-normal`·`poki-active-sign-1`) + 장면 한 줄 + 기준으로 교체, 말풍선 제거. 보통에 `또 그러면 화면이 흐려져요`(보통 3번째는 적극 단계로 올라감). 브라우저에서 강도별 그림·문구 확인(2026-11-24). 남은 일: 화면 캡처로 디자인 확인 뒤 PR.

- 작업명: 집중 화면 할 일 1~3개 표시 (`feat/desktop-session-goals`, #329 위)
- 상태: 할 일 2~3개는 고른 순서대로 금색 번호(`--fo-todo-1..3`) 목록, 1개는 큰 글씨 그대로. 새로 추가된 할 일만 올라오는 효과. 브라우저 가짜 세션으로 1·2·3개·추가 확인(2026-11-24). #331 병합. 할 일 추가 창을 시안대로 교체(한 칸 입력·0/40·같은 글이면 적어 둔 할 일 재사용·이미 고른 할 일 막기·실패 2줄 안내·추가 알림). 3개일 때 할 일 교체는 #391에서 연결했다.

- 작업명: 할 일 고르기 · 목표 확인 (PR #329, `feat/desktop-todo-pick`)
- 상태: 할 일 고르기(최대 3개)·목표 확인(보기 전용)·집중 준비 요약 구현, 브라우저 가짜 응답으로 상태 확인(2026-11-24). 할 일 지우기(5초 되돌리기) 추가. 남은 일: 실제 서버 목록으로 앱 확인, 범위 편집·다시 만들기는 서버 API 이후. [기획](features/todo-pick-PLAN.md)

- DR-024·DR-030: 실제 로그인 환경에서 목표 프로필 저장, 최대 3개 시작, 추가 제안의 포키 및 macOS 알림 클릭, 오래된 버전 처리까지 한 세션으로 검증한다. [기획](features/session-goal-profile-PLAN.md) · [결과](features/session-goal-profile-REPORT.md)

- 작업명: 강도별 포키 딴짓 알림 ([#282](https://github.com/What-a-move/FocusOn/issues/282), `codex/282-desktop-poki-intensity`)
- 상태: 기능 구현, Desktop 테스트 192개, 10분 초기화·카메라 버튼 숨김 반영, Electron 상태별 캡처 9장 완료. 디자인 확인 뒤 캡처와 [결과 리포트](features/poki-intensity-REPORT.md)를 연결해 `dev` 대상 PR을 연다. 실제 서버의 개입 수신과 공부 표시 기록은 계정이 연결된 환경에서 확인한다.

- 작업명: 설정 연결 코드 카드·복사 (Issue #257, `fix/257-pairing-code-card`)
- 상태: 설정 > 기기 연결의 코드를 온보딩과 같은 글자 칸 + `복사`로 바꾸고 좁은 창(800px)에서는 안내를 아래 줄로 내림. 요청 제한 안내를 서버 제한(10분)에 맞춤. 실제 앱에서 복사(`XXX-XXX`) 확인(2026-11-13). 목표 시간 끝난 뒤 첫 끝내기·연장 버전 충돌(#256)도 해결(`focus-session-end-version-conflict-ERROR.md`). 남은 일 없음.

- 작업명: 포키 알림 팻말 + 누르면 쏙 (Issue #246, `feat/246-desktop-poki-sign`)
- 상태: 이탈 알림을 강도별 팻말(AI 글자)·누르면 쏙·나무색 안내/잠시 쉬기로 교체, 손가락 커서(백그라운드 커서 허용) 실제 앱 확인(2026-11-13, `poki-sign-PLAN.md`, 결정 042). 휴식 제안도 팻말(`잠깐 쉬어가자`, 누르면 잠시 쉬기)로 교체(#253). 남은 일: 확장 시간 0~10초 차이(서버 `accumulatedAt`·`serverNow` 필요).

- 작업명: 설정 카메라 분석 스위치·오류 사유 (Issue #228, `feat/228-desktop-camera-settings`)
- 상태: 스위치(권한·동의·focus-settings), 권한 꺼짐·카메라 없음 한 줄 표시, 실제 앱 켜기·끄기 저장 확인(2026-11-13, `camera-settings-PLAN.md`, 결정 041). 실제 서버로 켜기(동의 저장)·끄기(동의 철회) 확인. 남은 일 없음.

- 작업명: 포키 알림 창 클릭 통과·Dock 대응 (Issue #225, `fix/225-desktop-floating-click-through`)
- 상태: 빈 곳 클릭 통과, 화면 맨 아래 고정·Dock 높이만큼 스프링 올림, 전체 화면 감지, 오른쪽 붙임·바닥 그림자(2026-11-13, 결정 040). 사용자 화면 확인 완료. 남은 일: 흙더미 바닥 에셋이 생기면 그림자 대신 적용 검토, 보조 모니터(주 화면 외)는 확인 안 함.

- 작업명: 포키 알림 새 방식 연결 (Issue #218, `feat/218-intervention-context`)
- 상태: 전경 context·receipt 구현, 실제 서버로 Desktop·Extension 분석 모두 context 부착 확인(2026-11-13, `intervention-context-REPORT.md`). 남은 일: AI 분석 연결 뒤 실제 서버 알림 포키 표시·deliveries·cooldown QA.

- 작업명: 카메라 분석 (Issue #222, `feat/222-desktop-camera-analysis`)
- 상태: Swift 도우미 Apple Vision 로컬 분석·60/90초 상태 기계·포키 알림 구현, 실제 앱에서 자리 비움 90초 알림·일시정지 해제 확인(2026-11-12, `camera-analysis-PLAN.md`, 결정 039). 남은 일: 고개 숙임 오탐 각도 조정(사용자 테스트), 카메라 오류 사유 설정 화면 표시, 서버 카메라 이벤트 API 제안.

- 작업명: 시연 모드 삭제 (Issue #280, `chore/280-desktop-remove-demo-mode`)
- 상태: `demo-mode.cts`·테스트·`dev:demo`·⌘⇧D 삭제, 결정 038 폐기(2026-11-18). 시연은 실제 서버로 한다. 남은 일 없음.

- 작업명: 화면 위 포키 알림 디자인 개편 (Issue #173, `feat/173-desktop-poki-alert`)
- 상태: 고개 내민 포키 6장 + 흰 카드 배치, 포키 반말 대사, 창 720×300으로 변경(2026-11-08). 가짜 데이터로 6가지 상태 캡처 확인. 남은 일: 서버 `interventions` API가 생기면 실제 앱 창에서 강도 전환·클릭 확인. 창의 투명한 빈 영역이 아래 클릭을 막는 문제는 후속 Issue 후보. 제목·포키 말에 페이퍼로지 섞어 쓰기는 라이선스 확인 뒤 별도 Issue.

- 작업명: 큰 글자 페이퍼로지 적용 (Issue #175, `feat/175-desktop-display-font`)
- 상태: 페이퍼로지 Bold·ExtraBold를 앱에 넣고 h1·h2·타이머·큰 숫자·목표 문구에만 적용(2026-11-08). 로그인·집중 준비 화면 확인, 빌드 결과에 글꼴 포함 확인. 포키 알림 카드 말에도 적용(#174 병합 뒤). woff2 변환 완료(#238, 2026-11-13, 2.6MB → 0.87MB, 글자 범위 그대로). 남은 일 없음.

- 작업명: 상황별 새 포키 이미지 교체 (Issue #179, `feat/179-desktop-poki-swap`)
- 상태: 오류·빈 화면·노트·리포트·집중·온보딩·설정의 포키를 걱정·두리번·쓰는 중·빈 공책·알람·생각·축하·플러그·동의·열쇠로 교체(2026-11-08, `poki-swap-PLAN.md`). 안 쓰게 된 `cheer-v7`·`records-journal` 삭제. Chrome 확장 팝업 포키도 같은 기준으로 교체(#236, 2026-11-13). 남은 일 없음.

- 작업명: 화면 분석·세션 설정 실제 앱 QA 정리 (2026-11-03)
- 상태: 화면 분석 1·2·4·5단계(#54·#56·#63·#71)와 세션 설정(#46) QA·REPORT 완료. 남은 일: 서버 베타 Issue(집중 진행·화면 분석→알림·리포트)가 병합되면 중계 서버 없이 연동 QA. 목표 AI 확인(#44)은 서버 #99, 집중 화면 종료·heartbeat(#48)는 서버 `end`·`heartbeats` 이후.

- 작업명: 학습 노트 — 회차 노트 화면 (Issue #129, `feat/129-desktop-study-note`)
- 상태: `/notes/?session=ID` 노트(한눈에 보기·핵심 개념·다음 시작 지점·복사)와 정리 상태별 화면, 집중 리포트 `정리 보기` 연결, 학습 정리 계약에 `keyConcepts`·`nextStartPrompt` 추가(2026-11-02). 남은 일: 학습 정리 API 병합 뒤 실제 QA. 노트 목록은 서버 `GET /learning-summaries`(Notion 리포트 설계서 2.4·8.1에 추가) 이후 별도 작업.

- 작업명: 설정 계정·기기 연결 탭 (Issue #127, `feat/127-desktop-settings-account`)
- 상태: 계정(닉네임·동의 내역·화면 분석 동의 철회/다시 동의·로그아웃·계정 삭제 비활성)·기기 연결(상태·연결 코드·해제) 구현, 실제 계정 QA 완료(2026-11-02). 남은 일: 계정 삭제 API가 생기면 연결. (동의 문서 `v1.0` 표기는 #145에서 지워져 버전 불일치는 없음, 2026-11-13 확인)
- 다음 Issue 후보: 학습 노트(`notes.html`·`study-review.html`).

- 작업명: 목표 → 집중 시작 실제 연동 QA 후속 (Issue #125, `fix/125-desktop-session-qa`)
- 상태: 백엔드 #124(세션 시작·활성 조회)로 실제 QA(2026-11-01). 목표 저장·세션 시작·재실행 복구 확인, 목표 확인 실패 중복 안내·진행 중 집중 복귀 길·복구 실패 문구 수정. 남은 일: 서버 `heartbeats`·`pause`·`resume`·`end`·`interventions`·`goals/clarify` 병합 뒤 집중 화면 전체 QA와 목표·세션 설정 REPORT.

- 작업명: 집중 기록 화면 (Issue #121, `feat/121-desktop-records`)
- 상태: 주간 막대·하루 기록·빈 날·오류 상태, 홈 달력 날짜·지난 목표·사이드바 연결 구현(2026-11-01). 남은 일: 리포트 API(`reports/calendar`·`reports/daily`) 병합 뒤 실제 계정 QA와 REPORT.
- 다음 Issue 후보: 학습 노트(`notes.html`·`study-review.html`), 설정 계정·기기 연결 탭(D24·D25).

- 작업명: 모듈 연동 로거 (Issue #101, `feat/101-desktop-logger`)
- 상태: Main 로거·요청 traceId·상태 전이·알림·절전 기록 구현(2026-10-29). 남은 일: 서버가 `X-Trace-Id`를 로그에 찍으면 같은 traceId로 추적표 1·7·8번 확인, 그 뒤 REPORT.
- 다음 Issue 후보: Extension 로거·로그 복사 버튼, 세션 상태 전이표를 shared-types로 모으는 리팩토링.

- 작업명: 설정 화면 집중·분석·권한·화면 (Issue #80, `feat/80-desktop-settings`)
- 상태: 실제 계정·로컬 서버 QA와 REPORT 완료(2026-10-31, `settings-REPORT.md`). 저장 실패 시 이전 값 되돌림까지 확인. 남은 일 없음.
- 후속 완료(2026-11-01): 오류 색 정리 #111, 오류 문구 #115, 시험 알림 실패·개발 실행 안내 #118, NOT_FOUND 문구·사이드바 `집중 시작` 연결 #119.
- 다음 Issue 후보: 설정 계정·기기 연결 탭(D24·D25, 계정 삭제 API는 아직 없음), 집중 기록 화면.

- 작업명: 로그인·인증 경계 5건 수정 (Issue #77, `fix/77-desktop-auth-races`)
- 상태: 수정·회귀 테스트 완료(2026-10-27). 남은 일: 실제 Google 계정으로 로그인·계정 전환·로그아웃·집중 중 갱신을 팀원과 함께 확인.


- 작업명: 세션 결과 화면 (Issue #73, `feat/73-desktop-session-result`)
- 상태: 결과 화면·summary/learning-summary IPC·세션 종료 후 이동 구현(2026-10-27). 남은 일: 백엔드에 summary 응답 필드 확인(결정 027 제안), API 병합 뒤 실제 세션 QA와 REPORT.
- 다음 Issue 후보: 학습 정리 상세(`정리 보기`), 집중 기록(달력·일간) 화면, 설정 화면(제외 앱·사이트·알림 방식).


- 작업명: Desktop 화면 OCR (Issue #71, `feat/71-desktop-ocr`)
- 상태: 도우미 창 캡처·Vision OCR, 다시 보내기·글자 정리·contentSource별 순서 번호 구현(2026-10-26). 실제 Electron 창 캡처·OCR 확인과 REPORT 완료(2026-11-03, `screen-analysis-REPORT.md`). 남은 일: 백엔드 `analysis-runs` 병합 뒤 연동 QA.
- 다음 Issue 후보: 화면 위 포키 F06·F07, 세션 결과 화면, 설정 화면(제외 앱·사이트·알림 방식).


- 작업명: 화면 위 포키 이탈 알림 (Issue #63, `feat/63-desktop-floating-poki`)
- 상태: 알림 조회·포키 창·acknowledgements 구현(2026-10-26). 남은 일: 실제 Electron에서 전체화면 앱 위 표시·포커스 QA, 백엔드 interventions 병합 뒤 실제 QA와 REPORT, 알림 목록 응답 형식 백엔드 확인. F06(분석 제외·민감)·F07(연결 끊김) 말풍선, 휴식 포키(sleepy) 에셋, 위치 옮기기는 다음 작업.
- 다음 Issue 후보: 화면 분석 5단계 Desktop OCR(메타 근거 UNRELATED는 이탈로 세지 않으므로 Desktop 앱 이탈 감지에 필요), 세션 결과 화면.


- 작업명: 화면 관측 결과 서버 전송 (Issue #56, `feat/56-desktop-analysis-sending`)
- 상태: `AnalysisSender` 구현(2026-10-25). 남은 일: `analysis-runs` API 병합 뒤 실제 QA와 REPORT.
- 다음 Issue 후보: 화면 분석 3단계 — Extension 탭·DOM 분석(결정 013: `optional_host_permissions` 전환, `TAB_META` → 관련 없음·판단 보류면 `CHROME_DOM`(2026-10-26 기준), 민감·제외 판정, `local-events`). 그다음 4단계 개입 표시(Floating Poki), 5단계 Desktop OCR.


- 작업명: 화면 관측 기반과 분석 제외 앱 (Issue #54, `feat/54-desktop-screen-observation`)
- 상태: Swift 도우미·관측 상태 기계·제외 앱(로컬)·화면 권한 철회 처리 구현(2026-10-25). 남은 일: `local-events` API 병합 뒤 실제 QA와 REPORT, 실제 Electron 세션에서 관측 확인.
- 다음 Issue: 화면 분석 2단계 `analysis-runs` 전송은 Issue #56에서 진행했다(위 항목). OCR(대상 창 캡처·Vision OCR, 텍스트 2,000자·이메일/전화/토큰 제거·민감 패턴 차단, `APP_META` 결과가 관련 없음·판단 보류면 항상(2026-10-26 변경), 같은 창 내용 변경 30초)은 순서를 바꿔 5단계로 미뤘다(결정 024). 다른 브라우저는 `EXCLUDED`로 처리하기로 확정했다.


- 작업명: 집중 화면 (Issue #48, `feat/48-desktop-focus-session`)
- 상태: 화면·SessionRuntime·세션 명령 IPC 구현 완료(2026-10-25). 남은 일: 세션 API 병합 뒤 실제 계정 QA와 REPORT.
- 다음 Issue 후보: Extension 팝업 세션 화면(E02·E03·E06)과 Extension Access Token 갱신. 홈에서 진행 중 세션으로 돌아가는 진입점도 함께 검토.


- 작업명: 세션 설정 (Issue #46, `feat/46-desktop-session-setup`)
- 상태: 화면·세션 IPC 구현 완료(2026-10-24). 남은 일: 세션 API 병합 뒤 실제 계정 QA와 REPORT.
- 다음 Issue 후보: 집중 화면(`session.html`, D10) — 시작한 세션은 `sessionStorage['focuson.activeSession']`에 있다. 그 전까지는 시작 성공 뒤 `집중 화면은 준비 중이에요` 안내만 있다.


- 작업명: 목표 설정 (Issue #44, `feat/44-desktop-goal-setting`)
- 상태: 화면·목표 IPC·수동 확정 구현 완료(2026-10-24). 남은 일: 목표 API 병합 뒤 실제 계정 QA와 REPORT.
- 다음 Issue 후보: 세션 설정(`session-setup.html`, D09) — 완료 화면 `집중 시간 정하기`와 연결. 저장한 목표는 `sessionStorage['focuson.confirmedGoal']`에 있다.


- 작업명: 홈 대시보드 화면 구조 (Issue #41, `feat/41-desktop-dashboard`)
- 상태: 화면·리포트 IPC·상태 UI 구현 완료(2026-10-24). 남은 일: 리포트 API 병합 뒤 실제 계정 QA와 REPORT. 날짜·지난 목표 클릭 이동은 집중 기록 화면 Issue에서 연결한다.
- 다음 Issue 후보: 목표 설정(`goal-setting.html`, D06·D07).

## 이전 작업

- 작업명: Desktop 온보딩 단계 구현과 대시보드 진입
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop (Extension pairing UI 연동 포함)
- 우선순위: 높음
- 상태: 온보딩 4단계 UI(닉네임 → Extension 연결 → 권한·동의(동의 → 권한 확인) → 제외 사이트 `/onboarding/sites` → 완료 `/onboarding/done`)와 다크 모드를 `FocusOn-design/onboarding.html` 시안대로 구현했다. macOS 권한(2026-10-22)과 온보딩 Backend 연결 구조(Main `OnboardingService`·온보딩 IPC·토큰 만료 재시도, 2026-10-22)를 구현했다. 남은 일은 Backend 온보딩 API가 완성된 뒤 실제 계정 QA, 결과 REPORT, #36 PR이다. Backend 합의안은 2026-10-24 확정했다(결정 019).

## 작업 목적

로그인 뒤 닉네임, Extension 연결, 필수 권한·동의, 분석 제외 사이트 설정을 구현하고 모든 필수 단계를 완료하면 대시보드로 이동한다. 목표·시간·개입은 온보딩에서 설정하지 않고 대시보드의 `오늘 학습` 흐름으로 분리한다.

## 선행 조건

- 인증 기반과 로그인 화면이 `dev`에 반영되어 있어야 한다 (Issue #22).
- `ELECTRON_ARCHITECTURE.md`, `IPC_CONTRACT.md`, `WINDOW_LIFECYCLE.md`의 확정 기준을 따라야 한다.
- 기획서 [`onboarding-flow-PLAN.md`](./features/onboarding-flow-PLAN.md)와 Frontend [Issue #36](https://github.com/What-a-move/FocusOn/issues/36)를 확인한다. Backend API 구현은 담당 Backend 작업에서 진행한다.
- 닉네임·pairing·consent·analysis-excluded-domains API 정본을 따른다.
- 앱 시작·복귀 때 Desktop Main이 로컬 필수 권한을 다시 확인한다. 서버 응답만으로 OS 권한 허용을 가정하지 않는다.
- 사용자가 제외 도메인을 저장하거나 빈 목록 건너뛰기를 명시적으로 선택한 뒤에만 완료 marker를 기록한다.
- 서버 API 구현 전에는 저장·온보딩 완료 성공을 임의로 처리하지 않는다.

## 예상 작업 순서

1. 부분 완료: 로그인 뒤 서버 `onboardingStatus`가 `INCOMPLETE`면 `/onboarding/`(재연결 필요면 `/onboarding/extension/`)으로 보낸다(2026-10-22). 남은 일은 `GET /api/v1/users/me/onboarding-readiness`의 `currentStep`으로 이어갈 단계를 정하는 것이다.
2. 완료: 공통 온보딩 틀과 닉네임 입력 UI, 클라이언트 형식 검증을 구현했다. 닉네임 저장·중복 확인은 `OnboardingService.saveProfile`(`PUT /users/me/profile`, 409 중복)로 연결했다(2026-10-22).
3. 완료: Desktop 연결 안내·코드 발급(`POST /pairing-codes`)·3초 간격 readiness 확인(`extensionLinked`)·완료·오류 표시를 연결했다.
4. 완료: 권한·동의 UI(동의 → 권한 확인)와 Main/Preload의 macOS 화면 기록 확인·시스템 설정 열기·카메라 요청·시험 알림 연결(2026-10-22). 시스템 설정에서 돌아오면(창 포커스) 화면 기록을 자동으로 다시 확인한다. 동의 저장은 `savePermissionsStep`으로 연결했다. 알림은 필수이며(결정 018) `PermissionsStep`은 화면 기록과 알림이 모두 준비되어야(`screenReady && notifyReady`) 다음으로 넘어간다. 카메라 동의만 선택이다.
5. 완료: 제외 사이트 등록·빈 목록 건너뛰기(`/onboarding/sites`)와 저장 API·완료 marker(`analysisExcludedDomainsStepCompleted`) 기록을 연결했다.
6. 서버가 `COMPLETED`를 반환하면 대시보드로 이동한다. 목표·시간·개입은 후속 대시보드 Issue에 남긴다.
7. 백엔드 API 병합 뒤 신규 계정, 앱 재실행, 권한 변경, 네트워크 오류, Extension 연결을 실제 계정으로 검증한다.

## Issue #22 로그인: Backend 병합 뒤 실제 계정 QA 순서 (PR #39 병합 완료)

1. 최신 `dev`에서 exchange·refresh·auth/me·logout 네 API와 Google code + PKCE + `redirectUri` 계약이 구현됐는지 확인한다. 요청·응답 필드가 다르면 Notion 정본과 대조해 Backend 담당자와 맞춘다.
2. Google Cloud의 **데스크톱 앱** Client ID와 실행할 Backend origin을 준비하고, Electron 실행 셸에 `FOCUSON_GOOGLE_CLIENT_ID`, `FOCUSON_API_BASE_URL`을 설정한다. 예시는 `apps/desktop/.env.example`을 따른다.
3. 신규 계정으로 `Google로 계속하기`를 누른다. 기본 브라우저 인증 뒤 앱으로 돌아왔을 때 exchange 요청이 성공하고 Refresh Token이 Keychain에 저장되며 온보딩 시작 화면에 진입하는지 확인한다.
4. `onboardingStatus: COMPLETED`인 기존 계정은 홈으로, `INCOMPLETE`인 계정은 온보딩 시작 화면으로 가는지 확인한다. `LINK_REQUIRED` 응답이면 재연결 안내를 확인한다.
5. 앱을 종료·재실행해 Keychain의 Refresh Token으로 refresh rotation과 auth/me 조회가 이루어지는지 확인한다. 네트워크가 끊기면 오프라인 안내와 재시도가 동작하는지 확인한다.
6. 취소·잘못된 callback·만료된 토큰·기기 한도·서버 오류를 재현해 인증 상태와 사용자 안내를 확인한다. 로그아웃 뒤 서버 토큰 폐기와 Keychain 삭제를 확인하고, Token·code·PKCE verifier가 Renderer나 로그에 노출되지 않았는지 점검한다.
7. 결과와 남은 제한을 기능 REPORT에 기록하고 Issue #22 완료 조건을 확인한 뒤 `dev` 대상 PR을 만든다. 온보딩 단계 진행·완료와 홈의 목표·기록 연결은 별도 Issue로 진행한다.

## Issue #29 학습 정리 동의와 실제 연동 QA

- 집중 리포트는 정리 준비·생성 중에 노트 줄 모양을 표시한다. 처음에 짧게 움직이고 상태 문구와 아이콘은 기다리는 동안 유지한다. 동작 줄이기 설정에서는 정지 아이콘을 표시한다.
- 화면 분석 동의 고지: 온보딩과 설정에서 정제한 학습 개념과 근거 유형을 복습 노트 생성에 쓰며, 근거는 세션 종료 후 90일, 노트는 1년 보관한다고 안내한다. [개인정보 정책](https://app.notion.com/p/3de0b6e5e64c80c0b63cf0514a06f36a) · [리포트 설계서](https://app.notion.com/p/3de0b6e5e64c808683b0e9a4a79fccca) · [#29](https://github.com/What-a-move/FocusOn/issues/29)
- Desktop 준비: 앱에 포함된 문구 버전과 서버 버전이 다르면 온보딩 동의·설정의 화면 분석 재동의를 저장하지 않는다. 철회는 서버의 현재 버전으로 처리한다. 온보딩 임시 체크도 같은 문구 버전에서만 복구한다.
- 2026-11-26 기획 결정: 현재 사용자가 없으므로 문구를 교체한다. 개발 서버의 기존 동의 버전으로 동작한다.
- 동의 QA: 신규 동의와 철회를 검증한다. 동의하기 전과 철회 후에는 근거가 저장되지 않아야 한다. 카메라 미동의 계정도 같은 학습 정리 흐름을 검증한다.
- 30초 QA: 서버가 종료 전에 접수한 요청을 대상으로 종료 후 29초·30초·31초에 최종 `RELATED` 근거가 저장되는 경우를 확인한다. 30초까지 저장된 유효 근거만 포함하고, 종료 뒤 처음 접수한 요청과 제외·민감·동의 철회 결과는 근거에서 빠지는지 확인한다. 서버 입력 마감 기준으로 검증한다.
- 실제 앱 QA: 세션 종료·시간 기록이 정리를 기다리지 않는지, 서로 다른 유효 근거 0~1건이면 `INSUFFICIENT_DATA`, 2건 이상이고 생성에 성공하면 `READY`와 `정리 보기`·복사가 동작하는지 확인한다. 원문·제목·전체 URL·캡처·개인정보가 근거에 없어야 한다.

## 이후 작업 후보

- 학습 세션 타이머
- 화면 부유형 두더지 마스코트 피드백 및 표시 모드 설정
- 일회용 연결 코드 기반 Chrome Extension pairing
- Desktop·Extension 학습 세션 상태 동기화
- macOS 활성 앱과 Bundle Identifier 확인
- 분석 제외 앱 설정
- 화면 캡처 권한과 캡처 중지
- 카메라 권한 및 로컬 카메라 분석(AVFoundation + Apple Vision) 상태 연결

## 완료 조건

- [ ] 기능 기획서를 먼저 작성했다.
- [ ] Electron 영역별 책임을 문서화했다.
- [x] 현재 범위의 정상 실행, 숨김·재표시를 확인했다.
- [ ] 로그인 권한 거부 상황을 확인했다.
- [ ] 새 기능을 완료했다면 결과 리포트를 작성했다.

## 작업 시작 전 확인

- [ ] `ELECTRON_ARCHITECTURE.md`를 확인했다.
- [ ] `IPC_CONTRACT.md`에서 이번 기능에 필요한 Channel과 Payload를 확인했다.
- [ ] `MACOS_PERMISSION_FLOW.md`와 `WINDOW_LIFECYCLE.md`의 확정 기준을 확인했다.
- [ ] `CONTEXT.md`를 읽었다.
- [ ] `DECISION_RECORD.md`를 읽었다.
- [ ] 관련 기능의 `*-PLAN.md`를 확인했다.
- [ ] 관련 Issue와 Branch가 있다.

## 로그인 최종 QA 후속 (2026-10-26)

- PR #60에서 logout 만료 401을 구분하고 refresh 뒤 한 번 재요청하도록 수정했다. 이 Desktop 재시도 수정 자체는 endpoint를 추가하지 않는다. PR #60의 Server 작업은 POST /api/v1/auth/refresh와 POST /api/v1/auth/logout을 추가한다.
- Mac 잠금 해제 후 실제 Google 테스트 계정으로 시스템 브라우저 인증→callback→교환→온보딩/홈→재실행→logout을 확인한다.
- SwiftBridging의 오래된 중복 modulemap 때문에 일반 빌드가 실패한다. 임시 VFS 환경에서는 전체 build 성공을 확인했지만 정식 Command Line Tools 설치 복구는 관리자 인증 후 별도 진행한다. 배포 앱 사용자에게 이 임시 환경을 요구하지 않는다.

## 최소 앱 버전 검사 후속 (2026-12-18, #653)

- Backend: `docs/APP_VERSION_CHECK.md`의 필터·설정을 구현한다. 설정값은 빈 값으로 배포하고, 헤더를 보내는 앱이 릴리스된 뒤에만 올린다.
- 사용자: Notion 정본 `API 명세`에 `X-FocusOn-App-Version`과 `APP_UPDATE_REQUIRED`를 반영할지 확인한다(저장소 문서는 제안 상태).
- 실제 패키지 앱에서 426 응답을 받아 모달·업데이트 확인·재시작까지 이어지는지 QA로 확인한다(단위 테스트·모의 캡처만 했다).
