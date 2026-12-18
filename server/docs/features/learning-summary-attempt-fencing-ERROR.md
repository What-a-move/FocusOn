# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 학습 정리 생성 worker
- 발생 일시: 2026-11-21 (수정 커밋 397d28fa)
- 작성자: Backend
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: Issue #288, PR #292

## 오류 제목

- 점유 직후 lease가 끝나면 다른 worker의 시도 번호를 읽어 중복 저장 방지 장치가 무력화될 수 있음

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

재현 방법 미확인. 점유 transaction과 작업 정보 읽기 transaction이 나뉜 코드에서 점유 직후 worker가 멈춰 lease가 끝나고 다른 worker가 다음 시도를 점유하는 순서를 코드 검토로 확인했다. 별도 재현 테스트는 확인하지 못했다.

## 기대 결과

- 점유한 worker는 자신의 시도 번호(attempt_count)로만 결과를 저장한다.

## 실제 결과

- 점유 후 멈춘 사이 다른 worker가 점유하면, 첫 worker가 두 번째 worker의 attempt_count를 fencing token으로 읽어 저장 검증을 통과할 수 있었다.

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: LearningSummaryWorker에서 점유 transaction과 작업 정보(시도 번호·입력) 읽기 transaction이 분리되어 있었다(수정 커밋 설명 기준).
- 해결 방법: 점유가 성공한 같은 transaction에서 시도 번호와 입력을 함께 읽도록 묶었다.
- 변경 파일: server/src/main/java/com/capstone/backend/report/service/LearningSummaryWorker.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 수정 PR #292의 기록 기준으로 점유·시도 번호 읽기를 한 transaction에서 하는 코드를 확인할 수 있다. 전용 회귀 테스트는 확인하지 못했다.

## 재발 방지 및 남은 작업

- 남은 작업 없음. 전용 회귀 테스트 부재는 이 문서에서 확인하지 못했다.
