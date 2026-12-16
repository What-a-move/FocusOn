# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 학습 정리·AI 요청 제출
- 발생 일시: 2026-11-30 (수정 커밋 dc29d7d9)
- 작성자: Backend
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: Issue #449, PR #451 (선행 #415)

## 오류 제목

- 학습 정리 AI 요청을 제출하는 시점에 필수 동의가 이미 철회됐는지 다시 확인하지 않음

## 실행 환경

- 운영체제: -
- Java: 25
- Spring Boot: 4.1.1
- 데이터베이스: PostgreSQL 17(격리 실행) 및 테스트용 H2
- 실행 프로파일: -
- Client·AI 연결 상태: 합성 AI 응답으로 검증, 실제 AI 연동 -

## API 정보

- Method: -
- Endpoint: -
- 요청 조건: -
- 응답 상태 코드: -

## 재현 방법

재현 방법 미확인. 점유 후 철회, 필수 동의 누락, 철회 후 늦은 결과, 제출 롤백, 잠금 대기 후 lease 갱신 시나리오가 합성 AI 테스트(SessionEndTests 206줄 변경)로 추가되었다.

## 기대 결과

- 근거를 읽은 뒤 제출 직전에 세 필수 동의, 시도 번호, lease를 확인하고, 철회된 시도의 늦은 결과는 저장하지 않는다.

## 실제 결과

- 점유와 제출 사이에 동의가 철회돼도 제출을 막을 확인이 없었다. 또 독립 리뷰에서 사용자 잠금 대기 중 기존 lease가 거의 만료되면 같은 요청을 다른 worker가 다시 제출할 수 있음이 확인되었다.

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: LearningSummaryWorker가 제출 직전 사용자·학습 정리 행 잠금과 동의 확인을 하지 않았고, 제출 후 응답 대기 동안 DB 잠금을 쥘 위험이 있었다.
- 해결 방법: 제출 직전 사용자 → 정리 행 순서로 잠그고 동의·시도 번호·lease를 확인한다. 유효한 lease는 제출 직전에 새 응답 대기 시간으로 갱신한다. 응답 대기 중에는 잠금을 풀고, 제출 transaction이 롤백되면 HTTP 교환 취소를 요청한다(LearningSummaryAiClient.submit/PendingDraft).
- 변경 파일: server/src/main/java/com/capstone/backend/report/service/LearningSummaryWorker.java, LearningSummaryAiClient.java, server/src/main/java/com/capstone/backend/report/persistence/LearningSummaryEntity.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 당시 기록(learning-summary-dispatch-consent-QA.md): 전체 빌드·Checkstyle 통과, H2 592건 중 실패·오류 0건·생략 18건, 격리 PostgreSQL에서 분석·학습 정리 HTTP·세션 종료 132건 통과. 실제 AI 서버와 Desktop 연동은 확인하지 못했다.

## 재발 방지 및 남은 작업

- 롤백 시 HTTP 취소는 최선 노력이며 이미 AI에 도달한 요청의 회수는 할 수 없다. 이 한계는 이미 QA 문서에 적혀 있다.
