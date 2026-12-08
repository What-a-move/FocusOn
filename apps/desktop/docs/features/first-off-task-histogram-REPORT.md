# 패턴 기간 전체 첫 이탈 분포 결과

- Desktop · 2026-12-08 · [이슈 #561](https://github.com/What-a-move/FocusOn/issues/561) · [기획](first-off-task-histogram-PLAN.md)
- 브랜치 `codex/561-first-off-task-histogram`

## 구현 결과

- `report-patterns.cts`는 서버 [#546](https://github.com/What-a-move/FocusOn/pull/546)의 선택 필드 `firstOffTaskHistogram`만 추가로 읽는다. 중복 분, 음수·소수, 0건, 회차 수 초과를 거부하고, 빈 배열은 기록 없음으로 전달한다.
- `RecordPatterns.tsx`는 7일·30일의 전체 집계로 막대를 그리고 필드 누락·오형식이면 기존 최근 10회 배열을 사용한다. 기존 중앙값·이전 기간 비교와 미리 알림 표시는 유지한다.
- 명세의 다른 응답 필드와 서버·AI 코드는 이 이슈의 변경에 포함되지 않는다.

## 검증

- 타입 검사와 빌드 통과, Electron 266개 통과, 린트 오류 0개(기존 이미지 경고 2개).
- 실제 Main 파서를 통과한 모의 응답으로 전체·누락·오형식·빈 배열과 7일·30일을 확인했다. 1280×800·1000×700, 라이트·다크에서 20장을 캡처했고 페이지 스크롤이 없다.

## 다음 작업

- 디자인 확인 뒤 PR을 만든다. 서버 #546과 설치 앱의 실제 응답은 통합 QA에서 확인한다.
