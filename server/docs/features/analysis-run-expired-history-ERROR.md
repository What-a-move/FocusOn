# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 분석 실행 기록 보관(analysis-runs)
- 발생 일시: 2026-11-23 (수정 커밋 dcec777a)
- 작성자: Backend
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: Issue #311, PR #312

## 오류 제목

- 90일 보관 기한이 지난 분석 이력이 정리 배치 전까지 조회됨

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

재현 방법 미확인. 종료 후 90일이 지난 세션의 분석 행이 DB에 남은 상태에서 이력 조회 API를 호출하는 AnalysisApiTests가 수정 커밋에서 갱신되었다.

## 기대 결과

- 보관 기한이 지난 세션의 분석 이력은 정리 배치 실행 여부와 관계없이 빈 배열이다.

## 실제 결과

- 물리 삭제 배치가 돌기 전에는 기한이 지난 이력도 조회되었다.

## 오류 메시지·로그

```text
로그 없음. 원인은 코드와 테스트 결과로 확인했다.
```

## 원인 및 해결

- 추정 원인: -
- 실제 원인: 이력 조회가 기한을 확인하지 않았고, 조회와 정리가 같은 경계 판정을 쓰지 않았다.
- 해결 방법: AnalysisRunRetention.cutoff/expired를 정리와 조회가 함께 쓰고, AnalysisRunStore 조회가 기한이 지난 종료 세션이면 빈 목록을 반환한다.
- 변경 파일: server/src/main/java/com/capstone/backend/analysis/service/AnalysisRunRetention.java, AnalysisRunStore.java, server/src/test/java/com/capstone/backend/analysis/AnalysisApiTests.java

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 당시 기록(analysis-runs-QA.md PR #312 후속): 전체 빌드·Checkstyle 통과, 425개 중 408개 통과·실패 0·생략 17, 격리 PostgreSQL 17에서 분석·개입 테스트 143개 통과.

## 재발 방지 및 남은 작업

- 남은 작업 없음.
