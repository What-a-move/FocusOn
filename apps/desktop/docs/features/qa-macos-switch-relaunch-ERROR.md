# macOS 권한 재실행에서 이전 QA 앱이 열림

## 오류 기본 정보

- 관련 PR — QA 앱 #393, QA 절차 #367
- 발생 — 2026-11-29 20:56 KST
- 환경 — macOS, #393 QA 빌드 `9aafed6`과 #348 QA 빌드 `28836ac`
- 상태 — macOS의 앱 식별자 기반 재실행으로 #393 경로 검증 완료

## 재현과 결과

1. 절대 경로로 #393을 실행하고 PID 53236에서 대상 경로를 확인했다.
2. 화면 기록 권한을 변경한 뒤 시스템이 앱을 종료하고 열었다.
3. macOS가 동일한 ID로 등록된 #348을 PID 53666으로 열었다.

## 확인한 원인

- 20:56:37에 `SecurityPrivacyExtension`이 PID 53236에 종료 이벤트를 보냈다. 20:56:40에 `CoreServicesUIAgent`가 `com.focuson.desktop`을 다시 열었고, 실행 파일 inode와 경로는 메인 작업 폴더의 #348 복사본과 일치했다.
- #348은 메인 저장소와 리뷰 worktree에 따로 있었고 두 복사본과 #393 모두 `com.focuson.desktop`을 사용했다. 이전에는 리뷰 worktree의 등록만 해제했다. 앱 실행 후에도 `NSWorkspace`의 기본 경로는 메인 저장소의 #348이었다.
- #348 복사본 두 개를 등록 해제하고 `.app.disabled`로 보관했다. 다른 QA 복사본은 Launch Services 등록만 해제한 뒤 대상 #393을 다시 등록했다. 로그인·권한 설정은 유지했다.

## 후속 확인

- 새 QA 앱 활성화 때 macOS가 리뷰 worktree의 `FocusOn.app.disabled`를 다시 기본 경로로 골랐다. 중복된 #348 두 보관본의 내부 `Contents`도 `Contents.disabled`로 바꿔 재등록을 차단했다.

## 확인 결과

- [x] 앱이 완전히 종료된 상태에서 `NSWorkspace` 기본 경로가 #393과 일치한다.
- [x] 번들 ID로 다시 열었을 때 새 PID와 실제 실행 경로가 #393과 일치한다.
- [x] 빌드 폴더에 PR HEAD, 번들 경로와 `app.asar` 해시를 기록했다.
- [ ] 다음 권한 QA에서 시스템 설정의 ‘종료 및 다시 열기’ 버튼을 직접 사용한 뒤 다시 확인한다.

[개발 워크플로우](../../../../docs/WORKFLOW.md#desktop-pr-qa-빌드)
