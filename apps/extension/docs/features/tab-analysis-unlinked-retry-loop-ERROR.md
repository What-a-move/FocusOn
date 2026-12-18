# Extension 개발 중 오류 보고서

> Extension 오류는 Chrome 버전, 권한, 탭 상태를 포함해 재현 가능한 정보로 기록한다.
> URL의 토큰, 개인 데이터, 페이지 본문 원문은 기록하지 않는다.

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: unlinked-background-retry-loop
- 기능명: Chrome 탭·페이지 분석 (연결 해제 후 백그라운드 동작)
- 담당 영역: Frontend(`apps`)
- 대상 앱: Chrome Extension
- 발생 일시: 2026-12-10 (배포 전 점검 일자)
- 작성자: jae1
- 심각도: 보통 (연결이 없는데 Service Worker가 30초마다 요청을 이어 갈 수 있음)
- 상태: 해결 (실제 Chrome 통합 QA는 못 함)
- 관련 Issue·PR: Issue #582, PR #584

## 오류 제목

- 연결 해제·토큰 폐기(`RELINK_REQUIRED`) 뒤에도 탭 분석 재시도와 알람이 계속됨

## 실행 환경

- macOS 버전: -
- Chrome 버전: -
- Extension 버전: 0.1.0
- Desktop 연결 상태: 해제 또는 토큰 폐기
- 권한 상태: -

## 재현 방법

1. 재현 방법 미확인. 배포 전 코드 점검에서 코드 경로로 확인했다.
2. 코드 경로: 연결을 해제하거나 계정을 삭제해 토큰이 사라진 뒤 탭에 머물면, `activeSession()`이 실패(`undefined`)로 돌아오고 `retry()`가 30초마다 다시 예약된다.

## 기대 결과

- 미연결이면 탭 추적과 알람을 정리하고 재시도하지 않는다. 같은 탭에 머문 상태에서 새로 페어링하면 바로 추적을 시작한다.

## 실제 결과

- 미연결 상태에서도 30초 재시도 루프가 이어질 수 있었다(코드 점검 결과. 실제 Chrome에서 요청이 나가는 것을 관찰하지는 않음).

## 오류 메시지

```text
없음.
```

## 원인 및 해결

- 추정 원인: 없음.
- 실제 원인: PR #473·#514 이후 `tab-analyzer.ts`의 `check()`는 세션 조회 실패(`undefined`)를 모두 재시도 대상으로 취급했고, 연결 해제로 인한 실패와 일시적 실패를 구분하지 못했다. `background/index.ts`의 리스너도 연결 여부를 확인하지 않았다(수정 전 `const changed = ...` 104줄). 근거: 커밋 3d846af5의 변경 전 코드.
- 해결 방법: `activeSession()`이 미연결·`RELINK_REQUIRED`일 때 `'UNLINKED'`를 돌려주면 추적을 비운다. 리스너 진입부에 `isLinkedBrowser()` 가드를 두어 미연결이면 `tracking` 저장값과 `focuson-dwell` 알람을 제거한다. 코드 리뷰(CodeRabbit) 지적으로, 같은 탭에 머문 채 팝업에서 새로 페어링해도 `chrome.storage.onChanged`(`LINK_SESSION_KEY`)로 즉시 추적을 다시 시작한다. 커밋 3d846af5, ac13c424.
- 변경 파일: `apps/extension/extension/background/index.ts`, `apps/extension/extension/background/tab-analyzer.ts`, `apps/extension/tests/tab-analyzer.test.ts`

## 확인 결과

- [ ] 같은 방법으로 재현되지 않는다: 실제 Chrome에서는 못 함.
- [ ] 새 탭·기존 탭에서 확인했다: 못 함.
- [ ] 권한 허용·거부 양쪽을 확인했다: 못 함.
- [ ] 제외 도메인을 확인했다: 못 함.
- [ ] Desktop 연결 실패를 확인했다: 못 함.
- [x] 관련 기능의 회귀가 없다: `extension-pre-release-audit-REPORT.md` 기준 `pnpm --filter @focuson/extension test` 48건 통과, lint·tsc 오류 0. 이번 작성에서 다시 실행하지 않았다.

## 재발 방지 및 남은 작업

- 남은 작업: 실제 Chrome에서 `RELINK_REQUIRED` 시 백그라운드 중단과 페어링 직후 같은 탭 추적 재개 확인(REPORT의 남은 작업과 같음, 못 함).
