# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 학습 정리 생성 worker
- 발생 일시: 2026-11-21 (수정 커밋 165a85f1)
- 작성자: Backend
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: Issue #288, PR #292

## 오류 제목

- 한 번 훑는 동안 모든 작업이 시작 시각 하나를 써서 뒤 작업이 이미 끝난 lease를 받고 재시도 간격이 짧아짐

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

재현 방법 미확인. 수정 커밋에 SessionEndTests 76줄이 추가되었다. 앞선 AI 호출이 길어지는 상황을 시계 주입으로 재현하는 테스트로 보인다(테스트 이름은 확인하지 못함).

## 기대 결과

- 점유·실패·저장 시각은 실제로 일어난 시각을 기준으로 계산한다.

## 실제 결과

- 앞선 AI 호출이 길어지면 뒤 작업은 점유 순간 이미 끝난 lease를 받았고, 재시도 간격도 실패 시각이 아닌 시작 시각부터 세어 짧아졌다.

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: LearningSummaryWorker가 배치 시작 시각 하나를 모든 작업의 점유·실패·저장 시각으로 썼다.
- 해결 방법: 작업 선택은 넘겨받은 시각으로 하고, 점유·실패·저장 시각은 그 뒤 흐른 시간을 더해 정한다. 경과 시간 시계는 테스트에서 바꿔 끼울 수 있게 했다.
- 변경 파일: server/src/main/java/com/capstone/backend/report/service/LearningSummaryWorker.java, server/src/test/java/com/capstone/backend/session/SessionEndTests.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 당시 실행 결과 수치는 이 문서에서 확인하지 못했다.

## 재발 방지 및 남은 작업

- 후속 #449 리뷰에서 배치 조회 대기가 시각 계산에서 빠지는 문제가 다시 나와 단조 시계 측정을 배치 메서드 시작으로 옮겼다(learning-summary-dispatch-consent-code-review.md).
