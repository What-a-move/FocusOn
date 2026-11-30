# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: CAMERA-01
- 오류 식별명: camera-away-grace-reset
- 기능명: Desktop 카메라 분석(자리 비움·고개 돌림 감지)
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-11-30 00:33 (#399 QA 중 발견)
- 작성자: jae1
- 심각도: 보통
- 상태: 해결(실제 앱 재확인 전)
- 관련 Issue·PR: #432 (발견 #399)

## 오류 제목

- 휴대폰을 2분 봐도 카메라 판정이 잠깐 흔들리면 누적이 지워져 포키가 뜨지 않음

## 실행 환경

- macOS 버전: Darwin 25.6.0 (Apple Silicon)
- 앱: QA 빌드 `FocusOn-QA-399-0cbc560`, 로컬 서버(dev `b5cf7e4`)
- 카메라 권한: 허용, 세션 카메라 분석 켬
- 재현 방식: 집중 중 고개를 돌려 휴대폰을 약 2분 봄. 얼굴·시선 원값은 기록하지 않는다.

## 재현 방법

1. 카메라 분석을 켜고 집중을 시작한다.
2. 고개를 숙이거나 돌려 휴대폰을 2분 동안 본다.

## 기대 결과

- 고개 돌림이 90초 이어지면 포키가 뜬다.

## 실제 결과

- Desktop 로그 `camera` 상태: 00:33:04 `CAMERA_AWAY_CANDIDATE` → 00:34:04 `CAMERA_ALERT_CANDIDATE` → 00:34:30 `CAMERA_ATTENTION`(86초째, 확정 4초 전) → 이후 2~8초마다 AWAY_CANDIDATE와 ATTENTION을 오감. 포키 없음.

## 오류 메시지

```text
화면 오류 메시지 없음. 로그 `state.transition`(component camera)만 남고 `notify.fire`(CAMERA_AWAY)가 없음.
```

## 원인 및 해결

- 추정 원인: #399에서 바뀐 맨 앞 앱·Chrome 처리 때문에 알림이 막혔다고 봤다.
- 실제 원인: `CameraMonitor`가 2초 판정 중 AWAY가 아닌 결과(SCREEN·LOW·UNUSABLE·UNKNOWN)가 한 번만 나와도 이탈 누적을 0으로 지웠다. 휴대폰을 보면 고개 각도가 25도 기준 근처를 오가서 판정이 자주 흔들린다.
- 해결 방법: 마지막 AWAY 뒤 6초(`AWAY_GRACE_MS`) 안의 흔들림은 누적과 상태를 그대로 두고, 6초를 넘게 이어질 때만 지운다. 켜는 중·카메라 실패·화면 판정 RELATED·카메라 끔은 지금처럼 바로 지운다.
- 변경 파일: `electron/main/camera-monitor.cts`, `tests/electron/camera-monitor.test.cjs`

## 확인 결과

- [x] 단위 테스트: 6초 안 흔들림 뒤 90초 알림, 6초를 넘는 SCREEN·LOW·UNUSABLE은 초기화, 켜는 중·실패는 즉시 초기화.
- [ ] 권한 허용·거부 양쪽을 확인했다. (해당 없음)
- [ ] 실제 앱에서 휴대폰 2분 확인. (QA 빌드로 확인 예정)
- [x] 관련 기능의 회귀가 없다. (Desktop 테스트 221개 통과)

## 재발 방지 및 남은 작업

- #399의 `chromeCameraReady`로 Chrome이 맨 앞이고 확장 판정 전(약 15초)이면 카메라가 꺼지고 누적이 지워진다. 탭을 자주 바꾸면 여전히 감지가 끊길 수 있어 #399 리뷰에서 함께 확인한다.
- 6초 값과 고개 각도 기준(`HEAD_AWAY_RAD`)은 사용자 테스트로 조정한다.
