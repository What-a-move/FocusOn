# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 식별명: stepper-class-collision
- 기능명: pick-setup-d
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-07
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #541

## 오류 제목

- 집중 시간 직접 입력의 −/+ 버튼 모양이 깨진다.

## 실행 환경

- macOS arm64. Next.js 개발 서버 + Playwright Chromium, `window.focusOn` 모의 응답.

## 재현 방법

1. 집중 준비에서 `직접 입력`을 고른다.

## 기대 결과

- −/+ 버튼이 입력 칸 옆에 작게 놓인다.

## 실제 결과

- 버튼이 격자 모양으로 늘어졌다.

## 원인 및 해결

- 실제 원인: 새로 붙인 클래스 `.step`이 `onboarding-window.css`의 단계 레이아웃 `.step`과 겹쳤다.
- 해결 방법: 클래스를 `.stepper`로 바꿨다.
- 변경 파일: `features/session/SessionSetup.tsx`, `session-setup.css`

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다.
- [x] 라이트·다크에서 확인했다.
