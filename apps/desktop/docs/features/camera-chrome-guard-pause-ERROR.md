# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: CAMERA-02
- 오류 식별명: camera-chrome-guard-pause
- 기능명: Desktop 카메라 분석(휴대폰·고개 돌림 감지)
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-11-30 00:35 (#399 QA 중 발견)
- 작성자: jae1
- 심각도: 보통
- 상태: 해결(실제 앱 재확인 전)
- 관련 Issue·PR: #435 (원인 변경 #399)

## 오류 제목

- Chrome으로 전환하면 확장 판정 전까지 카메라가 꺼져 휴대폰 이탈 누적이 지워짐

## 실행 환경

- macOS 버전: Darwin 25.6.0 (Apple Silicon)
- 앱: QA 빌드 `FocusOn-QA-399-0cbc560`, 로컬 서버(dev `b5cf7e4`)
- 카메라 권한: 허용, 세션 카메라 분석 켬

## 재현 방법

1. 카메라 분석을 켜고 집중을 시작한다.
2. 다른 앱에서 고개를 돌린 상태로 Chrome으로 전환하거나, Chrome에서 탭을 15초 안에 바꾼다.

## 기대 결과

- 보호 화면이 아니면 카메라는 계속 켜져 있고 이탈 누적이 이어진다.

## 실제 결과

- Desktop 로그 `camera`: 00:35:07 Chrome 전환 → 00:35:08 `CAMERA_AWAY_CANDIDATE` → `CAMERA_PAUSED`. 이후 `CAMERA_STARTING`부터 다시 센다.

## 오류 메시지

```text
화면 오류 메시지 없음. 로그 `state.transition`(component camera, to CAMERA_PAUSED)만 남음.
```

## 원인 및 해결

- 추정 원인: 카메라 판정 흔들림(#432)이 전부라고 봤다.
- 실제 원인: #399의 `chromeCameraReady`가 Chrome 보호 상태를 `CLEAR`·`EXCLUDED_SITE`일 때만 허용했다. 탭마다 확장 판정 전(약 15초) 상태는 `null`이라 보호 화면처럼 카메라를 끄고 누적을 지웠다.
- 해결 방법: Chrome이 맨 앞이면 보호 상태가 `PRIVACY_BLOCKED`로 확정됐을 때만 카메라를 끈다.
- 변경 파일: `electron/main/index.cts`, `docs/features/camera-analysis-PLAN.md`

## 확인 결과

- [x] 관련 기능의 회귀가 없다. (Desktop 테스트 225개 통과)
- [ ] 권한 허용·거부 양쪽을 확인했다. (해당 없음)
- [ ] 실제 앱에서 Chrome 탭 전환 직후 카메라 유지 확인. (QA 빌드로 확인 예정)

## 재발 방지 및 남은 작업

- 보호 상태 `null`은 "모름"이지 "보호 화면"이 아니다. 화면을 막는 조건은 확정된 보호 상태로만 건다.
- `chromeCameraReady`는 `index.cts` 안의 한 줄 조건이라 단위 테스트가 없다. 카메라 켜기 조건을 함수로 뺄 때 테스트를 붙인다.
