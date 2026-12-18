# 학습 정리 2,400자 초과 안전 선별 및 목표 보조 질문 즉시 Fallback 개선

## 목적과 범위

- `POST /internal/v1/learning-summaries`에서 유효 근거(`eligible_evidence`) 직렬화 길이가 2,400자를 초과할 때 422 `INVALID_INPUT`으로 영구 실패하지 않고 2,400자 예산 안에 들어오도록 안전하게 상위 선별한다.
- `POST /internal/v1/goals/clarify` FastAPI 경로에서 Claude 병렬 질문 생성 2건이 모두 실패(일시 오류·스키마/말투 검증 오류)하거나 이전 질문을 반복했을 때 남은 10초 데드라인까지 `asyncio.sleep`으로 강제 대기하지 않고 즉시 기본 질문(`_fallback_question`)을 반환한다.
- 수정 범위는 `AI/` 내부(`AI/src/`, `AI/tests/`, `AI/docs/`)로 제한한다. Backend·Frontend·공유 계약·기존 Streamlit 10초 대기 동작은 변경하지 않는다.

## 입출력 계약

- `POST /internal/v1/learning-summaries`: 기존 `LearningSummaryRequest` / `LearningSummaryResponse` 계약 유지. `acceptedCount` 및 모델 인용 ID(`e1..eN`)는 2,400자 예산 안에 선별된 실제 근거 목록과 일치한다.
- `POST /internal/v1/goals/clarify`: 기존 `GoalClarifyRequest` / `GoalClarifyResponse` 계약 유지. `ClaudeGoalGenerationClient(..., wait_for_fallback_deadline: bool = True)` 기본값은 기존 동작을 보존하고, FastAPI 의존성(`get_goal_workflow`)에서만 `wait_for_fallback_deadline=False`를 사용한다.

## 실패·예산 정책

- **학습 정리 2,400자 선별**: `eligible_evidence`(중복 제거·민감정보 제거·최대 20건) 결과에서 순서대로 항목을 누적해 직렬화 길이 `<= 2,400자`를 만족하는 최대 접두 부분집합을 선택한다. 선별 결과가 2건 미만인 극단 입력에서만 기존과 동일하게 `FAILED / INVALID_INPUT`(HTTP 422)을 반환한다.
- **목표 보조 질문 즉시 Fallback**:
  - Claude 호출이 진행 중이면 기존과 동일하게 `claude_question_deadline_seconds`(10초)까지 대기 후 타임아웃 시 `_fallback_question`을 반환한다.
  - `wait_for_fallback_deadline=False`(FastAPI 경로)에서 병렬 태스크가 모두 실패(`ModelUnavailableError` / `InvalidModelResponseError`)하거나 모두 이전 질문을 반복해 더 기다릴 태스크가 없으면 `asyncio.sleep` 없이 즉시 `_fallback_question`을 반환한다.
  - `ModelConfigurationError`(API 키·결제·모델 설정 오류)는 기존과 동일하게 즉시 예외를 전파(HTTP 503)한다.

## 기계가 판별 가능한 완료 조건

1. `observation` 120자 × 20건 또는 `concept` 100자 × 20건 입력으로 `POST /internal/v1/learning-summaries` 호출 시 HTTP 422가 아니라 2,400자 이하로 선별된 근거로 모델이 호출되고 `200 READY`가 반환된다.
2. 선별된 근거의 `e1..eN` 인용 ID와 `acceptedCount`가 모델에 전달된 실제 근거 수와 정확히 일치한다.
3. FastAPI `POST /internal/v1/goals/clarify` 경로에서 `claude_question_deadline_seconds=10.0`일 때 Claude 병렬 2건이 0.05초 만에 `ModelUnavailableError`, `InvalidModelResponseError`, 또는 중복 질문으로 종료되면 1초 미만(강제 10초 sleep 없음)에 `200` + `fallback-*` 질문을 반환한다.
4. `ClaudeGoalGenerationClient(settings)` 기본 생성자(`wait_for_fallback_deadline=True`) 및 기존 Streamlit 관련 단위 테스트(`AI/tests/test_model_clients.py`)가 회귀 없이 모두 통과한다.
5. `AI/` 밖 파일 변경이 없고, `git diff --check` 및 `pytest AI/tests -q` 전체 통과 후 독립 검증자(`project-verifier`)가 `VERDICT: PASS`를 반환한다.
