# Desktop 시안용 응답 필드 추가 결과

## 기본 정보

- 작성일: 2026-12-07
- 관련 기획서: [design-response-fields-PLAN.md](design-response-fields-PLAN.md)
- 관련 Issue: #545
- Branch: `feat/545-server-design-fields`

## 구현 결과

- 할 일 응답 `createdAt`, 회차 요약 `privacyBlockedDurationMs`, 누적 패턴 `firstOffTaskHistogram`을 추가했다.
- DB·권한·오류 코드 변경은 없다. `activityTimeline`과 기존 첫 이탈 배열은 그대로다.
- 기획과 달라진 내용은 없다.

## 테스트

- `./gradlew build`(H2) 627건, 실패 0건, 건너뜀 18건. 건너뛴 PostgreSQL 전용 검사는 CI에서 실행한다.
- 보호 시간 합계와 타임라인 제외, 분석 기록 없는 회차의 생략, 분포의 반올림·정렬·10회 초과 집계, 생성·재전송·목록의 `createdAt`을 확인했다.

## 제한사항

- 배포 서버와 Desktop 화면 연동은 확인하지 않았다. 화면 적용은 FE 범위다.
- 오류 기록 문서는 만들지 않았다(개발 중 오류 없음).
