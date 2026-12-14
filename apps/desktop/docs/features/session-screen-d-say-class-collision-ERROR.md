# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 식별명: say-class-collision
- 기능명: session-screen-d
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-07
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #542

## 오류 제목

- 집중 화면의 말풍선 줄 배치가 어긋난다.

## 실행 환경

- macOS arm64. Next.js 개발 서버 + Playwright Chromium, `window.focusOn` 모의 응답.

## 재현 방법

1. 안내 말풍선이 뜨는 상태(멈춤 등)의 집중 화면을 연다.

## 기대 결과

- 말풍선과 버튼이 한 줄에 놓인다.

## 실제 결과

- 다른 화면용 말풍선 스타일이 섞여 배치가 어긋났다.

## 원인 및 해결

- 실제 원인: `d-flow.css`의 `.say`와 집중 화면의 `.say` 줄이 같은 이름이었다.
- 해결 방법: 집중 화면의 줄을 `.say-row`로 바꿨다.
- 변경 파일: `features/session/FocusSession.tsx`, `focus-session.css`

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다.
- [x] 라이트·다크에서 확인했다.
