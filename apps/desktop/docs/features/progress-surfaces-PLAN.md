# Desktop 메뉴바·위젯 목표 진행률

- 담당 Desktop Frontend · MVP 기본
- 설계 [Notion 집중 리포트](https://app.notion.com/p/3de0b6e5e64c808683b0e9a4a79fccca) · FocusOn-design/menubar.html · widget.html
- [이슈 #412](https://github.com/What-a-move/FocusOn/issues/412) · `codex/412-desktop-progress-surfaces` · 선행 리포트 #411. 홈의 별도 #393도 같은 서버 계약을 사용한다.

## 동작

- macOS 메뉴바의 FocusOn에서 오늘·이번 주 집중 시간과 목표 진행을 확인하고 앱을 연다.
- WidgetKit 소형·중형 집중형 위젯은 오늘 목표와 연속 기록을, 중형은 이번 주 진행도 보여 준다.
- 주간 목표 미설정, 로그인 필요/재연결, 날짜 변경, 조회 오류와 실제 0분을 구분한다.
- 앱이 인증한 `GET /api/v1/reports/progress?date=YYYY-MM-DD`만 사용한다. 새 로그인, 종료 확정, 앱 복귀와 해당 날짜가 바뀔 때 갱신한다.

## 경계와 검증

- 위젯은 공유 App Group의 인증된 앱이 내보낸 숫자 집계만 읽는다. 이름·세션/계정 ID·토큰·화면 데이터는 공유하지 않는다. 로그아웃 시 삭제하고 날짜가 지난 데이터는 표시하지 않는다.
- 위젯이 시스템에서 집계를 읽으려면 본 앱과 확장/발행기에 같은 팀 서명과 App Group이 필요하다. Developer ID 서명은 요청에 따라 적용한다. 실제 위젯 갤러리 QA와 Apple 공증은 같이 진행할 때 확인한다.
- QA 앱에서 메뉴에 사용하는 데이터와 Swift 빌드·번들 포함을 확인한다. 실제 계정·위젯 추가 QA는 모아서 진행한다.

## Developer ID 빌드

- `FOCUSON_WIDGET_APP_GROUP=<TEAM_ID>.com.focuson.desktop`을 지정한 상태로 `pnpm build`를 실행한다.
- `scripts/write-build-config.cjs`에 대상 서버 설정을 적용한 후 `pnpm exec electron-builder --mac --arm64 --dir -c.forceCodeSigning=true -c.mac.hardenedRuntime=true "-c.mac.identity=<인증서 이름에서 Developer ID Application 접두사를 뺀 값>"`으로 묶는다.
- 빌드 훅은 위젯·발행기와 본 앱에 같은 그룹 권한을 연결한다. 일반 QA에서 그룹을 생략하면 집계 공유가 꺼진다.
- 배포할 빌드는 공증 및 스테이플을 확인한다. 공유 그룹은 Apple의 `<Developer team identifier>.<group name>` 형식을 사용한다. [Apple 문서](https://developer.apple.com/documentation/xcode/accessing-app-group-containers)
