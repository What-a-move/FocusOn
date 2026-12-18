# 목표 도달 뒤 대기 구간 기획서

- 관련 Issue: #477 (관련 #460, #467)
- Branch: `feat/477-server-target-wait`
- 작성일: 2026-11-30

## 목적
목표 시간에 닿은 뒤 연장·종료까지의 대기는 활동 시간이 아닌데 서버에 구간이 없어, 대기 중 이어진 판정이 합계에 들어가고 Desktop이 흐름을 시간순으로 그리지 못한다.

## 설계
- 저장: `session_target_waits(session_id, started_at, ended_at)` (V41).
- 시점: `AWAITING_END_CONFIRMATION`에서 연장하거나 종료할 때. 시작 = 마지막 재개 시각 + 이번 실행 구간의 확정 활동 시간(요청 시각을 넘지 않음).
- 집계: `SessionActivityReader.pauses`가 일시정지와 합쳐 돌려주어 요약·일간·패턴·알림 복귀 계산에 같이 적용.
- 응답: 회차 요약 `waitingIntervals`(항상 배열). `/pauses`는 바꾸지 않음.

## 범위 밖
Desktop 타임라인 반영, 과거 회차 보정.

## 완료 조건
- [x] 연장·종료에서 구간 저장, 요약 응답, 일시정지 목록 불변
- [x] H2 전체 603개(실패 0, 건너뜀 18)와 Checkstyle
- [ ] PostgreSQL 마이그레이션·테스트(CI에서 확인)
