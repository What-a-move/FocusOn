# Desktop 메뉴바·위젯 목표 진행률

- [기획](progress-surfaces-PLAN.md) · [이슈 #412](https://github.com/What-a-move/FocusOn/issues/412) · [선행 #411](https://github.com/What-a-move/FocusOn/pull/411)

## 구현

- 하나의 인증된 `GET /api/v1/reports/progress` 응답으로 메뉴바와 macOS WidgetKit의 오늘/이번 주 진행률을 표시한다. WidgetKit 소형은 오늘·연속 기록, 중형은 주간 진행률도 표시한다.
- 로그인, 회차 종료 확정, 목표 설정 저장, 앱 복귀, 날짜 변경에 맞춰 갱신한다. 로그아웃과 계정 변경은 공유 데이터를 지우며 이전 요청 완료를 무시한다.
- 위젯에는 날짜와 집계 수치만 전달한다. 토큰, 개별 목표, 세션 ID는 포함하지 않으며 다음 날짜가 되면 전날 값은 숨긴다.

## 검증

- Electron 테스트 234개, Next 프로덕션 빌드, 변경 파일 린트와 Swift WidgetKit 빌드 통과.
- 서명은 본 앱·위젯·발행기에 같은 Developer ID 팀을 쓰고 Hardened Runtime으로 구성한다. 실계정·위젯 갤러리 등록과 Apple 공증은 별도 검증이다.
- 아래는 모의 데이터로 렌더링한 중형 위젯의 미리보기다.

![중형 집중 목표 위젯 미리보기](screenshots/progress-widget.png)
