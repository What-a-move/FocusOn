# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 식별명: feedback-class-collision
- 기능명: pick-setup-d
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-07
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #541

## 오류 제목

- 집중 준비의 시작 오류 안내가 한 줄로 눌린다.

## 실행 환경

- macOS arm64. Next.js 개발 서버 + Playwright Chromium, `window.focusOn` 모의 응답.

## 재현 방법

1. 시작 요청이 실패하는 응답으로 `집중 시작하기`를 누른다.

## 기대 결과

- 제목, 설명, 동작이 세로로 놓인다.

## 실제 결과

- 세 요소가 가로로 나란히 눌렸다.

## 원인 및 해결

- 실제 원인: `onboarding-window.css`의 `.feedback { display: flex }`가 새 안내에도 적용됐다.
- 해결 방법: 집중 준비 안에서 `display: block`으로 덮었다.
- 변경 파일: `features/session/session-setup.css`

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다.
- [x] 라이트·다크에서 확인했다.
