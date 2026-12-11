# clarify 내부 인증 최신 dev 검증

## 목적과 범위

PR #575의 서비스 키 인증을 최신 dev에 적용한다. AI 내부 라우트, 인증 계약, 테스트와 문서를 검증한다.

## 입출력 계약

- `POST /internal/v1/goals/clarify`는 기존 Backend Bearer 서비스 키를 검사한다.
- 키 누락 또는 불일치는 HTTP 401 및 `WWW-Authenticate: Bearer`를 반환한다.
- 올바른 서비스 키는 기존 목표 보조 요청 및 응답 계약을 사용한다.

## 실패·예산 정책

- 인증 실패 시 목표 워크플로를 생성하거나 호출하기 전에 요청을 종료한다.
- 키나 요청 원문을 로그에 추가하지 않는다. 자동 검증은 Mock을 사용한다.
- 독립 검증은 최대 3회다.

## 기계가 판별 가능한 완료 조건

- `git diff --check origin/dev`를 통과하고 충돌 표식이 없다.
- `PYTHONPATH=AI:. python -m pytest AI/tests -q -p no:cacheprovider`가 통과한다.
- `AI/tests/test_goal_api.py`에서 키 누락·오류 401, 워크플로 의존성 호출 0회, 올바른 키 요청 200을 확인한다.
