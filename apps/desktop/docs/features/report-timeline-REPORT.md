# Desktop 집중 흐름 타임라인 결과

- [기획](report-timeline-PLAN.md) · [이슈 #402](https://github.com/What-a-move/FocusOn/issues/402) · 선행 [#401](https://github.com/What-a-move/FocusOn/pull/401)

## 구현

- 확정된 시간 구간과 일시정지 정보를 받으면 경과 집중 시간 순서대로 목표 활동·다른 활동·판단 보류·분석 안 됨을 표시한다.
- 멈춘 시간은 막대의 폭에서 제외한다. 멈춤과 미분석 구간은 최장 연속 집중을 끊는다.
- 세부 시간과 판정은 `시간대별 기록`에서 읽을 수 있다. 확정 구간 누락·검증 실패·일시정지 조회 실패에는 기존 리포트와 기존 다시 시도를 사용한다.

## 확인

- Electron 테스트 222개, Next 프로덕션 빌드, 변경 파일 린트 통과.
- 모의 IPC로 시간순 색 띠, 최장 연속 집중, 키보드로 기록 펼치기, 구버전 요약, 일시정지 조회 실패 및 재시도, 800×600 고정 홈 버튼을 확인했다.
- 서버에는 `GET /api/v1/sessions/{id}/summary`의 `activityTimeline`을 제안했다. 현재 공개 분석 이력의 관측 시각만으로 구간 길이를 계산하지 않는다. 실제 회차 QA는 연동 후 함께 진행한다.

![집중 흐름 타임라인](screenshots/report-timeline.png)
