# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 학습 근거 저장·동의
- 발생 일시: 2026-11-28 (수정 커밋 de15fdb3)
- 작성자: Backend
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: Issue #384, PR #385

## 오류 제목

- 같은 문서 버전으로 재동의하면 철회 전에 접수한 분석의 학습 근거가 저장됨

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

재현 방법 미확인. 수정 커밋에서 AnalysisApiTests에 34줄이 추가되었다(테스트 이름은 확인하지 못함). 순서: 분석 접수, 동의 철회, 같은 문서 버전으로 재동의, 분석 완료.

## 기대 결과

- 접수 시점의 동의로 받은 요청은, 중간에 철회했다면 재동의 후에도 근거를 저장하지 않는다.

## 실제 결과

- 완료 시점에 동의가 다시 허용 상태여서 접수 때 없던 저장 권한이 복구되어 근거가 저장될 수 있었다.

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: AnalysisRunStore가 완료 시점에 동의 여부(허용 여부)만 확인하고 접수 시점과 같은 동의인지 비교하지 않았다.
- 해결 방법: 접수와 완료에서 필수 동의 3종의 ConsentStamp(종류, 수락 시각, 문서 버전)를 읽어 서로 같을 때만 근거를 저장한다(Prepared.evidenceConsents).
- 변경 파일: server/src/main/java/com/capstone/backend/analysis/service/AnalysisRunStore.java, server/src/test/java/com/capstone/backend/analysis/AnalysisApiTests.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 당시 실행 결과 수치는 확인하지 못했다.

## 재발 방지 및 남은 작업

- 동의 스탬프가 일치하지 않으면 근거가 저장되지 않으므로, 세션 138 같은 INSUFFICIENT_DATA 조사에서 스탬프 일치 여부를 함께 확인한다(analysis-run-uncertain-session138-ERROR.md).
