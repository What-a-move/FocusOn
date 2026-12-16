# FocusOn 작업 지침

## 백엔드 PR 리뷰 요청

사용자가 영역을 따로 지정하지 않고 `PR 확인해줘` 또는 비슷하게 요청하면 백엔드 PR 리뷰 요청으로 처리한다. `server/docs/PR_REVIEW_GUIDE.md`를 읽고 대상 PR을 찾은 뒤 검토와 GitHub 댓글까지 진행한다. 다른 영역을 명시한 요청에는 이 규칙을 적용하지 않는다.

## 모듈 연동 오류 요청

사용자가 Desktop·Extension·Backend·AI를 연결하다 난 오류를 고쳐 달라고 하거나 `로그 확인해줘`처럼 요청하면, 추측으로 코드를 고치기 전에 `docs/INTEGRATION_DEBUG.md` 순서를 따른다. 실패한 요청의 `traceId`로 모듈별 로그를 찾고, 추적표에서 끊긴 구간을 확인한 뒤 그 구간의 코드만 고친다. 끊긴 구간이 작업 중인 영역이 아니면 그 영역 코드를 직접 고치지 않고 장애 보고 양식으로 담당자에게 넘길 메시지를 만든다. 고친 뒤 같은 재현으로 추적표가 이어지는지 다시 확인한다.

## Desktop QA 앱 실행

Desktop QA는 [개발 워크플로우의 Desktop PR QA 빌드](docs/WORKFLOW.md#desktop-pr-qa-빌드)를 따른다. PR 최신 SHA와 패키지를 대조하고 절대 경로로 실행한 뒤, **프로세스의 실제 경로와 macOS 기본 실행 경로를 둘 다 검증**한다. 이전 worktree의 복사본까지 확인하고, 시스템 설정에서 앱이 다시 열릴 때마다 경로를 재확인한다. 두 검증이 모두 끝나야 QA 앱 전환 완료로 보고한다.

## 새 채팅에서 프로젝트 학습 요청

사용자가 `FocusOn 학습해`처럼 짧게 요청하면 추가 설명을 요구하지 말고 이 저장소의 시작 문서를 읽는다. `docs/PROJECT_CONTEXT.md`에서 전체 흐름과 Notion 정본 링크를 확인하고, `docs/API_CONTRACT.md`, `docs/ARCHITECTURE.md`, `docs/DATA_PRIVACY.md`, `docs/WORKFLOW.md` 및 각 영역의 `CONTEXT.md`, `NEXT_TASK.md`, `DECISION_RECORD.md`를 읽는다. 관련 Notion에 접근할 수 있으면 현재 내용을 확인한다. 확정 정책·제안·실제 구현 상태를 구분하고, 접근하지 못한 정본은 확인했다고 말하지 않는다. 학습 요청만 받은 경우 파일은 수정하지 않고 핵심 내용과 남은 충돌을 짧게 보고한다.

## 팀원에게 변경 사항 전달

- 기획·개인정보·Frontend·Desktop 검증은 사용자가 담당한다. Backend·AI 팀원에게는 각 영역에서 구현하거나 확인할 항목을 전달한다.
- 바로 보낼 수 있는 짧은 한국어 공지로 작성한다. 제목에 변경 내용과 관련 DR·이슈·PR 번호를 적고, 본문에 API·필드·값·적용 조건, 바뀌는 동작, 수신자가 할 작업을 적는다. 저장 위치·호환성·성능 수치는 관련된 경우 확인한 근거와 함께 적는다.
- 합의된 계약은 정해진 내용으로 전달한다. 새 설계는 구체적인 안을 잡아 `제안`으로 표시하고, 상대가 확인할 항목을 좁혀 요청한다. 메시지 초안은 사용자가 발송을 요청할 때만 실제로 보낸다.

## 모든 작업 시작 전

1. 새 채팅을 포함해 모든 작업에서 `docs/PROJECT_CONTEXT.md`, `docs/README.md`, `docs/WORKFLOW.md`를 먼저 읽고 프로젝트 목적·문서 정본·현재 상태를 파악한다. `PROJECT_CONTEXT.md`는 시작용 요약이므로 세부 계약과 구현 여부는 해당 정본·코드에서 다시 확인한다.
2. API·DB·세션·분석 정책을 다루면 `docs/API_CONTRACT.md`, `docs/ARCHITECTURE.md`, `docs/DATA_PRIVACY.md`와 관련 Notion 정본을 확인한다. Notion 최신 내용을 확인하지 못했으면 계약 변경을 추측해 확정하지 않는다.
3. Frontend 작업이면 `apps/docs/README.md`를 먼저 읽고, 작업 대상 앱의 `docs/README.md`, `docs/CONTEXT.md`, `docs/NEXT_TASK.md`, `docs/DECISION_RECORD.md`를 읽는다. Server·AI 작업은 해당 영역의 같은 문서를 읽는다.
4. Frontend의 새 기능(`type:feature`)이면 대상 앱의 `docs/templates/FEATURE_PLAN_TEMPLATE.md`를 기준으로 `docs/features/기능명-PLAN.md`를 먼저 작성한다. ERROR와 REPORT 문서는 미리 만들지 않는다.
5. Server·AI의 기능 문서 생성 시점과 형식은 해당 영역의 `docs/README.md`와 `docs/templates/`를 따른다. Frontend의 문서 생성 규칙을 Server·AI에 자동 적용하지 않는다.
6. Issue 생성 전 `.github/ISSUE_LABELS.md`를 읽고 새 기능이면 PLAN, 그 외 작업이면 Issue 내용을 기준으로 영역·유형·우선순위 Label을 선택한다.
7. Issue를 생성하고 번호를 확인한다. AI가 Issue를 생성할 때는 선택한 Label을 함께 적용하고, 생성 직후 실제 적용 여부를 확인한다.
8. `dev`를 최신화한 뒤 Issue 번호를 포함한 작업 Branch를 생성한다.
9. 기획서 또는 Issue의 완료 조건과 담당 범위를 확인한 뒤 개발을 시작한다.

## 작업 중

- **Frontend 디자인 반영:** 화면을 새로 만들거나 수정하기 전에 저장소와 같은 상위 폴더의 `FocusOn-design/`에서 해당 화면의 HTML을 디자인 원본으로 확인한다. 디자인 원본은 HTML뿐 아니라 `fo-base.css`, `fo-theme.js`, `assets/`도 포함한다. 레이아웃, 색상, 폰트, 간격, 버튼·입력 상태, 일러스트, 반응형 동작을 원본에 맞춰 구현하고 임의의 기본 카드 UI로 대체하지 않는다. HTML과 현재 합의된 제품 흐름이 다르면 사용자 흐름·계약은 합의된 기준을 따르고 시각 디자인을 원본에 맞춘다. 시안에 `미리보기`, `시안용 목업` 등으로 명시된 제품 외 요소는 실제 제품 화면에 넣지 않는다. 해당 화면 시안이 없으면 임의로 완성 디자인이라 하지 말고 공통 디자인 원본의 토큰을 적용했다고 명시한다. **제품에서 설정·권한·동작 방법을 안내하는 시스템 문구는 존댓말로 쓴다. 포키 캐릭터의 대사와 시스템 안내 문구의 말투를 구분한다.**
- 설계나 기술 선택이 바뀌면 `DECISION_RECORD.md`를 갱신한다.
- **오류 보고서(ERROR):** Desktop·Extension·Server·AI 어느 영역이든 실제 오류를 확인하면 영역 `docs/templates/DEVELOPMENT_ERROR_TEMPLATE.md` 형식으로 오류마다 `docs/features/기능명-오류명-ERROR.md`를 만든다(Server·AI의 생성 시점·파일명은 해당 영역 `docs/README.md`를 따른다). 사람이 고치든 Claude·Codex·Antigravity 등 에이전트나 하위 세션이 고치든 같은 규칙이며, 고친 쪽이 같은 PR에 넣는다. 오류가 없으면 만들지 않는다. 작성 기준은 아래와 같다.
  - **대상:** 개발·QA·리뷰·CI에서 확인된 크래시·예외뿐 아니라 잘못된 화면 문구·표기, 조용한 오판·잘못된 결과(예: 입력 추출이 오염돼 판정이 틀어짐), 상태 꼬임·경쟁 조건, 빌드·테스트 실패, 리뷰에서 유효로 확인돼 고친 결함, 원인이 아직 확정되지 않은 QA 발견 문제. 오타·단순 리팩터링·의도된 변경·디자인 취향 수정은 제외한다. 원인이 같으면 한 문서, 다르면 따로 쓴다.
  - **시점:** 오류를 확인한 즉시 만든다. 원인 미확정이면 상태를 `원인 확인 중`으로 두고 필요한 정보와 담당 영역을 적은 뒤, 고치면 같은 문서를 갱신한다.
  - **재현 방법:** 그대로 따라 하면 같은 결과가 나오게 화면 경로·입력값·상태를 적는다. 모르면 `재현 방법 미확인`이라고 쓴다.
  - **원인:** `확인한 원인`(근거: 파일:줄, 커밋, traceId, 로그 필드)과 `추정`을 나눠 쓴다. 추정을 사실처럼 쓰지 않는다.
  - **확인 결과:** 실제 실행한 명령과 통과·실패를 쓴다. 하지 못한 확인은 `못 함`이라고 쓰고, 근거 없이 `통과`라고 쓰지 않는다.
  - **재발 방지:** 추가한 테스트·가드·문서를 구체적으로 쓰고, 없으면 없다고 쓴다.
  - **금지:** 토큰·이메일·개인 본문·세션 원문·URL 전체, 부가 설명·안심 문구·고지 문장. 모르는 칸은 지어내지 않고 `-`로 둔다.
- 기능 범위를 임의로 넓히지 않고, 추가 작업은 Issue로 분리한다.
- Issue Branch의 PR 대상은 `dev`로 설정하고, `dev`에서 `main`으로 가는 PR은 최종 통합 시에만 생성한다.
- 카메라·화면·페이지 데이터는 루트 `docs/DATA_PRIVACY.md` 기준을 따른다.
- **로그:** 코드에 로그를 넣을 때는 `console.log`·`System.out`·`print`를 직접 쓰지 않고 그 영역의 공용 로거만 쓴다. 형식·event 이름·traceId 규칙은 Notion `모듈 연동 로깅 규칙`과 `docs/ARCHITECTURE.md` 로그·추적 원칙을 따른다. 정본 목록 밖의 event 이름을 만들지 않고, 잡은 예외는 WARN 이상으로 남기며, 제목·본문·URL 전체·토큰·개인정보는 로그에 넣지 않는다. 새 외부 호출을 추가하면 보내는 쪽 OUT과 받는 쪽 IN을 같은 traceId로 남긴다.
- 제품 범위나 확정 계약이 바뀌면 `docs/PROJECT_CONTEXT.md`의 요약도 같은 작업에서 갱신한다. 단순 진행 상황은 각 영역의 `CONTEXT.md`와 `NEXT_TASK.md`에 기록한다.

## 작업 종료 전

1. 이번 작업(하위 세션·에이전트가 한 것 포함)에서 확인되거나 고친 오류마다 ERROR 문서가 있는지 확인한다. 없으면 PR을 올리기 전에 만든다.
2. Frontend의 새 기능을 완료한 경우에만 `RESULT_REPORT_TEMPLATE.md` 형식으로 `docs/features/기능명-REPORT.md`를 작성한다. 단순 버그 수정에는 REPORT를 작성하지 않는다.
3. Frontend 기능 결과 리포트에 테스트 결과와 남은 제한사항을 기록한다.
4. `CONTEXT.md`의 현재 상태를 갱신한다.
5. `NEXT_TASK.md`에 다음 작업을 남긴다.
6. 관련 문서와 PR을 연결한다.

## 영역별 문서 위치

- Frontend 공통 작업과 담당 범위: `apps/docs/`
- Desktop 전용 작업 기록: `apps/desktop/docs/`
- Chrome Extension 전용 작업 기록: `apps/extension/docs/`
- Server 작업: `server/docs/`
- AI 작업: `AI/docs/`

AI 폴더는 `AI/docs/`를 기준으로 `CONTEXT.md`, `NEXT_TASK.md`, `DECISION_RECORD.md`, `templates/`, `features/` 구조를 관리한다.
