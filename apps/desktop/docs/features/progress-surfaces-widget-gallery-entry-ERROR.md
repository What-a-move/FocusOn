# macOS 위젯 갤러리에서 집중 목표가 보이지 않음

- 관련 #412 · PR #413
- 재현: Developer ID로 서명한 QA 앱을 실행한 뒤 macOS 위젯 편집에서 FocusOn을 검색한다.
- 실제: PlugInKit 등록과 확장 실행은 확인되지만 macOS 위젯 서비스의 갤러리 설명 조회가 XPC 오류 4099로 끝난다.
- 원인: 수동 Swift 빌드에서 Xcode App Extension의 링크 진입점인 `_NSExtensionMain`을 지정하지 않았다. Swift 기본 진입점으로 시작한 프로세스가 설명을 제공하기 전에 끝났다.
- 수정: WidgetKit 실행 파일에만 Xcode와 같은 링크 진입점을 적용한다. 서명한 번들로 런타임 확인을 진행한다.
