# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 학습 근거 저장(종료 후 늦은 분석)
- 발생 일시: 2026-11-30 (수정 커밋 ae4b1d9c)
- 작성자: Backend
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: Issue #440, PR #441

## 오류 제목

- 세션 종료 후 도착한 이전 전경 화면의 분석이 학습 근거로 저장됨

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

재현 방법 미확인. 같은 Extension의 전경 교체, Desktop 전환, 관측 중지 뒤 도착한 늦은 분석을 보내는 테스트가 AnalysisApiTests에 94줄 추가되었다.

## 기대 결과

- 종료 후 근거는 접수 구간에서 마지막으로 선택된 전경에만 속한다.

## 실제 결과

- 전경이 바뀌거나 관측이 중지된 뒤 도착한 이전 전경의 분석도 근거로 저장될 수 있었다.

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: AnalysisRunStore.recordLateEvidence가 현재 실행 확인만 하고 분석이 마지막 전경에 속하는지 확인하지 않았다.
- 해결 방법: ForegroundPolicyContext.matchesEndingForeground를 추가해 마지막 전경 context와 실행 구간이 일치하고 관측자가 NONE이 아닐 때만 저장한다.
- 변경 파일: server/src/main/java/com/capstone/backend/analysis/service/AnalysisRunStore.java, server/src/main/java/com/capstone/backend/intervention/service/ForegroundPolicyContext.java, server/src/test/java/com/capstone/backend/analysis/AnalysisApiTests.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 당시 기록(learning-evidence-ending-foreground-QA.md): 로컬 전체 빌드·Checkstyle 통과, 테스트 588건 중 실패·오류 0건·생략 18건, 격리 PostgreSQL 17에서 분석·개입·학습 근거 123건 통과. 실제 AI·Desktop 연동은 별도다.

## 재발 방지 및 남은 작업

- 남은 작업 없음.
