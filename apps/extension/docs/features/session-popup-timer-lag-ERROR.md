# Extension 개발 중 오류 보고서

> Extension 오류는 Chrome 버전, 권한, 탭 상태를 포함해 재현 가능한 정보로 기록한다.
> URL의 토큰, 개인 데이터, 페이지 본문 원문은 기록하지 않는다.

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: timer-lags-behind-desktop
- 기능명: 팝업 세션 화면 (시간 표시)
- 담당 영역: Frontend(`apps`)
- 대상 앱: Chrome Extension
- 발생 일시: 2026-11-13 (확인 일자)
- 작성자: jae1
- 심각도: 낮음 (팝업 시간이 Desktop보다 최대 약 10초 늦게 보임)
- 상태: 해결
- 관련 Issue·PR: Issue #255, PR #258 (서버 PR #251이 응답 필드 제공)

## 오류 제목

- 확장 팝업 시간이 Desktop 타이머보다 0~10초 늦게 보임

## 실행 환경

- macOS 버전: -
- Chrome 버전: -
- Extension 버전: 0.1.0
- Desktop 연결 상태: 연결 (로컬 서버 dev)
- 권한 상태: -

## 재현 방법

1. Desktop에서 집중을 시작한다.
2. 확장 팝업을 열어 Desktop 타이머와 시간을 비교한다.
3. 팝업을 열 때마다 차이가 0~10초 사이에서 달라진다.

## 기대 결과

- Desktop과 팝업의 시간이 같다.

## 실제 결과

- 팝업이 Desktop보다 최대 10초(heartbeat 주기) 늦은 시간을 보여 줬다.

## 오류 메시지

```text
없음 (화면 표시 차이).
```

## 원인 및 해결

- 추정 원인: 없음.
- 실제 원인: `shared/lib/session-model.ts`(수정 전 19줄)가 `GET /sessions/active`의 `accumulatedActiveMs`를 그대로 시작값으로 썼다. 이 값은 서버가 마지막 heartbeat 때 저장한 값이라 heartbeat 주기만큼 늦다. 근거: Issue #255, 커밋 00162ff9의 변경 전 코드.
- 해결 방법: RUNNING이면 `accumulatedActiveMs + (serverNow - accumulatedAt)`부터 센다. 두 시각이 모두 서버 시계라 기기 시계와 상관없다. 필드가 없거나(예전 서버·RUNNING 아님) 읽을 수 없거나 거꾸로면 더하지 않는다. PR #258.
- 변경 파일: `apps/extension/shared/lib/session-model.ts`, `apps/extension/tests/session-model.test.ts` 등 테스트

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다: PR #258 본문에 실제 로컬 서버(dev, #251 포함)로 Desktop 타이머와 팝업 시간이 일치함을 사용자가 확인했다고 기록돼 있다.
- [ ] 새 탭·기존 탭에서 확인했다: 해당 없음.
- [ ] 권한 허용·거부 양쪽을 확인했다: 해당 없음.
- [ ] 제외 도메인을 확인했다: 해당 없음.
- [ ] Desktop 연결 실패를 확인했다: 해당 없음.
- [x] 관련 기능의 회귀가 없다: PR #258 본문 기준 확장 테스트 32개(경과분·멈춤·예전 서버·잘못된 시각·거꾸로 된 시각), `tsc`, eslint 통과. 이번 작성에서 다시 실행하지 않았다.

## 재발 방지 및 남은 작업

- 없음. 예전 서버에서는 필드가 없어 지금까지처럼 최대 10초 늦다.
