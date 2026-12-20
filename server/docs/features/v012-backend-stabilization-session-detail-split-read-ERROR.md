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

- 세션 조회의 goals와 goalVersion이 다른 시점 값일 수 있음

## API 정보

- 대상: GET /api/v1/sessions/{id}, GET /api/v1/sessions

## 재현 방법

재현 방법 미확인(목표 교체 commit이 세션 행 조회와 목표 스냅샷 조회 사이에 끼어야 함)

## 기대 결과

- goals와 goalVersion이 같은 시점 값

## 실제 결과

- 새 goals와 이전 goalVersion이 함께 내려가 다음 목표 변경이 SESSION_VERSION_CONFLICT가 될 수 있음(일시적)

## 원인 및 해결

- 확인한 원인: `SessionQueryService`가 기본 READ COMMITTED에서 세션 행과 목표 스냅샷을 따로 읽었다
- 추정: -
- 해결 방법: `detail`·`history`를 REPEATABLE_READ 읽기 transaction으로 묶음(`SessionService.active`와 같은 방식)
- 변경 파일: `SessionQueryService.java`

## 확인 결과

- [x] `./gradlew build --no-daemon` (H2, checkstyle 포함) 통과
- [ ] PostgreSQL 테스트: 못 함(로컬) → PR CI로 확인

## 재발 방지 및 남은 작업

- 없음(경합 재현 테스트 없음)
