# Desktop 집중 재설계 API 연결 결과

- [기획](desktop-session-redesign-PLAN.md) · [Desktop #391](https://github.com/What-a-move/FocusOn/issues/391)
- 브랜치 `codex/391-desktop-session-redesign`

## 적용한 흐름

1. 진행 중 집중에서 할 일 3개가 찼으면 위치를 고르고 교체한다. 기존 할 일 재사용·생성 재시도와 목록 버전 충돌 처리를 유지한다.
2. 설정의 목표·기록에서 하루·주간 목표를 저장한다. 홈은 진행 요약에 연속 달성 일수를 표시하고 달력은 서버가 확정한 달성일에 체크를 붙인다.
3. 회고를 사용하면 종료 직후 평가·선택 사유·메모를 저장하거나 건너뛸 수 있다. 민감정보 거절 사유는 메모 원문 없이 표시한다. 동의 상세에 회고 사용 목적을 추가했다.
4. 설정의 분석·권한과 온보딩 마지막 단계에서 학습용 메신저를 선택한다. 온보딩은 설정 저장을 확인한 뒤 제외 사이트 단계 완료를 기록하고 완료 요약에 메신저 수를 표시한다. 공용 화면 분석 동의 상세에 보호 규칙을 안내한다.

- 실기기 QA 피드백을 반영해 회고의 사유와 메모를 넓은 창에서 나란히 배치했다. 좁은 창에서는 세로로 읽으며 이동 버튼을 하단에 유지한다.
- 설정의 지원 메신저와 Desktop 관측은 같은 번들 ID 목록을 쓴다. Desktop은 알려진 메신저에서 캡처·OCR을 건너뛰고 Extension은 알려진 메신저 탭에서 DOM을 열지 않는다. 둘 다 `MESSENGER`와 고정 `messengerId`만 보내며, 사용자가 등록한 분석 제외 항목을 먼저 적용한다.
- [공부 범위 생성 장애](desktop-session-redesign-goal-profile-ERROR.md)를 기록했다.

## 검증

- 제외 사이트 목록은 사이트의 표준 파비콘을 표시한다. Electron에서 YouTube·X·Netflix 실응답, 연결 실패·잘못된 주소의 첫 글자 대체, Referer 미전송과 기존 앱 아이콘을 확인했다. Instagram은 이 환경에서 이미지 로딩이 차단돼 첫 글자로 표시됐다.

- Electron 테스트 218개 통과. TypeScript Renderer·Main, Preload 및 Swift 빌드, Next.js 정적 내보내기 통과. 린트 오류 0개, 기존 경고 2개.
- 합성 IPC로 3개에서 교체, 하루 목표 변경, 주간 목표 설정·해제, 홈 진행·달력 표시, 메신저 저장·다시 열기, 실제 종료 화면에서 회고 이동, 민감 메모 거절 후 재저장, 건너뛰기와 회고 끄기를 확인했다.
- 모의 화면에서 온보딩 기존 선택 복원, 선택 유지와 저장 재시도, 전부 해제하고 건너뛰기, 완료 요약을 확인했다. [달성일 이미지 잘림](desktop-session-redesign-calendar-image-ERROR.md)을 고치고 원형과 배지를 확인했다.
- 홈 연속 달성 기록의 정상·0일·필드 누락과 800px 폭에서 가로 넘침이 없는 것을 확인했다.
- 실계정과 실제 서버로 교체·각 설정 재조회·회고 저장까지 이어지는 확인은 남아 있다.
- 메신저 관측 테스트는 앱과 브라우저에서 개인 대화 제목·본문이 요청에 없고, 메신저로 이동한 새 탭을 스크립트가 읽지 않는지 확인했다. 실제 브라우저·앱·계정으로 등록 전후 이탈 시간과 카메라 중지를 대조하는 QA가 남아 있다.

![목표·기록 설정](screenshots/desktop-focus-targets.png)
![집중 회고](screenshots/desktop-session-retrospective.png)

![온보딩 학습용 메신저](screenshots/desktop-onboarding-messengers.png)
![하루 목표 달성일](screenshots/desktop-calendar-achieved.png)

![홈 집중 연속 기록](screenshots/desktop-home-streak.png)
