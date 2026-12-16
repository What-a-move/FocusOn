# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 학습 정리 생성 worker
- 발생 일시: 2026-11-21 (수정 커밋 b93b12da)
- 작성자: Backend
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: Issue #288, PR #292

## 오류 제목

- 학습 정리 worker가 AI 호출 동안 세션 정리와 공유하는 기본 스케줄러 스레드를 붙잡음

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

재현 방법 미확인. 동작은 코드 검토로 확인했다.

## 기대 결과

- 학습 정리 AI 호출이 길어져도 세션 정리 등 다른 예약 작업이 지연되지 않는다.

## 실제 결과

- worker가 기본 스케줄러 스레드에서 AI 호출을 기다려 같은 스레드를 쓰는 세션 정리가 밀릴 수 있었다.

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: LearningSummaryWorker 예약 실행이 공유 기본 스케줄러 스레드를 사용했다(수정 커밋 설명 기준).
- 해결 방법: SingleFlightRunner를 추가해 전용 단일 스레드에서 실행하고 앞선 실행이 남아 있으면 건너뛴다.
- 변경 파일: server/src/main/java/com/capstone/backend/report/service/SingleFlightRunner.java, LearningSummaryWorker.java, server/src/test/java/com/capstone/backend/report/service/SingleFlightRunnerTests.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 수정 PR에 SingleFlightRunnerTests(74줄)가 추가되었다. 당시 실행 결과 수치는 확인하지 못했다.

## 재발 방지 및 남은 작업

- 남은 작업 없음.
