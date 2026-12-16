# Extension 개발 중 오류 보고서

> Extension 오류는 Chrome 버전, 권한, 탭 상태를 포함해 재현 가능한 정보로 기록한다.
> URL의 토큰, 개인 데이터, 페이지 본문 원문은 기록하지 않는다.

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: analysis-cache-survives-unlink
- 기능명: Chrome 탭·페이지 분석 (제외 도메인 캐시)
- 담당 영역: Frontend(`apps`)
- 대상 앱: Chrome Extension
- 발생 일시: 2026-12-10 (배포 전 점검 일자)
- 작성자: jae1
- 심각도: 보통 (다른 계정으로 바꾼 뒤 이전 계정의 제외 도메인이 적용될 수 있음. 실제 발생은 관찰하지 못함)
- 상태: 해결 (실제 Chrome 통합 QA는 못 함)
- 관련 Issue·PR: Issue #582, PR #584 (커밋 3d846af5, 코드 리뷰 반영 ac13c424)

## 오류 제목

- 연결 해제·계정 전환 뒤에도 이전 계정의 제외 도메인 캐시와 분석 추적값이 남음

## 실행 환경

- macOS 버전: -
- Chrome 버전: -
- Extension 버전: 0.1.0
- Desktop 연결 상태: 해제 후 다른 계정으로 재연결
- 권한 상태: -

## 재현 방법

1. 재현 방법 미확인. 코드 점검과 코드 리뷰에서 확인했다.
2. 코드 경로: 계정 A로 연결해 제외 도메인 캐시를 받은 뒤 연결을 해제하고 계정 B로 연결하면, 캐시 유효 시간(`EXCLUDED_TTL_MS`) 안에서는 계정 A의 목록이 쓰인다.
3. 경쟁 조건: 제외 도메인 요청이 진행 중일 때 연결이 해제·재연결되면 이전 응답이 새 계정 캐시를 덮어쓸 수 있다.

## 기대 결과

- 연결 해제 시 분석 캐시를 비우고, 비행 중이던 이전 응답은 새 연결의 캐시에 쓰이지 않는다.

## 실제 결과

- `clearTokens()`가 토큰만 지우고 `focuson.analysis.excludedDomains` 등을 남겼다(코드 점검 결과). 실제 화면에서 잘못된 제외가 적용되는 것을 관찰하지는 않음.

## 오류 메시지

```text
없음.
```

## 원인 및 해결

- 추정 원인: - 추정: 첫 수정(3d846af5)만으로는 `excludedDomains()`의 요청 전후 상태 확인이 없어, 요청 중 연결이 바뀌면 이전 응답이 저장될 수 있다는 코드 리뷰 지적이 있었고 두 번째 커밋에서 막았다. 실제로 그런 경합이 발생한 사례는 관찰하지 못했다.
- 실제 원인: 수정 전 `shared/api/extension-auth.ts`의 `clearTokens()`(50줄)는 `refreshToken`, `deviceId`, access만 지웠고, `background/index.ts`의 `excludedDomains()`(26~33줄)는 어느 연결에서 받은 캐시인지 구분하는 값 없이 저장·읽었다. 근거: 커밋 3d846af5·ac13c424의 변경 전 코드.
- 해결 방법: `clearTokens()`가 제외 도메인 캐시(`focuson.analysis.excludedDomains`)와 `focuson.analysis.tracking`도 지운다. 페어링마다 `linkSessionId`를 만들어 `getCacheSessionMarker()`로 캐시에 표식을 붙이고, 요청 전후 표식이 다르면 저장하지 않는다. `focuson.analysis.sequences`는 같은 설치를 같은 활성 세션에 다시 연결할 때 서버의 단조 시퀀스 검증에 막히지 않도록 일부러 남기며, `TabAnalyzer.send()`가 세션이 바뀌면 0부터 다시 시작한다.
- 변경 파일: `apps/extension/shared/api/extension-auth.ts`, `apps/extension/extension/background/index.ts`, `apps/extension/tests/session-client.test.ts`

## 확인 결과

- [ ] 같은 방법으로 재현되지 않는다: 실제 Chrome에서는 못 함.
- [ ] 새 탭·기존 탭에서 확인했다: 못 함.
- [ ] 권한 허용·거부 양쪽을 확인했다: 못 함.
- [ ] 제외 도메인을 확인했다: 단위 테스트로만 확인(`session-client.test.ts`의 `clearTokens`/`getCacheSessionMarker` 테스트). 실제 Chrome에서는 못 함.
- [ ] Desktop 연결 실패를 확인했다: 못 함.
- [x] 관련 기능의 회귀가 없다: `extension-pre-release-audit-REPORT.md` 기준 테스트 48건 통과, lint·tsc 오류 0. 이번 작성에서 다시 실행하지 않았다.

## 재발 방지 및 남은 작업

- 남은 작업: 실제 Chrome에서 비행 중 제외 도메인 응답과 계정 전환 경합 확인(REPORT의 남은 작업과 같음, 못 함).
