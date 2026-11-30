# 기능 계획 — 누적 패턴 API (#420)

## 목표
Desktop #409 집중 기록 패턴 탭에 최근 7·30일 집계를 제공한다.

## 범위
- `GET /api/v1/reports/patterns?days=7|30&timeZone=IANA` (Desktop 전용)
- 종료 회차 수, 요일·시간대별 relatedMs/judgedMs, 현재·이전 기간 첫 이탈 표본
- 제외: 할 일 종류 분류(빈 배열), reminder

## 설계
- 기간: 요청 시간대의 오늘 포함 `days`일 + 앞선 같은 길이. 고정 `studyDate` 기준, ENDED·ABANDONED.
- 회차별 `SessionActivityReader` 투영 → 관련·무관 구간을 현지 칸 경계에서 분할.
- 첫 이탈: 첫 무관 구간 시작까지 활성 경과(멈춤 제외). 무관 없음 null, 분석 없음 생략. 최근 최대 10회.
- 새 파일(PatternController·PatternService·PatternAggregator·PatternResponse)과 조회 쿼리 하나만 추가. DB 변경 없음.

## 완료 조건
- 로컬 Build·Test·Checkstyle, CI PostgreSQL 통과
- 응답·로그에 원문·제목·URL·세션 ID 없음
