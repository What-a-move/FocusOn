# Desktop 기능 결과 리포트

## 기본 정보

- 기능명: 네이티브 크래시 로컬 덤프
- 기능 ID: D-CRASH
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 작성자: jae1
- 작성일: 2026-12-17
- 관련 기획서: [crash-reporter-PLAN.md](crash-reporter-PLAN.md)
- 관련 Issue·PR: #639
- 관련 Branch: `feat/639-crash-reporter`

## 구현 결과

- 기획한 내용 중 구현한 범위: `electron/main/crash-reporter.cts`의 `startCrashReporter`(`uploadToServer: false`만 전달, 예외 삼킴)와 `pruneCrashDumps`(30일 초과·최신 5개 밖 삭제, 첨부 포함). `index.cts`는 단일 실행 잠금 뒤 창 생성 전에 시작하고 `whenReady`에서 정리한다.
- 기획과 달라진 내용: 없음
- 구현하지 못한 내용: 설정·UI·업로드(범위 밖)

## 변경 파일

| 파일 경로 | 변경 내용 |
| --- | --- |
| `apps/desktop/electron/main/crash-reporter.cts` | 시작·정리 모듈 |
| `apps/desktop/electron/main/index.cts` | 시작·정리 호출 |
| `apps/desktop/tests/electron/crash-reporter.test.cjs` | 옵션·보관·실패 로그 테스트 3개 |
| `apps/desktop/docs/*`, `docs/DATA_PRIVACY.md` | PLAN, 결정 061, CONTEXT, NEXT_TASK, 덤프 위치·삭제, 개인정보 |

## 사용자 흐름 테스트

- [x] 단위 테스트: 옵션, 보관 정책, 폴더 없음, 정리 실패 로그
- [ ] 앱 빌드에서 크래시 유발(못 함)

## 테스트 환경

- Electron: 44.1.0
- 테스트 일시: 2026-12-17

## 오류 기록

- 관련 ERROR 문서: 없음
- 해결된 오류: 없음. 새 워크트리의 첫 `pnpm test:electron`은 Electron 바이너리 설치 충돌 로그와 함께 7개가 실패했고(추정), 코드 변경 없이 재실행해 341개 모두 통과했다.
- 남은 오류: 없음

## 성능 및 제한사항

- 같은 옵션(`{ uploadToServer: false }`)의 순수 Electron 프로브에서 `process.crash()` 뒤 `pending/*.dmp`가 생기는 것을 확인했다. FocusOn 앱 빌드에서 크래시를 유발해 확인하지는 못했다.
- Crashpad 자체 정리 동작은 확인하지 못했다(추정). 개발 실행의 덤프 위치도 확인하지 못했다.

## 다음 작업

- 패키지 앱에서 크래시를 유발해 덤프 위치를 확인한다(`NEXT_TASK.md`).
