# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: chrome-title-change-context-reset
- 기능명: 화면 분석 전경 context
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop(macOS)
- 발생 일시: 확인 못 함
- 작성자: Claude Code
- 심각도: 높음
- 상태: 해결(실기기 확인 못 함)
- 관련 Issue·PR: #699

## 오류 제목

- Chrome 창 제목이 바뀌면 context가 교체되어 딴짓 시간이 초기화된다.

## 실행 환경

- macOS 버전: 확인 못 함
- Mac 모델·칩: 확인 못 함
- Electron 버전: 확인 못 함
- Node.js·pnpm: 확인 못 함
- 화면 기록 권한: 확인 못 함
- 카메라 권한: 확인 못 함

## 재현 방법

1. 집중을 시작하고 Chrome에서 관련 없는 영상을 본다.
2. 같은 창에서 제목만 바뀌거나 다음 쇼츠로 넘긴다.
3. 30초 뒤에도 알림이 오는지 본다.

## 기대 결과

- 같은 창이면 context가 유지되고 딴짓 시간이 이어진다.

## 실제 결과

- 제목이 바뀔 때마다 새 `observationContextId`가 등록된다(코드 확인). 알림이 오지 않는 것은 서버가 에피소드를 끊기 때문으로 추정한다.

## 오류 메시지

```text
없음
```

## 원인 및 해결

- 추정 원인: context 교체로 서버가 에피소드와 대기 알림을 끊는다.
- 실제 원인: `session-monitoring-loop.cts`의 Chrome 전경 키가 `windowTitle`이었다.
- 해결 방법: 전경 키를 `windowId`로 바꾸고, 보호 상태는 Extension 즉시 가드와 1.5초 간격 `chromeGuard` 조회로 반영한다.
- 변경 파일: `apps/desktop/electron/main/session-monitoring-loop.cts`, `apps/desktop/electron/main/observation-context.cts`, `apps/extension/extension/background/tab-analyzer.ts`

## 확인 결과

- [ ] 같은 방법으로 재현되지 않는다. — 못 함(자동 테스트만 통과)
- [ ] 권한 허용·거부 양쪽을 확인했다. — 못 함
- [ ] 앱 재실행 후 정상 동작한다. — 못 함
- [ ] 관련 기능의 회귀가 없다. — 못 함(실기기)

## 재발 방지 및 남은 작업

- `session-monitoring-loop.test.cjs`에 windowId 기준 전경 키 회귀 테스트를 추가했다.
- 남은 작업: 실기기에서 제목 변경·쇼츠 넘기기·보호 탭 전환 확인.
