# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 학습 정리 AI 호출
- 발생 일시: 2026-11-21 (수정 커밋 a421d97e)
- 작성자: Backend
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: Issue #288, PR #292

## 오류 제목

- AI가 응답 헤더만 보내고 본문을 멈추면 단일 worker 스레드가 무기한 막힘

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

재현 방법 미확인. 수정 커밋에 실제 HTTP 서버로 정상, 본문 정지, 헤더 없음 세 경우를 검사하는 LearningSummaryAiClientTests(107줄)가 추가되었다. 본문 정지 경우가 이 오류의 재현이다.

## 기대 결과

- 헤더부터 본문 끝까지 20초 안에 끝나지 않으면 AI_TIMEOUT으로 처리된다.

## 실제 결과

- HttpRequest.timeout이 응답 헤더를 받으면 끝나, 본문이 멈추면 readNBytes가 무한정 막히고 단일 worker 스레드가 다음 작업으로 넘어가지 못했다.

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: HttpRequest.timeout의 적용 범위가 헤더 수신까지라는 점을 간과했다(수정 커밋 설명 기준). 같은 계열 오류가 분석 요청에서 먼저 발생해 analysis-runs-ERROR.md에 기록되어 있다(#171).
- 해결 방법: 헤더부터 본문 끝까지 하나의 마감을 적용하고, 넘기면 읽기 스레드를 깨우고 스트림을 닫은 뒤 AI_TIMEOUT으로 처리한다. 응답 크기 제한은 유지했다.
- 변경 파일: server/src/main/java/com/capstone/backend/report/service/LearningSummaryAiClient.java, server/src/test/java/com/capstone/backend/report/service/LearningSummaryAiClientTests.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 당시 실행 결과 수치는 확인하지 못했다.

## 재발 방지 및 남은 작업

- 남은 작업 없음.
