# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 학습 근거 개인정보 검사(AnalysisPrivacy)
- 발생 일시: 2026-11-27 (수정 커밋 9adac970, 6975c8ef)
- 작성자: Backend
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: Issue #364, PR #369

## 오류 제목

- 학습 근거의 URL 검사가 구두점 뒤 주소를 놓치거나 나눗셈 표기를 URL로 오판함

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

재현 방법 미확인. AnalysisAiClientTests에 회귀 입력이 추가되었다. 통과한 입력 예: https:example.org/private, 구두점 뒤의 //host 형태. 오판된 입력 예: Python (a)//b.

## 기대 결과

- URL은 근거에서 제외하고, a//b 같은 연산자 표기는 받는다.

## 실제 결과

- 구두점 뒤나 스킴 뒤 슬래시 없는 주소가 통과했고, 일반 연산자 표기가 근거에서 제외되었다.

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: AnalysisPrivacy의 URL 정규식이 스킴 상대 주소와 스킴 있는 주소를 한 패턴으로 다루었고 시작 경계가 공백뿐이었다.
- 해결 방법: 스킴이 있는 주소와 스킴 상대 주소를 별도 패턴으로 나누고, 후자는 호스트 형태와 URL 구분자를 함께 확인하며 구두점·공백을 시작 경계에 포함했다. 괄호 안 URL은 폐기한다.
- 변경 파일: server/src/main/java/com/capstone/backend/analysis/service/AnalysisPrivacy.java, server/src/test/java/com/capstone/backend/analysis/service/AnalysisAiClientTests.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 당시 실행 결과는 analysis-review-evidence-QA.md에 기록되어 있다. 수치는 확인하지 못했다.

## 재발 방지 및 남은 작업

- 정규식 방식의 한계로 새 우회 표기가 나올 수 있다. 근거가 거절돼도 원래 화면 판정과 목표 매칭은 유지된다.
