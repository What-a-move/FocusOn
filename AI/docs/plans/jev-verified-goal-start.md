# JEV 검증을 통과한 사용자 목표로 세션 시작하기 (#547)

## 목적과 범위

- 소프트웨이브 피드백 1번(JEV 검증을 통과한 사용자 목표로 세션 시작하기)을 `AI/` 범위에서 구현한다.
- PR #527(`codex/526-english-goal-output`)의 영어 목표 언어 보존·40자 검증을 최신 `origin/dev`(`3129999`) 위에 통합하고, 한·영 혼합 목표 언어 판정 오류와 JEV 일반 영단어 약어 오판을 함께 수정한다.
- 수정 범위는 `AI/` 내부로 제한한다(`desktop`·`server` 수정 금지; Desktop `GoalSetting.tsx`의 `asked` 미초기화 이슈는 `AI/docs/NEXT_TASK.md`에 전달). 루프 프로필은 `ai`다.

## 입출력 계약

1. **직접 입력·수정·후보 선택 목표의 JEV `CLEAR` 원문 보존 (`POST /internal/v1/goals/clarify`)**
   - `request.selectedGoalText is not None`이거나 `request.clarificationAnswers`가 비어 있는 상태에서 `clarityStatus == "CLEAR"`로 판정되면, `data.interpretedGoal`과 `data.goalProfileDraft.interpretedGoal`은 모델 재작성 문구가 아닌 사용자 확정 원문 `(selectedGoalText or originalText).strip()` 그대로 반환한다(`data.goalProfileDraft.originalText == request.originalText`).
   - `request.clarificationAnswers`가 1개 이상이고 `selectedGoalText`가 `None`인 경우에만 모델이 답변을 반영해 공백 포함 40자 이하·비공백 2자 이상의 `interpretedGoal`을 합성한다.
2. **언어 판정 (`goal_language`) 및 한·영 출력 검증**
   - 활성 목표 문장(`(selectedGoalText or originalText).strip()`)에 한글이 1자 이상 포함되면 `"Korean"`, 한글이 없고 라틴 알파벳이 있으면 `"English"`, 둘 다 없으면 `"Korean"`을 반환한다.
   - `outputLanguage`는 `"English"`일 때 모든 생성 자연어·주제 필드에 한글이 없어야 하고 라틴 알파벳이 포함되어야 한다. `"Korean"`일 때 자연어 필드(`question.text`, `options[].label`, `recommendedGoals[].title/reason`, `expectedActivities`, Q&A 합성 `interpretedGoal`)는 한글이 필수이며, `mainTopic`·`coreTopics`·`supportingTopics`는 한글 포함 또는 1~4단어 ASCII 기술 명칭을 허용한다.
   - 생성/확정 목표 제목은 양 끝 공백을 제거한 뒤 총 길이 40자 이하, 비공백 2자 이상이며 줄바꿈/탭(`\r\n\t`)을 포함할 수 없다.
   - `POST /internal/v1/goals/profile`도 Backend 기본 `locale="ko-KR"`과 무관하게 입력 `goalText`의 언어(`goal_language`)로 프로필을 생성한다.
3. **JEV 일반 영어 단어 약어 오판 방지 (`has_unclear_term`) 및 서열 신뢰도 경계 보정**
   - `build_goal_assessment_question_specs()`의 `has_unclear_term.criteria["false"]`에 `math`, `graph`, `heap`, `sort`, `tree`, `code`, `test`, `read`, `book`, `quiz`, `list`, `loop`, `node`, `solve`, `study` 같은 일반 영어 단어를 명시해 2~4자 소문자 영단어가 미인식 약어(`ds`, `dp`, `fe`)로 오분류되지 않게 한다.
   - `route_goal_assessment()`는 `specificity_level >= clear_specificity_min(2.00)` 이고 `is_usable_goal >= clear_ordinal_usable_min(0.85)`일 때 서열 2·3점 확률 분산으로 단일 신뢰도가 낮아지는 경계를 보완하기 위해 `clear_ordinal_confidence_min(0.40)`를 적용하고, 그 외 구간에는 `specificity_confidence_min(0.45)`를 유지한다.

## 실패·예산 정책

- **JEV `CLEAR` 프로필 생성 실패 Fallback**: 1차 JEV 판단(또는 `_finalize_as_clear`)으로 이미 `ClarityStatus.CLEAR`가 확정된 뒤 `generator.generate_profile()`이 `(ModelUnavailableError, ModelConfigurationError, InvalidModelResponseError, ValidationError)`로 실패하더라도 HTTP 502/503을 반환하지 않는다. 대신 확정 목표 문장 기반의 결정적 최소 프로필 초안(`mainTopic=확정 문장`, `purpose=OTHER`, `coreTopics=[확정 문장]`, `supportingTopics=[]`, `expectedActivities=[]`, `profileSource=DIRECT_INPUT`)으로 `CLEAR` 응답을 반환한다.
- FastAPI 경로의 공급자 SDK 재시도는 `0`으로 유지한다. `ClaudeGoalGenerationClient._generate`의 스키마 검증 실패 복구 재시도는 최대 1회(총 2회 시도)로 제한한다.
- 민감정보·원문은 로그에 남기지 않는다.

## 기계가 판별 가능한 완료 조건

1. `이차함수 그래프 문제 5개 풀기`, `Solve 5 quadratic graph problems`가 `conversationTurn=0`에서 JEV `CLEAR`를 받으면 LLM이 다른 문구나 40자 초과 문구를 돌려줘도 응답 `interpretedGoal`과 `goalProfileDraft.interpretedGoal`이 입력 원문과 정확히 일치한다.
2. `selectedGoalText="이차함수 그래프 꼭짓점 구하기"` 또는 모호한 목표 `"수학 공부"` 후 문장 수정(`conversationTurn=0`) 재호출 시 원문 유지 및 JEV 재검증을 수행하며, Q&A 합성(`conversationTurn>=1`, `selectedGoalText=None`)은 답변을 반영한 2~40자 목표를 생성한다.
3. JEV `CLEAR` 상태에서 `generate_profile()`이 예외를 발생시켜도 `POST /internal/v1/goals/clarify`는 HTTP 200 `CLEAR`와 유효한 `DIRECT_INPUT` `goalProfileDraft`를 반환한다.
4. `"스프링 시큐리티 JWT"`, `"리액트 useEffect"`, `"자료구조 B-Tree"`, `"리액트 개념 review (2)"`는 `"Korean"`으로 판정되고, `"Learn React hooks"`, `"Study math"`는 `"English"`로 판정되며, `POST /internal/v1/goals/profile`은 영어 목표에 `locale="ko-KR"`이 와도 영어 프로필을 반환한다.
5. `AI/src/analysis/goal_assessment_contract.py`의 `has_unclear_term` false 기준에 일반 영단어가 포함되며, `route_goal_assessment`는 `(usable=0.96, specificity=2.43, confidence=0.44)`에서 `CLEAR`를 반환하고 `(usable=0.96, specificity=2.43, confidence=0.39)` 또는 `(specificity=1.80, confidence=0.44)`에서는 `NEEDS_QUESTION`을 반환한다. 확정된 한·영 목표와 프로필이 `evaluate_goal_match_async`/`review_concept`에 전달됐을 때 정상 매칭된다.
6. `.handoff/jev-verified-goal`에서 아래 명령이 실패 0건으로 통과하고 `git status --porcelain`의 모든 변경이 `AI/` 안에 있으며 `git diff --check`가 0으로 종료한다:
   `PYENV_VERSION=what-a-move PYTHONPATH=AI:. LANGSMITH_TRACING=false LANGCHAIN_TRACING_V2=false LANGSMITH_TRACE_RAW_GOAL_TEXT=false pyenv exec python -m pytest AI/tests -q`
