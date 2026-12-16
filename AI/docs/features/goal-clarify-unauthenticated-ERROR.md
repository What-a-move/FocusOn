# 목표 구체화(clarify) 내부 API가 서비스 키 없이 호출되던 문제

## 오류 기본 정보

- 오류 번호: 001
- 기능명: goal-clarify
- 발생 일시: 2026-12-09 (Issue #573 등록)
- 작성자: Claude Sonnet 5.5 (2026-12-16 소급 작성, 원 작업 lyg123d)
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: Issue #573 / PR #575

## 오류 제목

- 목표 구체화(clarify) 내부 API가 서비스 키 없이 호출되던 문제

## 실행 환경

- 운영체제: -
- Python: -
- AI 실행 방식: FastAPI(Uvicorn) 내부 API
- 모델·프롬프트 버전: -
- Client·Server 연결 상태: Backend `GoalAiClient`는 이미 `Authorization: Bearer`로 같은 키를 보냄

## 입력·출력 정보

- 입력 유형: `POST /internal/v1/goals/clarify`
- 입력 조건: `Authorization` 헤더 없음 또는 잘못된 키 / 잘못된 JSON 본문
- 기대 상태: 401과 `WWW-Authenticate: Bearer`, 워크플로 미실행
- 실제 상태: 인증 없이 요청이 처리됨. 수정 초안에서는 잘못된 JSON을 인증 없이 보내면 422가 반환됨

```text
POST /internal/v1/goals/clarify (Authorization 없음) -> 목표 워크플로 실행(외부 LLM 호출)
```

## 재현 방법

1. AI를 띄우고 `Authorization` 없이 `POST /internal/v1/goals/clarify`에 유효한 본문을 보낸다. 수정 전에는 처리되고 수정 후에는 401이다(코드상 `require_backend` 의존성 부재로 확인, 실호출 재현 기록은 없음).
2. 수정 초안 단계: 같은 경로에 잘못된 JSON을 키 없이 보낸다. 401이 아니라 422가 반환됐다(독립 검증에서 확인, `troubleshooting-notes.md` 기록).

## 기대 결과

- 키 없음·틀린 키는 401, 본문 검증 전에 인증이 먼저 일어난다.

## 실제 결과

- 수정 전 인증 없음. 초안에서 본문 검증이 인증보다 먼저 실행됨.

## 원인 및 해결

- 확인한 원인: Issue #573로 확인: `goal_routes.py`의 clarify 라우트에 `dependencies=[Security(require_backend)]`가 없었고 다른 내부 라우트는 모두 있었다. 초안 단계의 422는 FastAPI가 본문 파싱을 라우트 의존성보다 먼저 실행하기 때문이다(독립 검증 기록).
- 추정 원인: -
- 해결 방법: `require_backend`를 `AI/src/api/auth.py`로 옮겨 clarify에 적용, 본문을 읽기 전에 서비스 키를 검증하도록 변경.
- 변경 파일: `AI/src/api/auth.py`, `AI/src/api/goal_routes.py`, `AI/src/api/routes.py`, `AI/tests/test_goal_api.py`

## 평가 영향

- 영향을 받은 케이스: clarify 엔드포인트 전체 호출
- 정확도·재현율 변화: 해당 없음(보안·비용 결함).
- 오판 가능성: 공개 접근 시 유료 LLM 호출 비용 소진과 남용 위험(Issue 본문). 실제 외부 호출 발생 여부는 확인하지 못했다.

## 확인 결과

- [x] 키 누락·오류가 401이고 워크플로 의존성 호출 0회임을 테스트로 확인했다.
- [x] 올바른 키 요청이 200이다.
- [x] 잘못된 JSON의 인증 경계를 테스트에 추가했다.

원 PR 기준: `pytest AI/tests -q` 654 passed, 5 skipped, 37 subtests passed. 확인 결과 표기는 원 PR·Issue 본문과 커밋 기록에 적힌 실행 결과를 옮긴 것이다. 이번 문서 작업에서 테스트를 다시 실행하지 않았다(못 함).

## 재발 방지 및 남은 작업

- 새 내부 라우트를 만들 때 `Security(require_backend)` 적용 여부를 테스트(키 없음 401)로 확인한다.
- 운영에서 수정 전 기간에 키 없이 들어온 요청이 있었는지는 로그로 확인하지 못했다.
