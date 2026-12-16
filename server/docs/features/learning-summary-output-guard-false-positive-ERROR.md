# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 학습 정리 저장 전 민감값 검사
- 발생 일시: 2026-11-21 (수정 커밋 b93b12da)
- 작성자: Backend
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: Issue #288, PR #292

## 오류 제목

- 저장 직전 민감값 검사가 정상 정리 문장을 비밀값으로 오판해 결과를 버림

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

재현 방법 미확인. 아래 세 입력이 정상 문장인데 거절되었다는 것이 수정 커밋 설명이다. 입력 예: 긴 클래스 이름, "token: 설명" 형태 문장, 일반 여섯 자리 숫자(예: 100000건).

## 기대 결과

- 정상 학습 정리 문장은 저장되고, 비밀값처럼 보이는 값만 거절된다.

## 실제 결과

- 긴 클래스 이름, "token: 설명", 일반 여섯 자리 숫자가 걸려 결과 전체가 버려지고 재시도되었다.

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: LearningSummaryOutputGuard의 정규식이 너무 넓었다(32자 이상 영숫자 전부, 키워드 뒤 콜론, 여섯 자리 숫자 전부).
- 해결 방법: 키워드 뒤에 값처럼 보이는 문자열이 붙을 때만, 숫자와 문자가 섞인 32자 이상 값만, 여섯 자리 숫자는 OTP·인증번호 문맥에서만 거절하도록 패턴을 좁혔다.
- 변경 파일: server/src/main/java/com/capstone/backend/report/service/LearningSummaryOutputGuard.java, server/src/test/java/com/capstone/backend/report/service/LearningSummaryOutputGuardTests.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 수정 PR에 LearningSummaryOutputGuardTests(44줄)가 추가되었다. 당시 실행 결과 수치는 확인하지 못했다.

## 재발 방지 및 남은 작업

- 같은 날 c933a41b에서 AI가 돌려준 modelVersion이 검사 없이 저장되던 문제도 고쳤다(형식 영숫자·._:-, 64자 이하, 민감값 패턴이면 결과 폐기). 이 건은 별도 오류가 아니라 같은 검사 보강으로 본다.
