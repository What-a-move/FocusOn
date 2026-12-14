# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: 없음
- 오류 식별명: pre-distraction-reminder-preload
- 기능명: settings (pre-distraction reminder)
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-09 (전 기능 코드·계약 점검)
- 작성자: 허재원(Agent 보조)
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: #567

## 오류 제목

- 설정(목표·기록)과 패턴 화면에서 `미리 알림` 스위치를 꺼도 Preload가 `preDistractionReminderEnabled` 필드를 버려 꺼짐이 저장되지 않음.

## 실행 환경

- Desktop `origin/dev` (`116eb737`)
- 관련 화면: `apps/desktop/features/settings/Settings.tsx`, `apps/desktop/features/records/RecordPatterns.tsx`

## 재현 방법

1. 설정 › 목표·기록의 `흐트러지기 3분 전 미리 알림` 또는 집중 기록 › 패턴의 `그 전에 미리 알림` 스위치를 끈다.
2. `settingsApi.saveFocusSettings({ ..., preDistractionReminderEnabled: false })`가 `window.focusOn.settings.saveFocusSettings`를 호출한다.
3. Preload가 IPC로 전달한 객체를 확인한다.

## 기대 결과

- `preDistractionReminderEnabled: false`가 Main(`SettingsService.saveFocusSettings`)과 서버(`PUT /api/v1/users/me/focus-settings`)로 전달되고, 응답에도 `preDistractionReminderEnabled: false`가 반영된다.

## 실제 결과

- Preload가 `preDistractionReminderEnabled`를 제외한 나머지 필드만 `settings:focus-settings:save` 채널로 넘겼다.
- 서버 `UserConfigurationService.java`는 요청에 `preDistractionReminderEnabled`가 `null`이면 기존 DB 값(`true`)을 유지하고, 응답에도 `true`를 돌려주므로 UI 스위치가 곧바로 다시 켜진다.

## 원인 및 해결

- 추정 원인: 없음(코드 전수 대조로 확인).
- 실제 원인: `apps/desktop/electron/preload/index.cts`의 `focusOnApi.settings.saveFocusSettings` 허용 필드 화이트리스트에 `preDistractionReminderEnabled` 전달 코드가 빠져 있었다.
- 해결 방법: `preDistractionReminderEnabled`가 `undefined`가 아닐 때만 IPC payload에 포함하도록 `electron/preload/index.cts`를 수정하고, `dist-electron/preload/index.cjs` 번들을 로드해 전달 여부를 검증하는 회귀 테스트를 추가했다.
- 변경 파일: `apps/desktop/electron/preload/index.cts`, `apps/desktop/tests/electron/preload-settings.test.cjs`

## 확인 결과

- [x] Preload 번들(`dist-electron/preload/index.cjs`) 기준 `preDistractionReminderEnabled` `false` / `true` / 생략 3가지 케이스 테스트 추가
- [ ] 배포 서버 연결 실계정에서 설정·패턴 스위치 토글 후 재조회 확인 (로드맵 7단계 통합 QA 이관)

## 재발 방지 및 남은 작업

- `electron/shared/*-contract.cts`에 입력 필드를 추가·수정할 때는 Preload 화이트리스트(`electron/preload/index.cts`)와 번들 단위 테스트를 함께 확인한다.
