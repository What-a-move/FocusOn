# Desktop 메뉴바·위젯 목표 진행률

- [기획](progress-surfaces-PLAN.md) · [이슈 #412](https://github.com/What-a-move/FocusOn/issues/412) · [선행 #411](https://github.com/What-a-move/FocusOn/pull/411)

## 구현

- 하나의 인증된 `GET /api/v1/reports/progress` 응답으로 메뉴바와 macOS WidgetKit의 오늘/이번 주 진행률을 표시한다. WidgetKit 소형은 오늘·연속 기록, 중형은 주간 진행률도 표시한다.
- 로그인, 회차 종료 확정, 목표 설정 저장, 앱 복귀, 날짜 변경에 맞춰 갱신한다. 로그아웃과 계정 변경은 공유 데이터를 지우며 이전 요청 완료를 무시한다.
- 위젯에는 날짜와 집계 수치만 전달한다. 토큰, 개별 목표, 세션 ID는 포함하지 않는다.
- 저장된 날짜가 오늘이면 기존 진행률을 표시한다. 날짜가 지나면 소형·중형 모두 마지막 기록 날짜와 앱 열기 안내만 표시한다. 집중 시간·목표·연속 기록은 숨긴다. 파일이 없으면 `FocusOn`과 앱 열기 안내를 표시한다.
- 주간 목표가 없으면 중형 위젯의 주간 칸에는 `이번 주 N시간 N분`(1시간 미만은 `N분`)만 표시한다.
- 자정에 새 기록이 도착하기 전과 조회 실패 시에도 같은 계정의 마지막 기록 날짜를 표시한다. 로그아웃·계정 변경 때는 비운다. 위젯의 개인정보 보호 표시와 `focuson://progress` 이동을 유지한다.

## 검증

- 최신 dev 통합 후 타입·린트·빌드, Electron 265개 통과. Swift 모의 데이터로 자정, 빈 파일 상태, 기록 0분, 주간 목표 없음 및 라이트·다크 소형·중형을 확인했다. [자정 오류](progress-surfaces-midnight-clear-ERROR.md)

- 이번 수정에서 Desktop Electron·Swift 빌드, Electron 테스트 260개, TypeScript 검사, 린트를 통과했다. 기존 온보딩 이미지 린트 경고 2개가 남아 있다.
- Swift에서 오늘 날짜 판정, 자정 이후 날짜 판정, 한국어 날짜 표기, 주간 목표가 빠진 JSON의 읽기를 확인했다. 모의 데이터로 오늘·지난날·파일 없음·주간 목표 없음 화면을 렌더링했다.
- Electron 테스트 234개, Next 프로덕션 빌드, 변경 파일 린트와 Swift WidgetKit 빌드 통과.
- 서명은 본 앱·위젯·발행기에 같은 Developer ID 팀을 쓰고 Hardened Runtime으로 구성한다. 실계정·위젯 갤러리 등록과 Apple 공증은 별도 검증이다.
- 아래는 오늘 기록과 주간 목표가 있는 중형 위젯의 미리보기다.

![중형 집중 목표 위젯 미리보기](screenshots/progress-widget.png)

## 서명된 배포 앱 실기 QA (미완료)

1. App Group 권한이 있는 서명된 배포 앱을 실행해 소형·중형 위젯에 오늘 기록을 띄운다. 앱을 완전히 종료하고 `/Applications/FocusOn.app/Contents/Resources/focuson-widget-group.txt`에서 그룹 ID를 확인한다. 앱을 다른 위치에 설치했다면 해당 경로를 사용한다.
2. `~/Library/Group Containers/<그룹 ID>/focus-progress.json`을 백업한다. 편집용 복사본을 만들어 `date`만 과거 날짜(예: `2026-12-01`)로 바꾼 뒤, 같은 배포 앱의 `Contents/Resources/focuson-widget-publisher`를 `"<그룹 ID>" < "<편집한 JSON 경로>"` 인수와 함께 실행한다. 발행기가 App Group 파일을 교체하고 위젯 새로고침을 요청한다.
3. 두 크기 모두 `마지막 기록 12월 1일`과 앱 열기 안내가 각각 한 줄인지 확인한다. 집중 시간·목표·연속 기록은 숨겨져야 한다. 위젯을 누르면 Desktop 진행 화면이 열리고 오늘 기록이 다시 표시되는지 확인한다.
4. 오늘 날짜인 복사본에서 `week.weeklyTargetMs`만 빼고 같은 방법으로 발행한다. 중형 오른쪽에 `이번 주 N시간 N분`(1시간 미만은 `N분`)만 표시되는지 확인한다. 발행기에 빈 입력(`< /dev/null`)을 주면 파일이 삭제된다. 두 크기 모두 `FocusOn`과 앱 열기 안내가 표시되는지 확인한 뒤 백업본을 발행하거나 앱을 다시 열어 오늘 기록을 복구한다.
5. 오늘 기록을 발행한 뒤 앱을 종료하고 자정을 넘긴다. 위젯을 다시 추가하지 않아도 마지막 기록 날짜로 바뀌는지 확인한다.
