# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: Backend 이미지 빌드·배포
- 발생 일시: 2026-11-30
- 작성자: Backend
- 심각도: 높음(배포 실패)
- 상태: 해결
- 관련 Issue·PR: Issue #491, PR #492

## 오류 제목

- Ubuntu 패키지 저장소 장애로 Backend 이미지 빌드(apt-get)가 실패해 배포가 두 번 실패함

## 실행 환경

- 운영체제: -
- Java: 25
- Spring Boot: 4.1.1
- 데이터베이스: -
- 실행 프로파일: -
- Client·AI 연결 상태: -

## API 정보

- Method: -
- Endpoint: -
- 요청 조건: -
- 응답 상태 코드: -

## 재현 방법

재현 방법 미확인. 저장소 장애 시점에만 발생한 외부 의존 실패다.

## 기대 결과

- 외부 패키지 저장소 상태와 무관하게 이미지가 빌드되고 배포된다.

## 실제 결과

- Dockerfile의 apt-get install curl 단계가 실패해 배포가 두 번 실패했다(DECISION_RECORD 기록 기준).

## 오류 메시지·로그

```text
실패 로그 원문 확인하지 못함.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: 이미지에 curl을 설치하려고 빌드가 외부 apt 저장소에 의존했다.
- 해결 방법: apt 설치를 없애고 HEALTHCHECK를 bash의 /dev/tcp로 readiness 200을 확인하도록 바꿨다.
- 변경 파일: server/Dockerfile, server/docs/DECISION_RECORD.md

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 변경 후 이미지 빌드·HEALTHCHECK 동작 결과는 이 문서에서 확인하지 못했다.

## 재발 방지 및 남은 작업

- 빌드가 의존하는 다른 외부 저장소(베이스 이미지, Gradle 저장소)는 이번에 점검하지 않았다.
