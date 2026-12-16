# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: report-pause-record-missing
- 기능명: 집중 리포트 멈춤·자동 멈춤 표시
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-11-30
- 작성자: jae1
- 심각도: 낮음
- 상태: 해결
- 관련 Issue·PR: #411

## 오류 제목

- 집중 리포트의 "멈춤"·"자동 멈춤" 줄이 서버 요약에 값이 없으면 기록이 없는 것처럼 보임

## 실행 환경

- macOS 버전: 26.6.1
- Mac 모델·칩: Apple Silicon
- Electron 버전: ^44.1.0
- Node.js·pnpm: 기록 없음
- 화면 기록 권한: 해당 없음
- 카메라 권한: 해당 없음

## 재현 방법

재현 방법 미확인(커밋에 재현 절차 없음). 근거로 본 조건은 다음과 같다.
1. 멈춤 횟수·시간 필드(`pauseCount`, `totalPausedMs`, `autoPauseCount`)가 null인 회차 요약을 받는다.
2. 직접 멈춤이나 자동 멈춤이 있던 세션의 종료 리포트를 연다.

## 기대 결과

- 실제 멈춘 횟수와 시간이 보인다.

## 실제 결과

- 수정 전 코드는 요약 필드가 null이면 해당 줄 값을 null로 두어 표시하지 않았다.

## 오류 메시지

```text
(없음)
```

## 원인 및 해결

- 추정 원인: 서버 회차 요약이 멈춤 값을 항상 주지는 않았다.
- 실제 원인: `ResultBody`가 요약의 멈춤 필드만 읽었다. 일시정지 목록(`pauses`)에는 데이터가 있어도 쓰지 않았다(커밋 `9e8dbe4c` 변경 전 코드).
- 해결 방법: `pauseRecord`로 일시정지 목록에서 직접 멈춤 횟수·시간(재개 없이 끝난 멈춤은 종료 시각까지)과 자동 멈춤 사유를 계산해, 요약 값이 없을 때 대신 쓴다. 목록도 못 받으면 "기록 없음"으로 둔다.
- 변경 파일: `apps/desktop/electron/shared/report-timeline.ts`, `apps/desktop/features/report/SessionResult.tsx`, `apps/desktop/tests/electron/report-service.test.cjs`

## 확인 결과

- [x] `pauseRecord` 단위 테스트 추가 (`report-service.test.cjs`, 멈춤 2회 103초·자동 멈춤 1회, 빈 목록). 실행 결과 기록은 커밋에 없어 이 문서에서 통과를 단정하지 않는다.
- [ ] 실제 앱에서 확인 (못 함)
- [ ] 권한 허용·거부 양쪽 확인 (해당 없음)

## 재발 방지 및 남은 작업

- 서버가 요약에 멈춤 값을 주기 시작하면 이 대체 계산은 쓰이지 않는다. 두 값이 어긋나는지는 확인하지 않았다.
