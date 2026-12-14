# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: 없음
- 오류 식별명: macos-notification-gc-click-drop
- 기능명: reminder / intervention notification
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-09 (전 기능 코드·계약 점검)
- 작성자: 허재원(Agent 보조)
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #567

## 오류 제목

- 미리 알림(`PreDistractionReminder`)과 할 일 추가 알림(`notifyIntervention`)의 macOS `Notification` 인스턴스가 참조 유지 없이 버려져 클릭 이벤트 유실 위험 및 수신 파일 선기록 문제가 있음.

## 실행 환경

- Desktop `origin/dev` (`116eb737`)
- macOS Electron `Notification` API (`apps/desktop/electron/main/index.cts`)

## 재현 방법

1. 집중 중 미리 알림 또는 `GOAL_ADD` macOS 알림이 뜬 뒤 GC가 발생한다.
2. 사용자가 알림 배너를 클릭한다.
3. 또한 미리 알림 환경에서 알림 표시가 실패하더라도 `pre-distraction-reminder.txt`가 먼저 기록돼 재시도되지 않는다.

## 기대 결과

- 알림이 닫히거나 눌리거나 실패할 때까지 `Notification` 참조를 유지하고, 실패 시 `LOCAL_NOTIFICATION_BLOCKED` 경고를 남긴다. 미리 알림 영수증 파일은 `showRetainedNotification`이 `true`를 반환한 뒤에만 기록한다.

## 실제 결과

- `session-target-notification.cts`와 달리 `index.cts`의 `reminder.deliver`·`notifyIntervention`은 지역 변수 `notification`을 보관하지 않고, `failed` 리스너가 없으며, `reminderReceipt`를 `show()` 전에 먼저 썼다.

## 원인 및 해결

- 추정 원인: 없음.
- 실제 원인: `new Notification(...)` 호출부에 참조 보관 및 실패 핸들링 공통 함수가 없었다.
- 해결 방법:
  - `electron/main/retained-notification.cts` (`showRetainedNotification`)를 추가해 `Set<Notification>`으로 참조를 유지하고 `click`·`close`·`failed` 또는 `show()` 예외 시 해제하도록 통일했다.
  - `index.cts`의 `reminder.deliver`와 `notifyIntervention`을 이 헬퍼로 교체하고, `reminderReceipt` 기록을 알림 표시 성공 뒤로 옮겼다.
- 변경 파일: `apps/desktop/electron/main/retained-notification.cts`, `apps/desktop/electron/main/index.cts`, `apps/desktop/tests/electron/retained-notification.test.cjs`

## 확인 결과

- [x] `retained-notification.test.cjs`에서 표시 중 참조 유지(1건) 및 `click`/`close`/`failed`/`show()` 예외 후 해제(0건), 미지원 환경 `false` 반환 검증
- [ ] 서명된 macOS 앱에서 미리 알림 배너 클릭 시 집중 화면 포커스 동작 확인 (로드맵 7단계 통합 QA 이관)

## 재발 방지 및 남은 작업

- `electron/main`에서 macOS 알림 클릭을 처리하는 모든 코드는 반드시 `Notification` 인스턴스 참조를 이벤트 완료 시점까지 유지한다.
