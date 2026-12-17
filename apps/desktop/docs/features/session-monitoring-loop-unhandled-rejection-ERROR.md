# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 식별명: session-monitoring-loop-unhandled-rejection
- 기능명: 세션 감시 루프
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-17
- 작성자: jae1
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #635

## 오류 제목

- 세션 감시 루프의 비동기 처리 중 예외가 잡히지 않은 거부로 번짐

## 재현 방법

1. `tests/electron/session-monitoring-loop.test.cjs`의 "관측 처리 중 예외가 나도 잡히지 않은 거부로 번지지 않고 다음 틱에서 계속한다"를 수정 전 코드에 적용한다.
2. RUNNING 세션에서 도우미 응답을 처리하다 `observer.observe`가 예외를 던지게 한다.
3. `pnpm test:electron`을 실행한다.

실제 앱에서 이 예외가 난 사례는 확인하지 못했다.

## 기대 결과

- 예외가 루프 안에서 끝나고 다음 틱이 계속된다.

## 실제 결과

- 수정 전에는 `.then` 안의 예외가 `.finally` 뒤로 그대로 전달돼 `unhandledRejection`이 발생했다(테스트 실패로 확인).

## 오류 메시지

```text
-
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: `session-monitoring-loop.cts`의 관측(도우미 `frontmost`)·카메라·생존 신호 Promise 체인이 `.finally`로만 끝나 `.catch`가 없었다. `.finally`는 거부를 삼키지 않는다. Main에는 `unhandledRejection` 처리기도 없었다.
- 해결 방법: 세 체인에 `.catch(loopFailed)`를 붙여 WARN `LOCAL_APP_ERROR`(component `session-loop`)만 남긴다. 별도로 `main-error-guard.cts`가 남은 잡히지 않은 예외·거부를 코드만 기록한다.
- 변경 파일: `electron/main/session-monitoring-loop.cts`, `electron/main/main-error-guard.cts`, `electron/main/index.cts`

## 확인 결과

- [x] 수정 전 테스트가 실패하고(unhandledRejection) 수정 후 통과한다(`pnpm test:electron`).
- [ ] 권한 허용·거부 양쪽을 확인했다. 못 함
- [ ] 앱 재실행 후 정상 동작한다. 못 함(앱을 띄워 확인하지 않음)
- [x] 관련 기능의 회귀가 없다(`pnpm test:electron` 전체 통과).

## 재발 방지 및 남은 작업

- 추가 테스트: `session-monitoring-loop.test.cjs`, `main-error-guard.test.cjs`
