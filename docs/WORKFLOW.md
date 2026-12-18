# FocusOn 개발 워크플로우

모든 작업은 작은 단위로 나누고, 기록을 남긴 상태에서 진행한다.

## 전체 흐름

```text
Frontend 새 기능이면 기획 문서 작성
  ↓
결정 기록
  ↓
Issue 생성
  ↓
`dev` 최신화 및 Issue별 Branch 생성
  ↓
개발 및 Frontend 오류 발생 시 오류별 기록
  ↓
테스트
  ↓
새 기능이면 결과 리포트 작성
  ↓
Pull Request
  ↓
Review 및 수정
  ↓
Merge
```

## 작업 시작 전

- 담당 영역의 `CONTEXT.md`를 읽는다.
- `NEXT_TASK.md`에서 진행 중인 작업과 다음 작업을 확인한다.
- 관련 `DECISION_RECORD.md`와 기능 기획서를 확인한다.
- 모호하거나 충돌하는 요구사항은 개발 전에 Issue에 남긴다.

## Issue 작성

Issue에는 작업 목적, 작업 범위, 완료 조건, 예상 변경 파일을 작성한다. 하나의 Issue에는 하나의 기능 또는 하나의 명확한 수정 단위만 포함한다.

Issue 생성 전 `.github/ISSUE_LABELS.md`를 확인한다. 새 기능은 PLAN, 그 외 작업은 Issue 내용을 기준으로 영역·유형·우선순위 Label을 선택한다. AI가 Issue를 생성하는 경우 선택한 Label을 생성 요청에 함께 포함하고, 생성 직후 실제 적용 여부까지 확인한다. 누락된 Label이 있으면 Issue 작업을 시작하기 전에 추가한다.

## 개발 중

- Issue에 연결된 Branch에서만 작업한다.
- 기능 범위를 임의로 넓히지 않는다.
- Frontend 기능 개발 중 오류가 발생하면 대상 앱의 `docs/features/기능명-오류명-ERROR.md`에 오류별 재현 방법과 원인을 기록한다.
- Frontend 기능에서 오류가 발생하지 않으면 ERROR 문서를 생성하지 않는다.
- Server·AI의 오류 문서 생성 시점과 형식은 각 영역의 문서 규칙을 따른다.
- 화면, API, 데이터 구조가 변경되면 관련 문서를 함께 갱신한다.

## 작업 완료 전

- 정상 흐름을 확인한다.
- 예외 흐름과 권한 거부 상황을 확인한다.
- 다른 영역과의 연결이 깨지지 않았는지 확인한다.
- Frontend의 새 기능을 완료하면 `기능명-REPORT.md`에 변경 내용과 테스트 결과를 기록한다.
- Frontend의 단순 버그 수정은 별도 REPORT 없이 Issue, 오류 문서, PR에 결과를 기록한다.
- `NEXT_TASK.md`의 상태와 다음 작업을 갱신한다.

## Pull Request

Issue Branch에서 작업한 PR의 대상은 `dev`로 설정한다. PR에는 작업 목적, 주요 변경 사항, 테스트 여부, 관련 문서를 작성한다. UI가 변경되면 실행 화면 또는 스크린샷을 첨부한다.

`dev`에 통합된 기능을 최종 검수한 뒤 `dev → main` PR을 생성한다.

### Desktop PR QA 빌드

1. Desktop PR을 열거나 변경 커밋을 푸시할 때, 또는 QA 대상 브랜치·앱 코드가 달라질 때 해당 커밋으로 macOS QA 앱을 새로 빌드한다. 먼저 `gh pr view <PR> --json headRefOid`로 원격 HEAD를 확인하고 `git rev-parse HEAD`와 대조한다. 빌드 폴더에 PR 번호와 짧은 SHA를 넣고, 빌드한 전체 SHA·번들의 절대 경로·`Contents/Resources/app.asar` SHA-256을 빌드 폴더에 기록한다. 기존 빌드를 재사용할 때도 패키지 내부나 빌드 기록을 검증한다.
2. 진행 중인 집중이나 저장이 끝난 뒤 프로젝트의 이전 QA 앱을 정상 종료한다. Launch Services에서 같은 번들 ID(`com.focuson.desktop`)로 등록된 앱을 **경로별로** 조회한다. 다른 worktree와 보관 폴더도 확인한다. 다른 경로의 프로젝트 QA 복사본은 실제 절대 경로를 지정해 `lsregister -u`로 등록 해제한다. 반복해서 열리는 종료된 빌드는 등록을 해제하고 `FocusOn.app.disabled/Contents.disabled`로 보관한다. 바깥의 `.app` 확장자를 바꿔도 macOS가 내부 `Contents/Info.plist`를 다시 등록할 수 있다. 복구할 때만 두 이름을 되돌리고 대상 빌드를 다시 검증한다. 사용자 데이터·Keychain·macOS 권한 DB와 프로젝트 외 설치 앱은 건드리지 않는다.
3. 대상 `.app`을 `lsregister -f "<검증한 절대 경로>"`로 등록한 뒤 `open -n -a "<검증한 절대 경로>"`로 실행한다. QA 앱 실행에는 이름 검색이나 Dock·Spotlight·위젯을 사용하지 않는다. macOS 기본 선택은 아래 명령으로 별도 확인한다. 기본 경로와 대상이 다르면 권한 설정 단계로 넘어가기 전에 경합을 해결한다.

   ```bash
   swift -e 'import AppKit; let id = "com.focuson.desktop"; print("default:", NSWorkspace.shared.urlForApplication(withBundleIdentifier: id)?.path ?? "(none)"); NSWorkspace.shared.urlsForApplications(withBundleIdentifier: id).forEach { print("candidate:", $0.path) }'
   ```

4. OS 프로세스의 PID와 실제 실행 경로(`proc_pidpath`)가 대상 번들의 `Contents/MacOS/FocusOn`과 일치하는지 확인한다. **권한 테스트는 앱이 종료된 상태에서 macOS 기본 선택도 확인하고, 통제된 재실행에서 같은 경로가 뜨는 것까지 확인한다.** 시스템 설정의 ‘종료 및 다시 열기’ 이후에도 PID와 경로를 다시 대조한다. 경로나 커밋이 달라지면 그 실행에서 한 QA를 무효로 하고 수정 후 다시 시작한다.
5. 앱을 전달할 때 PR 번호, 원격 HEAD SHA, 실제 실행한 `.app` 절대 경로와 확인한 항목을 기록한다. 서명 상태·권한 재허용·실제 기능 QA 상태는 각각 확인한 사실대로 적는다.

[macOS 권한 재실행 장애 기록](../apps/desktop/docs/features/qa-macos-switch-relaunch-ERROR.md)

## Merge 후

- Issue Branch PR이 실제로 `dev`에 Merge된 것을 먼저 확인한다. 닫혔지만 Merge되지 않은 PR의 Issue나 Branch는 정리하지 않는다.
- `dev` Merge는 GitHub 기본 Branch Merge가 아니므로 `Closes #번호`만으로 관련 Issue가 자동 종료되지 않는다. Merge 확인 후 관련 Issue를 직접 종료한다.
- Merge된 작업의 원격 Issue Branch를 삭제한다.
- 최신 `dev`로 이동·동기화한 뒤 로컬 Issue Branch를 삭제한다.
- `dev`를 최종 검수한 뒤 `main`에 Merge한다.
- 결정이 확정되었다면 `DECISION_RECORD.md`를 갱신한다.
- 다른 담당자가 이어서 작업할 수 있도록 `CONTEXT.md`와 `NEXT_TASK.md`를 갱신한다.
