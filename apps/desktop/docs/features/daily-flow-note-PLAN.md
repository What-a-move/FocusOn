# Desktop 일간 흐름과 학습 노트 개선

- 담당 Desktop Frontend · MVP 기본
- 설계 [Notion 집중 리포트](https://app.notion.com/p/3de0b6e5e64c808683b0e9a4a79fccca) · FocusOn-design/records.html · notes.html
- [이슈 #410](https://github.com/What-a-move/FocusOn/issues/410) · `codex/410-desktop-daily-note` · 선행 #409

## 동작

- 집중 기록의 날짜별 요약 아래에 하루 활동 흐름을 표시한다. 서버가 일간 분류 합계를 내려줄 때만 렌더링하고, 자료가 누락되거나 잘못되어도 기존 시간과 회차를 표시한다.
- 학습 노트 목록에서 연 노트는 목록으로, 리포트에서 연 노트는 해당 리포트로 돌아간다. 같은 주소 경로의 다른 회차로 이동해도 해당 노트를 불러온다.
- 노트 카드에는 대표 할 일과 나머지 개수를 표시한다. 복사 결과를 키보드·보조기술 사용자에게 알려 준다.

## 데이터

- 기존 `GET /api/v1/reports/daily`의 선택 `relatedDurationMs`, `unrelatedDurationMs`, `uncertainDurationMs`를 제안한다. 서버가 studyDate 기준 종료 회차, 일시정지 제외 기준으로 계산한다. 분류 합계는 totalActiveMs를 넘지 않으며 남은 시간은 분석 안 됨으로 보여 준다.
- 기존 `GET /api/v1/learning-summaries` 항목의 선택 `goalCount`를 제안한다. 대표 목표는 기존 `goalSnapshot`을 쓰고 다른 제목은 요청하지 않는다. `goalCount`가 2–3이면 `goalSnapshot`은 다른 할 일 수가 합성되지 않은 대표 제목이어야 한다.
- 서버와 AI 구현은 변경하지 않는다. 노트 복사는 기존 클립보드만 사용한다.

## 완료 조건

- 정상 합계, 구형·잘못된 집계, 날짜 변경, 회차 목록과 진행 중 카드 보존을 확인한다.
- 노트 목록/상세/리포트 간 이동, 다중 목표, 복사 결과를 확인한다. 실제 계정 QA는 모아서 진행한다.
