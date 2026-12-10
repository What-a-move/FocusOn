# 목표 보조 개발자 전용 공부 목표 차단 강화 및 영어 목표 최대 100자 확장

## 목적과 범위

- FocusOn은 **개발자 전용 공부 서비스**이므로, `POST /internal/v1/goals/clarify`의 목표 적합성 기준(`is_usable_goal`)을 **소프트웨어 개발·컴퓨터공학(CS)·IT·AI/데이터 엔지니어링·실무 엑셀/컴활 학습 목표**로 한정한다.
  - **허용**: 프로그래밍 언어·프레임워크, 자료구조/알고리즘/코테(`코테`, `백준`, `프로그래머스`, `리트코드`), CS 전공(OS/네트워크/DB/시스템 설계/보안), 게임 *프로그래밍*, 파이썬/API 코드 구현이 명시된 자동매매 봇 개발, DevOps/클라우드, AI/ML/데이터 엔지니어링 및 개발·AI 맥락이 명시된 수학(`PyTorch 선형대수`, `머신러닝용 PCA`), IT·데이터·엑셀 자격증 및 함수(`정보처리기사`, `SQLD`, `ADsP`, `AWS SAA`, `CKA`, `컴활`, `엑셀 함수/VBA`), 개발자 커리어 준비(기술 면접·개발자 이력서 트러블슈팅·깃허브 README·기술 블로그 회고·Figma 프론트엔드 컴포넌트 설계), 광범위한 개발 공부(`코딩 공부`, `React 공부`), 개발 줄임말(`ds`, `rq`, `자구`, `컴네`, `운체`, `fe`).
  - **차단(`INVALID`)**: 비개발 일반 교과(한국사·세계사·문학 등), 개발·AI 맥락 없는 순수 수학·통계(`이차함수`, `확률과 통계 베이즈 정리`, `미적분`, `이산수학`), 외국어·어학 시험(`토익`, `JLPT`, `영어 회화/문법`), 비IT 자격증(`한식조리기능사`, `공인중개사`, `운전면허`), 비코딩 창작 취미(`영상 편집`, `포토샵`, `블렌더 3D`, `이모티콘 드로잉`), 코드 구현 없는 주식·코인·ETF 매매 전략/수익 분석 및 GPT 애드센스 수익화, 개인 가계부·여행 일정표(엑셀·노션 포함), 요리 레시피, 애니/드라마/유튜브 정주행·조회수 팁, 게임 플레이/아이템/티어 공략, 쇼핑·잡무.
- 약어 판별(`has_unclear_term`): `SQLD`, `ADsP`, `AWS SAA`, `CKA`, `DP`, `BFS`, `DFS`, `코테`, `컴활` 등은 질문 없이 통과하고, `ds`, `rq`, `fe`, `be`, `자구`, `컴구`, `컴네`, `운체`, `알고` 등 비표준 줄임말만 `UNRECOGNIZED_TERM` 확인 질문으로 분기한다.
- 서열 구체성 분기(`specificity_level`, `config.py`): 광범위한 표현(`"X 공부"`, `"X 준비"`)은 `NEEDS_SUGGESTION`(`< 2.00`)으로 유지하면서 구체적 하위 주제+행동이 있는 목표는 `>= 2.00`으로 분명히 구분되도록 `criteria[2]`/`criteria[3]`을 보강하고, `usable >= 0.85` & `spec >= 2.00` 구간의 `clear_ordinal_confidence_min`을 `0.40 → 0.20`으로 보정해 2·3점 확률 분산으로 명확한 목표가 `NEEDS_QUESTION`으로 강등되는 현상을 해소한다(`clear_specificity_min = 2.00` 유지).
- 영어 목표의 허용 최대 길이를 **100자**로 확장한다(한국어·한영 혼합 목표는 기존 **40자** 유지).
- 수정 범위는 `AI/` 내부의 목표 보조 경로로 제한한다(`AI/src/analysis/goal_assessment_contract.py`, `AI/src/config.py`, `AI/src/prompts/goal_prompt.py`, `AI/src/models/llm_client.py`, `AI/src/workflow/goal_assistance.py`, `AI/src/api/routes.py`의 `ConfirmedProfileRequest`, 관련 `AI/tests/`·`AI/docs/`).
- `AI/src/models/screen_activity/`, `AI/src/api/relevance_contract.py`, `server/`, `apps/desktop/`, `apps/extension/`, `packages/` 등 타 담당 영역은 수정하지 않으며, 40자 제한 및 `INVALID` 안내 문구 반영이 필요한 경로는 `AI/docs/NEXT_TASK.md`와 최종 보고에 전달 사항으로 기록한다. 루프 프로필은 `ai`다.

## 입출력 계약

1. **개발자 전용 목표 적합성 판단 (`AI/src/analysis/goal_assessment_contract.py`)**
   - `build_goal_assessment_question_specs()["is_usable_goal"]`의 `instructions` 및 `criteria["true"]`/`criteria["false"]`를 소프트웨어 개발·CS·IT·AI/데이터 엔지니어링 학습 전용 기준으로 명시한다.
   - 광범위한 개발 공부(`코딩 공부`, `자료구조 공부하기`)와 개발 약어(`ds 힙 정리하기`, `rq 캐싱`)는 `is_usable_goal=true`로 유지해 `NEEDS_SUGGESTION`·`UNRECOGNIZED_TERM`으로 정상 분기하도록 명시한다.
   - 기존 Router 우선순위(`is_usable_goal <= invalid_usable_max` → `INVALID`)와 `clarityStatus` 6종 계약은 변경하지 않는다.
2. **개발자 도메인 프롬프트 및 `INVALID` 안내 문구 (`AI/src/prompts/goal_prompt.py`, `AI/src/workflow/goal_assistance.py`)**
   - `SYSTEM_PROMPT`와 `profile_prompt`가 FocusOn을 개발자·CS 학습 목표 보조로 명시한다.
   - `GoalAssistanceWorkflow._build_invalid_response`의 `invalid_reason`은 개발·CS 학습 목표로 수정하도록 안내한다(한국어: `"개발·CS 학습 목표로 해석하기 어려워 내용을 수정해 주세요."`, 영어: `"Please revise this so it describes a software development or CS learning goal."`).
3. **언어별 목표 제목 최대 길이 (`AI/src/prompts/goal_prompt.py`, `llm_client.py`, `goal_assistance.py`, `routes.py`)**
   - `GOAL_TITLE_MAX_LENGTH_KOREAN = 40`, `GOAL_TITLE_MAX_LENGTH_ENGLISH = 100`.
   - `goal_text_language(text)` 및 `goal_language(request)` 판정 결과에 따라 `goal_title_max_length(language)`는 `"English"`일 때 `100`, `"Korean"`일 때 `40`을 반환한다.
   - `candidate_prompt`, `profile_prompt`, `repair_prompt`, `ClaudeGoalGenerationClient._generate` 재시도 프롬프트는 `goal_title_length_requirement(language)`를 사용해 영어 목표에 `2 to 100 characters`, 한국어 목표에 `2 to 40 characters`를 지시한다.
   - `_validate_goal_title(title, language="Korean")`, `ClaudeGoalGenerationClient._validated_output`, `GoalAssistanceWorkflow._generate_profile`, `GoalAssistanceWorkflow._fallback_profile`은 `goal_title_max_length(language)`를 적용한다.
   - `POST /internal/v1/goals/profile`(`ConfirmedProfileRequest`)는 스키마 상한을 100자로 두고 `generate_confirmed_profile`에서 `goal_title_max_length(goal_text_language(goal))`를 검사해 영어 2~100자 허용, 한국어 41자 이상 422 거절을 유지한다.
   - 입력 요청의 `goal_text_max_length` 기본값(200자)은 유지한다.

## 실패·예산 정책

- JEV 호출 횟수(1차 1회) 및 Claude 호출 예산(생성 1회, 스키마 오류 시 복구 최대 1회, FastAPI SDK 재시도 0회)은 유지한다.
- JEV `CLEAR` 이후 프로필 생성 실패 시 `_fallback_profile`은 언어별 상한(영어 100자 / 한국어 40자)에 맞춰 결정적 `DIRECT_INPUT` 프로필을 반환한다.
- 로그·오류 응답에 목표 원문이나 API 키·민감정보를 기록하지 않는다.
- 독립 검증자(`project-verifier`) 검증은 최대 5회(연속 2회 개선 없을 시 중단)로 제한하며, Live JEV 실측에서 정상 개발자 학습 사례 오차단이 발생하면 기준을 보정 후 재검증한다.

## 기계가 판별 가능한 완료 조건

1. `AI/src/analysis/goal_assessment_contract.py`의 `is_usable_goal`·`has_unclear_term`·`specificity_level` 기준과 `AI/src/config.py`의 `clear_ordinal_confidence_min = 0.20`이 반영되고, Live JEV 100건 실측 및 경계 재검증에서 비개발·비학습 입력(순수 수학·투자 수익 분석·개인 가계부/여행 노션·요리·애니·게임 공략·비IT 자격증·어학 등)이 `INVALID`로 차단되며, 개발자·엑셀/컴활·자동매매 코딩·ML수학·커리어 학습 입력은 오차단 0건 및 광범위 목표 `NEEDS_SUGGESTION` 유지로 정상 분기한다.
2. 영어 목표 요청의 `candidate_prompt`·`profile_prompt`·`repair_prompt`는 `"2 to 100 characters"`를 포함하고, 한국어 목표 요청은 `"2 to 40 characters"`를 유지한다.
3. `_validate_goal_title` 및 `ClaudeGoalGenerationClient`는 영어 41~100자 제목을 허용하고 영어 101자 제목을 거절하며, 한국어는 40자 허용·41자 거절을 유지한다.
4. `POST /internal/v1/goals/profile`은 영어 80~100자 목표에 HTTP 200을 반환하고 한국어 41자 목표 및 영어 101자 목표에 HTTP 422를 반환한다.
5. `GoalAssistanceWorkflow._build_invalid_response`가 한국어·영어 각각 개발·CS 학습 목표 안내 `invalid_reason`을 반환한다.
6. `.handoff/fix-goal-nonstudy-en100`에서 전체 AI 테스트(`LANGSMITH_TRACING=false LANGCHAIN_TRACING_V2=false LANGSMITH_TRACE_RAW_GOAL_TEXT=false PYENV_VERSION=what-a-move PYTHONPATH=AI:.:/Users/kshi3430/.pyenv/versions/3.11.6/envs/agentic-rag/lib/python3.11/site-packages pyenv exec python -m pytest AI/tests -q`)가 실패 0건으로 통과하고, `git status --porcelain`의 모든 변경이 `AI/` 안에 있으며 `git diff --check`가 0으로 종료한다.
