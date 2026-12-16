# Extension 개발 중 오류 보고서

> Extension 오류는 Chrome 버전, 권한, 탭 상태를 포함해 재현 가능한 정보로 기록한다.
> URL의 토큰, 개인 데이터, 페이지 본문 원문은 기록하지 않는다.

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: site-access-relink-missing
- 기능명: 팝업 사이트 접근 안내 화면
- 담당 영역: Frontend(`apps`)
- 대상 앱: Chrome Extension
- 발생 일시: 2026-12-10 (배포 전 점검 일자)
- 작성자: jae1
- 심각도: 보통 (토큰이 폐기됐는데 재연결 화면으로 가지 못함)
- 상태: 해결 (실제 Chrome 확인은 못 함)
- 관련 Issue·PR: Issue #582, PR #584

## 오류 제목

- 사이트 접근 안내 화면에서 초기 세션 조회가 `RELINK_REQUIRED`로 실패해도 재연결 화면으로 돌아가지 않음

## 실행 환경

- macOS 버전: -
- Chrome 버전: -
- Extension 버전: 0.1.0
- Desktop 연결 상태: 토큰 폐기됨
- 권한 상태: 사이트 접근 아직 허용 안 함

## 재현 방법

1. 재현 방법 미확인. 코드 점검에서 확인했다.
2. 코드 경로: 연결은 됐지만 사이트 접근을 허용하지 않은 상태로 `SiteAccessStep`을 연다. 이때 서버가 `RELINK_REQUIRED`를 돌려주면 `app/page.tsx`가 `onRelink`를 넘기지 않아 처리할 곳이 없다.

## 기대 결과

- `RELINK_REQUIRED`를 받으면 재연결 화면으로 바뀐다.

## 실제 결과

- 재연결 화면으로 전환하지 못했다(코드 점검 결과. 실제 화면 관찰은 없음).

## 오류 메시지

```text
없음.
```

## 원인 및 해결

- 추정 원인: 없음.
- 실제 원인: 수정 전 `app/page.tsx`가 `<SiteAccessStep onGranted={...} />`로 `onRelink`를 전달하지 않았다. `SessionPopup`은 `onRelink`를 받아 같은 상황을 처리했으나 `SiteAccessStep`은 처리하지 않았다. 근거: 커밋 3d846af5의 `app/page.tsx` 변경.
- 해결 방법: `SiteAccessStep`에 `onRelink` 콜백을 전달해 `RELINK_REQUIRED`일 때 재연결 화면(`relink`)으로 전환한다. 커밋 3d846af5.
- 변경 파일: `apps/extension/app/page.tsx`, `apps/extension/features/session/SiteAccessStep.tsx`

## 확인 결과

- [ ] 같은 방법으로 재현되지 않는다: 실제 Chrome에서는 못 함.
- [ ] 새 탭·기존 탭에서 확인했다: 해당 없음.
- [ ] 권한 허용·거부 양쪽을 확인했다: 못 함.
- [ ] 제외 도메인을 확인했다: 해당 없음.
- [ ] Desktop 연결 실패를 확인했다: 못 함.
- [x] 관련 기능의 회귀가 없다: `extension-pre-release-audit-REPORT.md` 기준 테스트 48건 통과, lint·tsc 오류 0. 이번 작성에서 다시 실행하지 않았다.

## 재발 방지 및 남은 작업

- 남은 작업: 이 화면에서의 `RELINK_REQUIRED` 전환을 확인하는 자동 테스트는 이 커밋에 없다(`SiteAccessStep` 변경에는 테스트 변경이 없고, 화면 테스트 환경이 있는지는 확인하지 못함).
