# Desktop 회차 리포트 제외 사이트 구간

- 담당: Frontend (`apps/desktop`)
- 우선순위: MVP 기본
- 관련 이슈: [#457](https://github.com/What-a-move/FocusOn/issues/457)
- 작업 브랜치: `codex/457-desktop-report-excluded`
- 선행: BE #446 (`excludedDurationMs`, `activityTimeline`의 `EXCLUDED`)

## 사용자 흐름

1. 집중 리포트의 "이번 시간의 흐름" 막대에 제외 사이트에 머문 구간을 회색으로 보여 준다.
2. 범례에 "제외 사이트" 시간을 더하고, 분석 안 됨에서 그 시간을 뺀다.

## 데이터와 예외

- `excludedDurationMs`가 없으면(구버전 서버) 제외 칸을 숨기고 기존 계산을 유지한다.
- 목표 활동 비율은 지금처럼 목표 활동과 다른 활동만으로 계산한다.

## 완료 조건

- 타임라인 파서·시간축·흐름 계산 자동 테스트
- BE #446 배포 후 실계정 QA
