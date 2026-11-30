# 종료 후 학습 근거 전경 검증 QA

- 이슈 [#440](https://github.com/What-a-move/FocusOn/issues/440), [기획서](learning-evidence-ending-foreground-PLAN.md), [코드 리뷰](learning-evidence-ending-foreground-code-review.md).
- 로컬 전체 Gradle 빌드와 Checkstyle 통과. 테스트 588건 중 실패·오류 0건, 생략 18건.
- 격리 PostgreSQL 17에서 Flyway 적용 및 스키마 검증 후 분석·개입·학습 근거 123건 전부 통과.

## 검증한 항목

- 같은 Extension의 전경 교체, Desktop 전환, 관측 중지 시 이전 학습 근거가 저장되지 않는다.
- 기존 전경 없는 요청도 현재 실행 구간의 관측 중지를 우회하지 못한다.
- 같은 전경을 유지했으면 종료 후 입력 마감 전 근거가 Worker에 들어간다. 전경 lease 만료와 노트 입력 마감은 독립이다.
- 재개 후 새 전경을 등록하지 않은 호환 요청은 이전 실행 구간의 전경에 의해 차단되지 않는다.
- 해당 종료 후 분석 API 결과는 기존 `UNCERTAIN`이며 내부 근거를 공개하지 않는다.

실제 AI와 Desktop 연동 QA는 별도다. 새 스키마와 클라이언트 계약 변경은 없다.
