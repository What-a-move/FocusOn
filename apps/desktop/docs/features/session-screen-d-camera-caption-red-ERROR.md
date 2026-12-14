# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 식별명: camera-caption-red
- 기능명: session-screen-d
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-07
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #542

## 오류 제목

- 카메라 멈춤 안내에서 타이머 아래 글이 빨간색이다.

## 실행 환경

- macOS arm64. Next.js 개발 서버 + Playwright Chromium, `window.focusOn` 모의 응답.

## 재현 방법

1. `notice: CAMERA_OFF` 상태의 집중 화면을 연다.

## 기대 결과

- 집중은 계속되므로 아래 글은 기본색이다.

## 실제 결과

- 빨간색으로 보였다.

## 원인 및 해결

- 실제 원인: 말풍선의 `error` 값을 타이머 아래 글 색에도 같이 썼다.
- 해결 방법: 자동 멈춤과 종료 실패일 때만 빨간색으로 바꿨다.
- 변경 파일: `features/session/FocusSession.tsx`

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다.
- [x] 라이트·다크에서 확인했다.
