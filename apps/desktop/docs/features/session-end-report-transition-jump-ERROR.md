# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: session-end-report-transition-jump
- 기능명: 집중 리포트
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-22
- 작성자: Claude
- 심각도: 낮음
- 상태: 수정함, 실기기 확인 전
- 관련 Issue·PR: #699

## 오류 제목

집중이 끝나고 리포트가 뜰 때 화면이 여러 번 갈아 끼워진다

## 실행 환경

- macOS 버전: -
- Mac 모델·칩: -
- Electron 버전: -
- Node.js·pnpm: -
- 화면 기록 권한: -
- 카메라 권한: -

## 재현 방법

1. 집중을 시작하고 끝낸다.
2. 리포트가 뜰 때까지 화면을 본다.

## 기대 결과

- 집중 화면에서 리포트까지 한 화면처럼 이어진다.

## 실제 결과

- 빈 화면이 두 번 나오고, 늦으면 스켈레톤이 떴다가 리포트로 바뀐 뒤 흐름 띠가 따로 뜬다.

## 오류 메시지

-

## 원인 및 해결

- 추정 원인: -
- 실제 원인: 종료 상태의 `FocusSession`과 진입 경로를 읽기 전의 `SessionResult`가 각각 빈 `<main>`을 그렸고, 일시정지 목록은 요약을 받은 뒤에야 조회했다.
- 해결 방법: 두 화면이 같은 `ReportBridge`(포키와 말풍선)를 그리고, 요약과 일시정지를 함께 조회해 준비되면 연다. 최소 0.7초, 흐름이 2.5초를 넘기면 요약부터 연다. 오류는 바로 보인다.
- 변경 파일: `shared/ui/ReportBridge.tsx`, `features/report/SessionResult.tsx`, `features/report/report-reveal.ts`, `features/session/FocusSession.tsx`, `app/session-result/page.tsx`, `shared/styles/session-result.css`

## 확인 결과

- [x] `test:renderer`, `tsc --noEmit`, `lint` 통과.
- [ ] 같은 방법으로 재현되지 않는다: 못 함(QA 앱에서 확인 예정)
- [ ] 권한 허용·거부 양쪽: 해당 없음
- [ ] 앱 재실행 후 확인: 못 함

## 재발 방지 및 남은 작업

- `report-reveal.test.ts`에 여는 조건 테스트를 추가했다. 화면 전환 자체는 자동으로 확인하지 않는다.
