# Desktop 목표 시간 완료 알림 결과

- 기능: 집중 목표 시간 완료 알림
- 담당: Desktop / 작성일: 2026-11-30
- Issue: #503 / 기획: [session-completion-notification-PLAN.md](session-completion-notification-PLAN.md)
- Branch: `codex/503-session-completion-notice`

## 구현 결과

- 목표 시간에 도달할 때 macOS 알림과 소리를 한 번 요청한다. 연장해 다시 도달하면 다시 알린다.
- 알림을 누르면 해당 세션의 집중 화면을 열고, 알림 전송 실패가 타이머를 멈추지 않는다.
- 알림에는 고정 문구만 쓰며 서버 API와 기존 세션 종료 상태는 바꾸지 않는다.

## 변경 파일

- `electron/main/session-runtime.cts`, `index.cts`: 목표 도달 신호와 집중 화면 연결
- `electron/main/session-target-notification.cts`: macOS 알림과 실패 처리
- `tests/electron/session-runtime.test.cjs`, `session-target-notification.test.cjs`: 목표 도달·연장·중복·전송 실패 테스트

## 테스트와 남은 확인

- Electron 테스트 256개 통과, Electron과 화면 TypeScript 검사 통과, 린트 오류 0개(기존 경고 2개).
- 알림 표시·소리·클릭은 모의 객체로 검증했다. 서명된 패키지 앱의 실제 macOS 알림, 소리, 거부 설정 및 클릭은 아직 확인하지 않았다.
- macOS 알림 설정·집중 모드·음량에 따라 표시 또는 소리가 제한될 수 있다.
- UI·화면 캡처·카메라·서버 계약 변경 없음. 기존 문서 CONTEXT와 NEXT_TASK 갱신.

## 추가 수정 (2026-12-05)
- 알림 객체를 닫히거나 눌릴 때까지 붙잡아 둔다. GC되면 macOS에서 알림 클릭으로 집중 화면이 열리지 않을 수 있다.
- 최신 dev(시연 기능 삭제 #522 포함)와 병합했다. Electron 테스트 262개 통과.
