# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: v012-backend-stabilization
- 발생 일시: 2026-12-20 (PR 리뷰에서 확인)
- 작성자: 박진욱 (Claude 수정)
- 심각도: 낮음
- 상태: 해결
- 관련 Issue·PR: #681 · PR #682

## 오류 제목

- 질문 답변 500자 제한이 UTF-16 단위로 계산됨

## API 정보

- 대상: 질문(clarification) 요청의 previousAnswers

## 재현 방법

1. 이모지 300개로 된 답변을 보낸다

## 기대 결과

- 통과(300자)

## 실제 결과

- 400 VALIDATION_ERROR(600 UTF-16 단위)

## 원인 및 해결

- 확인한 원인: `GoalClarificationService`가 `String.length()`로 셌다. 목표 문구(`GoalTextPolicy`)는 코드 포인트 기준이다
- 추정: -
- 해결 방법: 코드 포인트 수로 비교
- 변경 파일: `GoalClarificationService.java`

## 확인 결과

- [x] `./gradlew build --no-daemon` (H2, checkstyle 포함) 통과
- [ ] PostgreSQL 테스트: 못 함(로컬) → PR CI로 확인

## 재발 방지 및 남은 작업

- 없음(별도 테스트 추가 안 함)
