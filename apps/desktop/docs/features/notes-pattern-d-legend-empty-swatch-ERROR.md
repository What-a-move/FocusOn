# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 식별명: legend-empty-swatch
- 기능명: notes-pattern-d
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-07
- 심각도: 낮음
- 상태: 해결
- 관련 Issue·PR: #538

## 오류 제목

- 패턴 범례의 "기록 없음" 칸이 빈 칸이 아니라 색칠된 칸으로 보인다.

## 실행 환경

- macOS 26.6.1, arm64. Next.js 개발 서버 + Playwright Chromium, `window.focusOn` 모의 응답.

## 재현 방법

1. 집중 기록의 패턴 탭을 연다.
2. 표 아래 범례의 "기록 없음" 칸을 표의 빈 칸과 비교한다.

## 기대 결과

- 표의 빈 칸과 같은 모양이다.

## 실제 결과

- "흐트러짐" 색과 같은 색으로 칠해져 보인다.

## 원인 및 해결

- 실제 원인: `.fo-pattern-scale i`(0,1,1)가 `.fo-pattern-none`(0,1,0)보다 우선순위가 높아 배경색을 덮었다.
- 해결 방법: 선택자를 `.fo-pattern-scale i.fo-pattern-none`으로 바꾸고 범례 색 규칙 아래에 뒀다.
- 변경 파일: `features/records/record-patterns.css`

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다.
- [x] 라이트·다크에서 확인했다.
