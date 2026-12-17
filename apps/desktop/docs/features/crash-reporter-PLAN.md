# Desktop 기능 기획서

## 기본 정보

- 기능명: 네이티브 크래시 로컬 덤프
- 기능 ID: D-CRASH
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 작성자: jae1
- 작성일: 2026-12-17
- 우선순위: 2차
- 관련 Issue: #639
- 예정 Branch: `feat/639-crash-reporter`
- 관련 Notion·Figma: 루트 `docs/DATA_PRIVACY.md` 크래시 덤프, `DECISION_RECORD.md` 결정 061

## 기능 목적

- 사용자의 문제: 렌더러·GPU·Main이 네이티브 수준으로 죽으면 앱 로그에는 `render_process_gone` 사유 코드만 남아 원인을 볼 수 없다.
- Desktop에서 제공할 가치: 크래시 때 기기에 미니덤프(`.dmp`)가 남아, 사용자가 이슈를 보고할 때 찾아서 첨부할 수 있다. 화면·설정 변화는 없다.

## 사용자 흐름

1. 사용자는 평소처럼 앱을 쓴다. 보이는 변화는 없다.
2. 네이티브 크래시가 나면 Crashpad가 `userData/Crashpad/pending/`에 `.dmp`를 남긴다.
3. 이슈를 보고할 때 사용자가 해당 폴더에서 덤프를 찾아 직접 전달한다. 위치와 지우는 법은 `MACOS_RELEASE.md`에 적는다.

## Desktop 상세 동작

- 진입 조건: 단일 실행 잠금을 얻은 뒤, `app.setPath('userData')` 다음, 창을 만들기 전에 `crashReporter.start({ uploadToServer: false })`를 한 번 부른다. 잠금을 못 얻어 곧 끝날 두 번째 실행은 시작하지 않는다.
- 옵션: `uploadToServer: false`만 쓴다. `submitURL`·`extra`·`globalExtra`는 넣지 않고 `crashDumps` 경로도 바꾸지 않는다. 기본 위치는 `app.getPath('crashDumps')` = `<userData>/Crashpad`다(Electron 44.1 타입 정의와 순수 Electron 프로브로 확인).
- 보관 정책: `app.whenReady`에서 한 번 `pending/`·`completed/`의 `.dmp`를 정리한다. 30일이 지난 것을 지우고, 남은 것도 수정 시각 기준 최신 5개만 둔다. 지운 덤프와 같은 uuid의 `attachments/<uuid>/`도 지운다. `new/`(쓰는 중)와 `settings.dat`은 건드리지 않는다.
- Crashpad 자체 정리(알려진 기본값 365일·128MB)가 Electron에서도 동작하는지는 확인하지 못했다. 추정이며 이 기능은 그것에 의존하지 않는다.
- 개발·QA 빌드: 키나 서버 주소가 필요 없어 같은 코드가 그대로 동작한다. 개발 실행의 덤프 위치는 `userData` 아래 `Crashpad`이며 실제 경로는 확인하지 못했다.
- 기존 흐름과의 관계: `render_process_gone`·`main_error` 통계, 창 복구는 그대로다. 새 이벤트·로그 event는 없다.

## macOS 권한 및 시스템 기능

- 필요한 권한: 없음
- 활성 앱 또는 Bundle Identifier 처리: 해당 없음

## 화면 및 사용자 경험

- 설정·UI·알림 추가 없음.

## 데이터 및 IPC/API

- Renderer 입력·IPC·Server·AI 요청: 없음
- 저장 데이터: 기기의 `Crashpad` 폴더 안 `.dmp`
- 로그: 시작·정리가 실패하면 `state.transition` WARN에 `component: crash`와 코드(`LOCAL_CRASH_REPORTER_START_FAILED`, `LOCAL_CRASH_DUMP_PRUNE_FAILED`)만 남긴다. 경로·파일명·건수는 남기지 않는다. ERROR는 `main_error` 통계로 세므로 쓰지 않는다. 시작 실패는 로거 연결 전이라 whenReady에서 남긴다.

## 예외 처리

| 상황 | 사용자에게 보여줄 내용 | Desktop 처리 |
| --- | --- | --- |
| `crashReporter.start` 예외 | 없음 | 삼키고 앱을 계속 쓴다. WARN 코드 기록 |
| 덤프 폴더 없음 | 없음 | 정리를 조용히 건너뛴다 |
| 정리 중 파일 오류 | 없음 | WARN 코드 기록 후 다음 실행에 다시 시도 |

## 보안·개인정보

- 미니덤프에는 프로세스 메모리가 들어가 창 제목·URL 같은 개인 정보가 담길 수 있다. 그래서 서버 업로드는 구현하지 않는다.
- 업로드가 필요해지면 `docs/DATA_PRIVACY.md`와 동의 문서(버전 포함)를 먼저 바꿔야 한다. 이는 사용자(기획·개인정보 담당)의 결정 사항이다.
- 덤프는 기기 밖으로 나가지 않으며, 사용자가 직접 전달할 때만 공유된다.

## 완료 조건

- [x] 기획 내용 확인
- [x] 정상 흐름 구현
- [x] 예외 상황 확인
- [x] 테스트 완료
- [ ] 앱 빌드에서 크래시를 일으켜 덤프 생성 확인(못 함)
- [x] `crash-reporter-REPORT.md` 작성
- [x] `CONTEXT.md`, `NEXT_TASK.md` 갱신
