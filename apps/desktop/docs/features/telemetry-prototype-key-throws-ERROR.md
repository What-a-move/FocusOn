# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: telemetry-prototype-key-throws
- 기능명: 사용 통계 전송(Telemetry) 속성 검사
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-17
- 작성자: jae1
- 심각도: 낮음
- 상태: 해결 (PR #623 병합, 병합 커밋 e7025b03)
- 관련 Issue·PR: #614, #623

## 오류 제목

- 사용 통계 속성 키가 `__proto__`·`constructor`·`toString` 같은 프로토타입 이름이면 `cleanTelemetryProps`가 예외를 던짐

## 실행 환경

- macOS 버전: -
- Mac 모델·칩: -
- Electron 버전: ^44.1.0
- Node.js·pnpm: -
- 화면 기록 권한: 해당 없음
- 카메라 권한: 해당 없음

## 재현 방법

1. 로컬 스텁으로 `cleanTelemetryProps('login_done', JSON.parse('{"constructor":"x"}'))`를 호출한다.
2. `constructor`·`toString`·`__proto__` 각각 같은 방식으로 호출한다.

앱 화면에서 이 값을 보내는 경로는 확인하지 못했다(재현은 스텁 호출만).

## 기대 결과

- 허용 목록에 없는 키로 보고 제거한다. 예외를 던지지 않는다.

## 실제 결과

- `VALID[kind] is not a function` 예외가 났다.

## 오류 메시지

```text
VALID[kind] is not a function
```

## 원인 및 해결

- 추정 원인: 없음.
- 실제 원인: 허용 키 종류를 `spec[key]`로 조회해, 허용 키가 아닌 프로토타입 이름이 객체의 상속 값(함수·객체)을 반환했다. 이 값이 `!kind` 검사를 통과해 `VALID[kind](value)`가 함수가 아닌 값을 호출했다.
- 발견: 로컬 스텁 검증.
- 해결 방법: `Object.hasOwn(spec, key)`가 아니면 건너뛴다. `telemetry:track` IPC 핸들러에도 try/catch를 두어 예외가 Main의 처리 안 된 예외가 되지 않게 했다(로그·내용 없음).
- 변경 파일: `apps/desktop/electron/shared/telemetry-contract.cts`, `apps/desktop/electron/main/telemetry-ipc.cts`, `apps/desktop/tests/electron/telemetry.test.cjs`

## 확인 결과

- [x] 재현 테스트 추가: 세 키가 던지지 않고 허용 키만 남음 (PR #623 본문)
- [x] eslint, tsc, `pnpm test:electron`(308 통과), `tests/renderer`(35 통과) (PR #623 본문)
- [ ] 실제 Electron 앱에서 확인 (못 함)
- [ ] 권한 허용·거부 양쪽 확인 (해당 없음)

## 재발 방지 및 남은 작업

- `tests/electron/telemetry.test.cjs`에 프로토타입 이름 키 테스트를 추가했다.
