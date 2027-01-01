# AI 작업 컨텍스트

## 2027-01-01 1단계 비-IT 미학습 전공 일반화: S7z Zero-Base 2-Expert Looped MoE + BidirMVGuard 적용 (`feat/ai-s7z-looped-moe-nonit`)

- **구조 개선 (`AI/src/models/screen_activity/{looped_moe.py,activity.py,model/*}`)**:
  - 기존 IT 특화 `TwoBranchHead`(`v13`, 38,864행) 가중치와 고정 `intfloat/multilingual-e5-base` 인코더(Stage 2 목표 유사도 재사용)를 그대로 유지한 채, `activity-head.pt`(4.75 MB, `headSHA256=63b482fd`)에 **S7z OOD Looped MoE Refiner**를 통합했다.
  - **주제 편향 차단**: 기존 `v13`의 `full_e5` 블록이 IT 학습 비중 때문에 비-IT 학문을 `OFF_TASK` 쪽으로 밀어내던 문제를 해소하기 위해, 원시 768차원 E5를 입력에서 제외하고 **전공 무관 4뷰 활동 앵커(`full/title/middle/tail` × 28개 사전임베딩 앵커) + `evidence`/`discovery`/`sources` 구조 토큰만 Weight-Shared Transformer(3루프, `d_model=64`, 5-seed 앙상블)**로 정제하는 도메인-무관 전문가를 추가했다.
  - **Zero-Base OOD 게이트 & 양방향 멀티뷰 가드**: `relabel_v4` 학습 `STUDY` 중심과의 거리(`non_it`)가 `0`인 IT 분포 내부에서는 fast-path로 `v13` 로짓을 비트 단위로 그대로 반환하고, 비-IT 분포(OOD)로 벗어날수록 Looped 전문가(`λ=0.50`)와 양방향 멀티뷰 앵커 가드(`+45/-35`)를 부드럽게 적용한다. `AI_OOD_LOOPED_MOE_ENABLED=false`로 즉시 `v13` 단독 롤백이 가능하다.
  - **학습 및 누출 차단**: 비-IT 신규 데이터 없이 기존 `FocusOn_relabel_v4`의 평가셋 URL 비중복 층화 샘플 3,089행으로만 Looped 전문가를 학습했고, 추가 CPU 지연은 단건 평균 ~0.4 ms(E5 추가 인코딩 0회)다.
- **실측 결과 (`v13` → `S7z`, 전 평가셋 Zero-Leakage 제품 2단계 기준)**:
  - **신규 실제 Chrome DOM 다전공 164페이지 (비-위키 51.8%, 6개 미학습 전공 129p + 대조군 35p)**: 6개 전공 `STUDY` **`79.8% → 89.1% (+9.3%p)`**, `STUDY→OFF_TASK` **`21 → 12건`**, 동일 도메인 딴짓 대조군(26p) **`100.0%`**(`OFF→STUDY` 0건). 전공별: 생명공학 `96 → 100%`, 기계공학 `93 → 93%`, 화학/물리 `88 → 88%`, 경제/경영 `82 → 94%`, 의약학 `67 → 80%`, 인문/법학 `50 → 77%`.
  - **기존 평가셋 9종**: 교과 외 `other_study`(137p) **`78.1 → 81.8%`**(`S→O 14 → 10건`), 신규 봉인 `fresh_1210`(394p) `84.5 → 84.0%`(`S→O 0건` 유지, `O_Rec 84.4%`), IT 7개 평가셋 평균 `94.3 → 93.5%`(`IT S→O 0건` 유지).

## 2026-12-20 FocusOn v0.1.2 정합성·보안·운영 안정화 (#675)

- **P0-1 마이크로배치 오염 방지**: `CHROME_NAMES`(Beta/Canary/Dev 포함)를 `acquisition_policy.py` 단일 상수로 통일하고 `DeadlineLock.run_batched()` 예외 시 단건 폴백 격리를 추가해 오류 1건이 같은 배치 정상 요청을 함께 실패시키지 않도록 했다.
- **P0-2 내부 라우트 본문 전 인증·크기 상한**: `routes.py`의 `router`를 `BackendAuthenticatedRoute`로 전환하고 128KB 상한을 적용해 비인증 깨진 JSON이 `422` 대신 `401`을 반환하도록 했다(`/analysis-runs` 기존 64KB 상한 유지).
- **P0-3 `/goals/profile` retryable 통일**: 502/503 응답을 `/goals/clarify`와 동일한 `ErrorResponse` JSON(`retryable: true`, 설정 오류만 `false`)으로 통일해 Backend 재시도를 복구했다.
- **P0-4 영문 100자·언어 판별·질문 길이 통일**: `english_goals_100_enabled` 기본값을 `True`로 전환하고 `goal_text_language`를 `!has_hangul && [A-Za-z]`로 통일했으며 `preservable_user_goal_text`에 플래그를 일관 전달했다. `ClarificationQuestion.text`는 `max_length=500`을 보장한다.
- **P1-5 프로바이더 모델 충돌 방지·`/health` 보강**: `resolve_summary_model`에서 OpenAI일 때 `claude-*`, Anthropic일 때 `gpt-*` 덮어쓰기를 무시하고, `GET /health`에 `modules: {"jev", "goalLlm", "summaryLlm"}`를 노출했다.
- **P1-6 학습 정리 타임아웃·스레드풀·운영 명칭**: `_request_draft`가 `OpenAITimeout`/`httpx.Timeout`(connect=5s)을 유지하고, `learning_summary_executor`를 `lifespan` 종료 시 정리하며 `SESSION_REVIEW_EVIDENCE`·`learning-summary-llm` 명칭을 적용했다.
- **P1-7 `X-Trace-Id`·import·비용·문서**: 전 엔드포인트 `traceId`를 `[A-Za-z0-9-]{8,64}`로 통일하고 `/goals/clarify` 로그에 반영했다. `main.py`의 `src.config` import를 통일하고 OpenAI 비스트리밍 질문 생성을 1회 호출로 줄였다.

## 2026-12-11 AI 운영 의존성 및 빈 모듈 정리 (#588)

- EC2 배포가 사용하는 `AI/requirements.txt`에서 pytest, pytest-asyncio, Kiwi를 개발 설치 목록 `AI/requirements-dev.txt`로 옮겼다. `streamlit`·`laya`는 `dev`(#585)의 `AI/requirements-eval.txt` 분리를 유지하고 `requirements-dev.txt`가 이를 포함한다.
- import·실행 참조가 없고 비어 있던 분석 모듈 세 개와 Prompt 모듈 두 개를 제거했다.
- macOS arm64와 Python 3.11의 신규 가상환경을 비교했다. 설치 패키지는 98개에서 74개로 줄었고 전체 가상환경은 약 462 MiB(33.0%) 작아졌다. pip와 setuptools는 패키지 수에서 제외했다.
- 운영 패키지만 설치한 환경에서 실제 E5 모델을 로드하고 헬스 체크 200, 인증 누락 401, 인증된 분석 200을 확인했다. 개발 환경의 전체 AI 회귀 테스트는 649개 통과, 외부 호출 테스트 5개 건너뜀, 서브테스트 37개 통과다.
- 관련 이슈 [#588](https://github.com/What-a-move/FocusOn/issues/588)

## 2026-12-11 목표 보조 개발자 전용 차단 및 언어별 목표 상한 (PR #585)

- **개발자 전용 목표 차단·약어·구체성 분기 보강 (`AI/src/analysis/goal_assessment_contract.py`, `AI/src/config.py`, `AI/src/prompts/goal_prompt.py`, `AI/src/workflow/goal_assistance.py`)**:
  - `is_usable_goal`을 개발·CS·IT·AI/데이터 엔지니어링·엑셀/컴활·개발자 커리어(이력서/README/기술 블로그 회고/Figma 컴포넌트)·코드 구현이 명시된 자동매매·개발/AI 맥락이 명시된 수학으로 한정하고, 순수 수학/통계·어학·비IT 자격증·일반 투자/수익화·개인 가계부/여행 노션·요리·엔터테인먼트·게임 공략은 `INVALID`로 차단했다(`invalid_reason`도 개발·CS 학습 목표 수정 안내로 통일).
  - `has_unclear_term`에서 `SQLD`·`ADsP`·`AWS SAA`·`CKA`·`DP`·`BFS`·`DFS`·`코테`·`컴활`은 바로 통과시키고 `ds`·`rq`·`fe`·`be`·`자구`·`컴네`·`운체` 같은 비표준 줄임말만 `UNRECOGNIZED_TERM`으로 분기하도록 보강했다.
  - `clear_specificity_min = 2.00`을 유지한 채 `specificity_level` `criteria[2]`/`criteria[3]`을 보강하고 `clear_ordinal_confidence_min`을 `0.40 → 0.20`으로 보정해 광범위한 목표(`React 공부`, `자료구조 공부하기` 등)의 `NEEDS_SUGGESTION`을 유지하면서 구체적 목표(`ADsP`, `OpenAI API`, `Unity C# 셰이더`, `깃허브 README` 등)가 `CLEAR`로 판정되도록 개선했다.
  - Live JEV 100건 적대적·경계 실측에서 96/100 통과(3건은 2개 절 포함 입력의 `NEEDS_SELECTION`, 1건 `노션으로 여행 일정표 꾸미기` `0.21`은 문구 보강 후 재측정에서 `0.05 INVALID`, 8/8 경계 재검증 통과).
- **목표 보조 생성·검증과 폴백**은 한국어·한영 혼합 2~40자, 영어 전용 2~100자를 적용한다. 단, AI가 새로 생성해 반환하는 영어 후보(`recommendedGoals[].title`)와 Q&A 합성 `interpretedGoal`은 `FOCUSON_ENGLISH_GOALS_100_ENABLED=false`(기본값)일 때 40자 상한을 유지하고, Backend가 100자를 켠 뒤 AI 환경 변수도 `true`로 전환하면 100자를 반환한다. 화면 분석·프로필·학습 정리·직접 입력 원문 보존은 항상 100자 영어 목표를 수용한다. `_fallback_profile`은 원래 목표와 답변이 상한을 넘어도 원래 목표의 핵심을 함께 보존한다.
- clarify 서비스 키 검증은 [PR #575](https://github.com/What-a-move/FocusOn/pull/575)의 구현을 사용한다.
- **운영 불필요 코드·의존성 정리**: `AI/streamlit_app.py`, `AI/demos/`, `AI/src/models/laya_client.py`, `AI/tests/test_streamlit_app.py`, `AI/tests/test_learning_summary_streamlit.py`를 제거하고 `AI/requirements.txt`에서 `streamlit`·`laya`를 `AI/requirements-eval.txt`로 분리했다.
- 계획: [goal-nonstudy-filter-and-en100.md](plans/goal-nonstudy-filter-and-en100.md). 상세 결정: [DECISION_RECORD.md](DECISION_RECORD.md).

## 2026-12-09 목표 구체화 내부 API 서비스 키 인증 적용 (#573, `fix/573-ai-clarify-auth`)

- `POST /internal/v1/goals/clarify`에 인증이 없어 키 없이 Claude 호출을 유발할 수 있던 문제를 고쳤다. `require_backend`를 `AI/src/api/auth.py`로 옮겨 `routes.py`와 `goal_routes.py`가 함께 쓰고, clarify 전용 라우트가 본문 검증 전에 서비스 키를 확인한다.
- Backend `GoalAiClient`는 이미 같은 `FOCUSON_AI_API_KEY`로 Bearer를 보내므로 Backend 변경은 없다. 키 없음·틀린 키 401 테스트를 추가했고 AI 테스트 651건이 통과했다.
## 2026-12-09 보류→딴짓 오판 감소: 수정 라벨 MLP(`e5-base-activity-38864`)로 교체 (#574, `chore/574-ai-e5-mlp-relabel`)

- **모델 교체**: `combined_v13`(39,384건, 수정 전 라벨 + 동음이의·긴 본문 합성 증강 528건)을 같은 Two-Branch MLP 구조·9,530차원 특징·학습 설정(seed 42)으로 **`FocusOn_relabel_v3`(라벨 기준 `label-policy-2026-12-08`) 38,864건**에 다시 학습한 헤드(`a4d95ff8`)로 바꿨다. 합성 증강은 넣지 않았고, 시험셋 A와 URL이 겹치는 학습 행 102건은 데이터셋을 만들기 전에 뺐다. `relabel_v2`는 v1에서 R2(IT 업계 뉴스 → 보류)를 놓친 AI 합성 뉴스 12행을 고친 판이다(같은 제목이 다른 행에서는 이미 보류였다). `relabel_v3`는 여기에 R2로 공부→보류가 된 본문(CHROME_DOM) 100행을 "본문 대부분이 구현·설계·장애 대응 설명이면 공부" 기준으로 다시 판정해 11행을 공부로 되돌린 판이다(TaxJiKim·RE:LIFE 회고, Rust 소유권, jcenter 이전 등). 같은 글의 탭 제목 행은 제목만으로는 알 수 없어 보류로 둔다. 판정 코드·특징·게이트(딴짓 문턱 0.60 포함)는 바꾸지 않았다.
- **교체 이유**: 수정 전 라벨로 학습한 모델이 AI 뉴스·IT 업계 소식 같은 보류 화면을 딴짓으로 판정했다. 긴 본문 증강은 쇼핑·게임 단어가 들어간 기술 문서를 딴짓으로 판정하게 만들었다(증강 제거 실험에서 기술 대조 6건 중 공부 판정 3/6 → 6/6). eval-600은 보류 150건 중 149건이 위키 동음이의 문서이고 그 오답을 보고 만든 특징·증강이 들어가 있어 독립 평가로 보지 않는다.
- **제품 경로 실측 (평가 5,800건, 수정 라벨 기준, 교과 외 제외 IT 범위)**: 보류→딴짓 **34 → 11건**, 공부→딴짓 0건 유지, 딴짓 탐지 1,269건 중 **702 → 684건(−1.4%p)**, 정확도 84.98 → 84.84%. 평가셋별(이전 → 이번): 시험셋 A 83.5 → 83.0%(보류→딴짓 11 → 4, 딴짓 탐지 480 → 457), AI 평가 85.6 → 90.8%(10 → 1), AI 신규 84.6 → 90.5%(10 → 4), 위키 83.7 → 84.7%, 딴짓 92.5 → 94.0%, 맥 데스크톱 96.1 → 94.5%, 프론트·백엔드 87.8 → 84.1%, 교과 외 83.9 → 75.2%(공부→딴짓 10 → 15). `relabel_v2` 헤드와 비교하면 보류→딴짓·공부→딴짓은 같고 딴짓 탐지 682 → 684건, 프론트·백엔드 83.3 → 84.1%다.
- **안정성 (90% 표본 5회)**: IT 범위 공부→딴짓 5회 모두 0건, AI 평균 89.4~90.9%(배포 86.6%), 343 전체 76.7~78.4%(기준 75.2% 이상).
- **딴짓 문턱 0.80 검토 후 미적용** (`relabel_v2` 헤드로 측정): 학습 데이터 검증 분할 규칙으로는 0.80이 선택됐고 제품 경로에서 보류→딴짓 11 → 8건이었지만 딴짓 탐지가 682 → 661건으로 줄어 적용하지 않았다. 딴짓 탐지를 낮추는 문턱 조정은 하지 않는다.
- **남은 하락**: 프론트·백엔드 −3.7%p는 대부분 탭 제목만 있는 기술 블로그 글을 보류로 판정하는 경우다. 탭 단계의 보류는 본문 단계에서 다시 판정되므로 알림은 울리지 않는다. 학습 데이터의 블로그 호스트 탭은 공부 1,913건 · 보류 430건으로 치우침이 없고, R2로 보류가 된 탭 제목 97건도 제목만 봐도 회고·에세이·제품 소개라 라벨은 맞다. 서술형 기술 본문 4건 중 1건(카드 롤링 애니메이션 최적화)은 `relabel_v3`로 공부로 돌아왔다. 시험셋 A의 딴짓 탐지 감소(480 → 456)도 후속으로 원인을 본다. 교과 외(비IT)는 목표 분야를 IT로 권장하는 현재 범위에서 감수한다.

## 2026-12-08 보류→딴짓 동음이의어 오판·긴 본문 중간 사각지대 및 동시 20건 E5 락 대기 개선 (#564)

- **1단계 화면 활동 분류기 `combined_v13` (`e5-base-activity-39384`, Two-Branch MLP 헤드 `c6572c40`) 업그레이드 (`AI/src/models/screen_activity/{evidence.py,activity.py,model/*}`, `routes.py`)**:
  - **동음이의어·다의 색인 오알림 해소 (`evidence.py`)**: 스포츠·영화·음악·화폐 항목이 나열된 한·영 동음이의어 문서가 `OFF_TASK`(0.95+)로 과신 오판되던 문제를 해결하기 위해 언어·호스트 중립 동음이의·다의 색인 신호(`DISAMBIGUATION_PATTERN`)를 추가하고 평가셋과 완전히 분리된 한·영 다분야 동음이의어 학습 표본 360건을 보강했다.
  - **긴 본문 중간 구간 사각지대 해소 (`activity.py`, `evidence.py`)**: `max_length=192` 앞부분과 `[-650:]` 끝부분만 인코딩해 `1,100~2,000자` 화면의 중간 구간(`[600:1350]`)을 E5가 보지 못하던 문제를 해결하기 위해, `len(text) > 1100`일 때 중앙 650자 윈도우(`middles`, scale `0.35`, 총 `9,530`차원)를 동일 단일 배치 `embed()` 호출에 포함하고 긴 본문 중간 여가·쇼핑 신호(`INTERIOR_LEISURE_PATTERN`) 및 외곽 학습·중간 이탈 충돌 신호를 추가했다(`장바구니 재고 락` 같은 기술 명사 단독 오탐 제외).
  - **Two-Branch 경량 MLP 헤드 및 학습 풀 정제 (`39,384`건, 실데이터 `30,656`건 `77.84%`)**: 고정 `intfloat/multilingual-e5-base` 위에서 Dense 분기(`3,386 → LayerNorm → 256 → 128 → 3`)와 Sparse 분기(`6,144 → 3`)를 분리 정규화한 `TwoBranchHead`로 교체하고, 학습 풀에서 라틴(`Lorem Ipsum`, `loremipsum.io`, `lipsum.com`) 6건·비한영 외국어 표기 16건·`simple.wikipedia.org` 40건 및 시험셋 URL 중복(`phaseA` 92건, 독립 600건 평가셋 중복 3페이지 4건)을 전량 제거해 **독립 600건 평가셋과의 중복 0건(`0/600`)** 을 검증했다.
- **동시 20건 E5 락 대기 병목 해소 (`AI/src/models/screen_activity/{deadline_lock.py,activity.py,goal_match.py}`, `routes.py`)**:
  - `DeadlineLock.run_batched`(기본 `max_batch_size=4`)를 도입해 동시 유입된 Stage 1 분류 요청과 Stage 2 목표 매칭 E5 요청을 마감순으로 묶어 단일 스레드풀 배치 추론으로 처리하고, 대기 중 이미 예산을 소진한 요청은 실행 전 즉시 건너뛰며 점유 시간 EMA는 배치 크기로 나눈 건당 상각 시간으로 기록한다.
  - `ScreenEncoder.embed`에 **원문을 메모리에 보관하지 않는 SHA-256 다이제스트 키 기반 LRU 임베딩 캐시(최대 1,024건)** 와 다중 서브배치(`>16`개) 길이 정렬을 추가해 패딩 낭비와 Stage 1→2·스크롤 재호출 중복 연산을 줄였다.
- **실측 결과 (`v12` → `v13`)**:
  - **기존 13개 평가셋 평균 `88.74% → 91.06%`(+2.32%p)**, `STUDY_344` 공부→딴짓 **0건** 유지: 맥 데스크톱(124) `91.1 → 96.0%`(오알림 **0건**), 343 데스크톱(88) `94.3%`, 위키(288) `81.9 → 87.2%`(오알림 `1 → 0건`), 브라우저A(4111) `81.4 → 83.4%`, AI 410 `87.8 → 89.8%`, AI 신규(169) `89.3 → 92.3%`, 프백 신규(246) `87.0 → 87.8%`, 알고리즘(171) `98.8 → 99.4%`, 딴짓(67) `94.0 → 95.5%`, 라이브(12) `91.7 → 100.0%`, 교과 외(161) `79.5 → 83.9%` (`유튜브 49`만 `100.0 → 95.9%`).
  - **독립 600건 평가셋(학습 중복 `0/600`)**: 정확도 `91.83%(551/600) → 98.83%(593/600)`(**+7.00%p**), Macro F1 `89.17% → 98.62%`, 원시 ECE `4.59%p → 3.42%p`, `STUDY→OFF_TASK` **0/300** 유지, **`UNCERTAIN→OFF_TASK` `39/150(26.0%) → 3/150(2.0%)`**(`0.95` 이상 과신 오판 `13 → 0건`), 동일 도메인 경계 쌍 `251/298 → 294/298`; 긴 본문 중간 딴짓 스트레스 12건 감지 `5/12 → 12/12`.
  - **로컬 CPU(4스레드) 동시 20건 부하**: 서로 다른 긴 `CHROME_DOM` 공부 요청 20건(+JEV 250ms·FAR 20%) burst에서 락 획득 `41 → 13회`(-68.3%), 락 대기 p95 `3.75초 → 2.26초`(-39.6%, 혼합 트래픽 `2.37초 → 1.30초`), 전체 p95 `4.18초 → 3.55초`, 내부 마감 Stage 2 스킵 **`2건 → 0건`(20/20 완주)**.
- **학습 데이터 출처 대조 요약 (`v12` 39,019건 / `v13` 39,384건 vs 독립 600건)**:
  - `v12`는 16개 풀·564개 고유 `urlHost`(실데이터 10개 풀 30,812건: `real_browser_v2` 17,502, `real_bulk` 6,591, `real_tabs` 2,081, `real_wiki` 1,694, `real_algo` 1,334, `real_unc` 547, `real_train` 469, `real_macos_desk` 336, `real_v11_reinforce` 258 / 합성 6개 풀 8,207건: `ai_curriculum_fix2` 2,632, `front_v3` 1,668, `back_v2` 1,191, `unc_v2` 1,173, `offtask_v3` 855, `ai_v2` 593, `gapfill_v2` 95)로 구성되어 있었다.
  - 독립 600건의 GitHub 24개 저장소(`295`건)·`docs.python.org`(`3`건)·`thealgorithms.github.io`(`2`건)는 `v12`/`v13` 모두 **저장소·URL·제목 중복 0건**이며, 위키백과(`300`건)에서 `v12`와 제목/URL이 겹쳤던 3페이지(`007 (동음이의)`, `Awesomenauts`, `?=`)는 `v13` 학습 풀에서 완전 제외해 `v13` 기준 **전체 `0/600` 중복**이다.

## 2026-12-08 #527 목표 구체화 영어 출력 검증

- 최신 dev의 #547 목표 원문 보존, 한영 혼합 언어 판정 및 질문·프로필 폴백을 사용한다. 영어 질문 미리보기와 프로필 주제에 비라틴 알파벳이 섞인 경우를 검증한다.
- [작업 계획](plans/english-goal-output.md) · [PR #527](https://github.com/What-a-move/FocusOn/pull/527)

## 2026-12-08 다른 공부(FAR) 학습자료 확신도 가드 및 CPU 동시요청 마감순 락 (#558)

- **FAR 누수 차단 (`AI/src/models/screen_activity/goal_match.py`)**: `MatchConfig.far_study_material_min = 0.50`을 추가했다. JEV가 다른 주제(`different_study_topic >= 0.65`)라고 답해도 학습자료 확신도(`study_material`)가 0.50 미만이면 FAR로 보지 않는다. 그 경우 기존 `not_study_max = 0.20` 규칙에 따라 `UNRELATED` 또는 `UNCERTAIN`이 된다. JEV 응답 누락(NaN)은 기존 동작을 유지한다. 본문 재분류(`_needs_body_study_check`)도 같은 조건일 때만 실행한다.
- **마감순 락 · Stage 1→2 임베딩 재사용 · Fast-fail · CPU 스레드 고정 (`AI/src/models/screen_activity/{deadline_lock.py,activity.py,goal_match.py}`, `main.py`, `routes.py`)**:
  - 앱 E5 락을 `DeadlineLock`(마감순 대기열 + 락 점유 시간 EMA 추적)으로 교체하고, Stage 1 진입 시 대기열 예상 지연이 남은 예산을 초과하면 즉시 `ANALYSIS_TIMEOUT`으로 빠져 연쇄 타임아웃을 방지한다(이미 Stage 1을 마친 Stage 2 요청은 Fast-fail하지 않음).
  - `ScreenEncoder.features`가 긴 화면(`>720자`)의 제목·본문·끝부분을 단일 배치로 인코딩하고 Stage 1 임베딩을 Stage 2 `compute_e5_scores`에 전달해 중복 연산을 제거한다(`TAB_META`는 쿼리 캐시 히트 시 Stage 2 락 획득 0회). CPU 환경에서는 `torch.set_num_threads`(기본 최대 4, `AI_TORCH_NUM_THREADS`) 및 `set_num_interop_threads(1)`로 스레드 경합을 제한한다.
  - `activity.py`(`AI_ACTIVITY_TEMPERATURE`, 기본 `1.0`)와 `beta_decision.py`(`AI_OFF_TASK_CONFIDENCE_MIN`, 기본 `0.60`)에 보정·비대칭 문턱 설정 훅을 추가했으나, `v12` 독립 검증 3,050건 실측에서 `T=1.70`(ECE `0.0334 → 0.0191` 개선되나 13셋 평균 `88.74 → 86.54%`) 및 `off=0.80`(`88.74 → 87.38%`, 딴짓 탐지 `92.0 → 89.6%`)이 모두 정확도를 낮춰 기본값은 기존 최적값(`1.0` / `0.60`)을 유지했다.
- **실측 (`combined_v12`)**: 실제 TypeSafe JEV 238회 기준 딴짓 누수(`Subnautica 2 guides`, study_material 0.04)가 `RELATED/FAR → UNRELATED`로 바뀌었다(진짜 다른 과목 공부 80건 FAR 유지 78/80, 픽스처 20/20). CPU 2스레드·가짜 JEV 250ms burst 실측에서 단건 긴 `CHROME_DOM` `519.2 → 423.4 ms`(-18.5%), `N=5` p50 `1.86 → 1.27초`, `N=10` 성공 `7/10(30% 타임아웃) → 10/10(0% 타임아웃, p50 3.43 → 1.91~2.18초)`, `N=20` 성공 `4/20 → 10/20`(타임아웃 `80% → 50%`), Stage 1 확률 출력은 소수점 5자리까지 동일.
- 함께 측정한 OFF_TASK 전용 문턱(0.70~0.90)·온도 보정, 매칭 문턱(0.72 → 0.70/0.68) 하향은 개선이 없어 적용하지 않았다(상세: [DECISION_RECORD.md](DECISION_RECORD.md) 결정 SA-004).

## 2026-12-08 화면 활동 분류기 `e5-base` `combined_v12`(실데이터 79.0%·실제 데스크톱 336건·39,019건) 적용 (#556)

- **실데이터 79% 전환 및 실제 macOS 데스크톱 OCR·`APP_META` 확충 (`AI/src/models/screen_activity/model/`, `routes.py`)**: 기존 `combined_v10`(41,571건, 실데이터 50.7%, `e5-base-activity-41571`)을 **`combined_v12`(39,019건, 실데이터 30,812건 78.97% / 합성 8,207건 21.03%, `e5-base-activity-39019`, head `b370a345`)** 로 업그레이드했다(미병합 `combined_v11` #552/PR #554 대체).
  - 학습 구성: 기존 정제 실데이터 + 누수 제거 도구/홈/검색 화면(유튜브 공부 검색 160건 상한) + 평가셋 분리 신규 `STUDY`·`UNCERTAIN` 보강 258건(`#secondary` 오른쪽 알고리즘 제외 확인) + 평가셋과 분리 수집한 실제 macOS 데스크톱 **336건**(기존 v1 61건 + 신규 v2 275건 = 실제 `DESKTOP_APP_OCR` 284건 + 최초 실제 `APP_META` 52건, 124건 평가셋 대비 최대 5-gram Jaccard `0.3281 < 0.45`)에 제한된 가중치의 합성 데스크톱/보호 앵커(비-VS Code `DESKTOP_APP_OCR` 5,785건·`APP_META` 592건·SNS/도구/타이머)를 결합했다(`LogisticRegression(C=20.0, alpha_desk=0.08, max_w_cap=4.0)`, `maxSampleWeight=3.717`, `nIter=120`).
  - 합성 데스크톱 100% 제거(`D1`, 합성 0건) 실험은 `343 데스크톱(88)`이 `93.2% → 80.7%`로 급락해 제외하고, 오알림 억제와 교차 앱 커버리지를 동시에 만족하는 `D8` 구성을 채택했다.
- **평가 결과 (`v10` → `v12`, 100% 전체 학습 및 90% 표본 5-시드)**:
  - 100% 전체 학습 13개 평가셋 평균 **`88.74%`**(역대 최고; `v10` `86.67%` 대비 **+2.07%p**, `v11` `88.55%` 대비 +0.19%p): 실제 맥 데스크톱(124) **91.1%**(`113/124`, **`UNCERTAIN 77.8%`, 전체 오알림 0건**, 공부→딴짓 0건, 프로덕션 `ActivityClassifier` 추론 일치 확인), 343 데스크톱(88) **94.3%**, 위키(288) **81.9%**(공부→딴짓 **0건**, 전체 오알림 1건), 343 전체 **76.7%**, AI 410 **87.8%**, AI 신규(169) **89.3%**, 프백 신규(246) **87.0%**(공부 재현율 **89.9%**, 오알림 0건), 알고리즘(171) **98.8%**, 유튜브(49) **100.0%**, 딴짓(67) **94.0%**, 교과 외(161) **79.5%**.
  - 90% 표본 5-시드 쌍 비교(`v11` vs `v12`): 343 데스크톱 `92.05 → 93.41%`, 위키 `81.88 → 82.85%`, 343 전체 `75.74 → 76.56%`, 딴짓(67) `92.24 → 93.73%`, 교과 외(161) `76.15 → 77.27%`, 맥 데스크톱 오알림 `2.0 → 0.8건`(맥 데스크톱 평균 정확도 `89.68±0.94% → 87.10±2.16%`).

## 2026-12-08 학습 정리 핵심 개념 요약·다음 할 일 개선 (#551, `fix/551-ai-learning-summary-copy`)

- **단일 호출 자연어 요약 및 다음 할 일 생성 (`AI/src/learning_summary_demo.py`, `AI/src/learning_summary_openai.py`, `AI/src/utils/bilingual_terms.py`)**: `learning-summary-mvp-v6`에서 Claude 단일 호출(`SummaryDraft`/`RepairDraft`)로 `keyConcepts`와 함께 `overview`·`nextStartPrompt`를 생성하고, 누락·검증 실패 시 자연스러운 한국어 해요체(조사 받침 반영) 및 영어 목표용 결정적 문장으로 폴백한다. 최소 유효 근거 2건(`INSUFFICIENT_DATA`), 전체 1,200자 제한(렌더·Backend OutputGuard 양쪽 확인)은 유지하며, 한·영 혼합 근거 개념명 검증과 원문 복사 방지(패러프레이즈) 프롬프트를 보강했다.
- **세부 개념(`coreTopics`) 우선 추출 및 복합 목표 분리 (`AI/src/models/screen_activity/goal_match.py`)**: `_concept_candidate_tiers`에서 `core_topics` → 복합 접속사 절 → `main_topic`·전체 목표 순서로 매칭해 다중 페이지 세션에서 서로 다른 하위 개념이 `main_topic` 하나로 합쳐지는 `INSUFFICIENT_DATA` 문제를 해소했다.
- 계획: [learning-summary-concise-next-step.md](plans/learning-summary-concise-next-step.md). 상세 결정: [DECISION_RECORD.md](DECISION_RECORD.md).

## 2026-12-08 JEV 검증 통과 사용자 목표 원문 보존 및 한·영 목표 보완 (#547, `fix/547-ai-jev-verified-goal`)

- **원문 보존 및 프로필 실패 Fallback (`AI/src/prompts/goal_prompt.py`, `AI/src/models/llm_client.py`, `AI/src/workflow/goal_assistance.py`)**: 직접 입력·수정 입력·후보 선택으로 JEV `CLEAR`를 통과한 목표는 `interpretedGoal`을 입력 원문 그대로 고정하고, Claude 프로필 생성 실패 시에도 `DIRECT_INPUT` 최소 프로필 초안으로 `CLEAR` 응답을 유지한다.
- **PR #527 영어 목표 지원 통합 + 한·영 혼합 목표·JEV 기준 보완 (`AI/src/analysis/goal_assessment_contract.py`, `AI/src/analysis/goal_analyzer.py`, `AI/src/config.py`, `AI/src/models/llm_client.py`, `AI/src/prompts/goal_prompt.py`)**: 활성 목표에 한글이 1자라도 있으면 `Korean`, 한글 없이 라틴 알파벳이 있으면 `English`로 판정하고, 2~40자 제목 길이 검증·영어 fallback 질문·`POST /internal/v1/goals/profile` 영어 출력 유지, `has_unclear_term` 일반 영단어 `false` 기준 및 `usable>=0.85 & spec>=2.00` 구간의 `clear_ordinal_confidence_min=0.40` 경계 보정을 반영했다.
- **검증**: Live JEV 30건 실측 및 재검증(`PostgreSQL B-Tree 인덱스 실행계획 실습` → `CLEAR`, `Solve 5 quadratic graph problems` → `CLEAR`, `수학 공부` → `NEEDS_SUGGESTION`, `Study math` → `NEEDS_SUGGESTION`, `ds 힙 정리하기` → `UNRECOGNIZED_TERM`)과 `AI/tests` 전체 pytest 통과.
- 계획: [jev-verified-goal-start.md](plans/jev-verified-goal-start.md). 상세 결정: [DECISION_RECORD.md](DECISION_RECORD.md).

## 2026-12-08 화면 활동 분류기 `e5-base` `combined_v10`(41,571건) 적용 (#548)

- **모델·인코더 업그레이드 (`AI/src/models/screen_activity/model/`, `setup_encoder.py`, `routes.py`)**: 기존 `intfloat/multilingual-e5-small` + 10,168건 분류기(`e5-activity-10168`)를 **`intfloat/multilingual-e5-base` + 41,571건 `combined_v10`**(`e5-base-activity-41571`, head `f4ec423c`)으로 교체했다.
  - 학습 구성: 실제 데이터 21,082건(**50.7%**) 포함(공개 웹·유튜브 크롤링 + 3라벨 균형 한/영 위키백과 + 평가셋과 분리 수집한 실제 macOS 데스크톱 앱 OCR 61건), VS Code 단축 정책 비대상 3,177건 제거, `LogisticRegression(C=20.0)` 및 소스·라벨 질량 균형 유지.
  - `setup_encoder.py`는 `intfloat/multilingual-e5-base` 고정 리비전(`d128750597153bb5987e10b1c3493a34e5a4502a`)의 검증된 스냅샷 6개 파일을 직접 복사·SHA-256 검증하고, 구형 `e5-small` 잔여 파일을 정리하도록 갱신했다.
- **오프라인·실제 평가 결과**:
  - 신규 실제 macOS 18개 앱 데스크톱 OCR 평가셋(124건): 정확도 **90.3%**(공부 인정 **96.8%**, 딴짓 탐지 **97.1%**, 공부→딴짓 **0건**, 딴짓→공부 **0건**).
  - 기존 기준셋(full-fit): 343 내 데스크톱 OCR **93.2%**, 위키 시험셋 **80.9%**(오알림 1건), 브라우저 시험셋 A **82.0%**, AI 410 **84.1%**, 프론트·백엔드 246 **84.1%**, 알고리즘 171 **98.8%**, 유튜브 49 **95.9%**, 딴짓 67 **95.5%**.
  - `ActivityClassifier` 추론 속도(Apple Silicon MPS): `TAB/APP_META` ~11.0 ms, 짧은 OCR/DOM(`≤720자`) p50 **35.7 ms**, 긴 OCR/DOM(`>720자`) p50 **55.5 ms**(배치 33.0 ms/건).

## 2026-12-01 학습 정리 2,400자 안전 선별 및 목표 보조 질문 즉시 Fallback (`fix/ai-summary-trim-and-question-fallback`)

- **학습 정리 2,400자 예산 선별 (`AI/src/learning_summary_openai.py`)**: `eligible_evidence`(중복·민감정보 제거, 최대 20건) 직렬화 길이가 2,400자를 초과할 때 HTTP 422 `INVALID_INPUT`으로 영구 실패시키지 않고, `_fit_evidence_to_budget`으로 2,400자 안에 들어오는 최대 접두 근거 집합(최소 2건)을 선별해 모델 호출·인용 검증(`e1..eN`)·`acceptedCount`를 일치시켰다.
- **목표 보조 FastAPI 즉시 Fallback (`AI/src/models/llm_client.py`, `AI/src/api/goal_routes.py`)**: `ClaudeGoalGenerationClient(..., wait_for_fallback_deadline: bool = True)` 옵션을 추가하고, 스트리밍 미리보기가 없는 FastAPI `POST /internal/v1/goals/clarify`(`get_goal_workflow`)에서는 `wait_for_fallback_deadline=False`를 사용해 Claude 병렬 2건이 모두 실패(429/5xx·스키마/말투 오류)하거나 중복 질문을 반환했을 때 10초 `asyncio.sleep` 없이 즉시 기본 질문(`_fallback_question`)을 반환하도록 개선했다. 기존 Streamlit 기본 동작(`wait_for_fallback_deadline=True`)과 `ModelConfigurationError` 즉시 전파는 유지한다.
- 계획: [ai-summary-trim-and-question-fallback.md](plans/ai-summary-trim-and-question-fallback.md). 상세 결정: [DECISION_RECORD.md](DECISION_RECORD.md).

## 2026-11-30 화면 분석 5초 응답 예산·병목 개선 및 관측성 보강 (#505, `fix/ai-analysis-5s-budget`)

- Backend `AnalysisAiClient`의 5초 타임아웃과 적극 모드 30초 포키 알림 기준 안에 `POST /internal/v1/analysis-runs`가 안정적으로 응답하도록 전체 내부 예산(`4.2초`, `AI_ANALYSIS_TOTAL_BUDGET_SECONDS`)과 단계별 조기 종료를 도입했다.
- **Stage 1 최우선 + Stage 2 타임아웃 정책(#497 정렬)**: Stage 1(1차 활동 판정)이 예산을 초과하거나, Stage 2(할 일 매칭 E5·JEV·지연 본문 `is_study`)가 남은 예산을 초과해 `MATCHED`·`FAR` 근거를 확보하지 못한 경우 모두 `UNCERTAIN / ANALYSIS_UNAVAILABLE`(`matchedGoalId=None`, `matchStatus=None`, `reviewEvidence=[]`)로 종료한다. `MATCHED` 근거를 이미 확보한 뒤 `reviewEvidence` 추출만 타임아웃된 경우에만 `RELATED / MATCHED`를 유지하고 `reviewEvidence=[]`로 반환한다.
- **JEV 재시도 가드**: `TypeSafeJevGoalMatcher.judge`는 1회 타임아웃을 `min(1.5, remaining)`초로 제한하고 잔여 예산이 `0.8초` 이상일 때만 최대 1회 재시도한다.
- **E5 중복 연산·락 병목 축소**: 목표 용어 쿼리 임베딩(`role="query"`)에 encoder별 bounded LRU 캐시(최대 512개)를 적용하고, 본문 단독 `is_study` 재분류(`classifier.predict`)는 `FAR` 후보일 때만 지연 실행하며, `activity_lock` 획득을 `asyncio.timeout`으로 보호하고 순수 정규식 처리인 `_extract_review_evidence`의 불필요한 락 점유를 제거했다.
- **관측성 보강(#504 로그 통일)**: `GET /health`(200·503 모두)에 `commitSha`(`APP_COMMIT_SHA` 또는 기동 시 `git rev-parse --short HEAD`)를 추가하고, `#504`의 판정 메타데이터 키(`contentSource`, `modelTop*`, `rule`, `decision`, `reasonCode`, `jevState`, `goalE5Max`, `goalJevMax`, `jevDifferentStudy`, `jevStudyMaterial` 등)를 기준으로 `stage1Ms`, `stage2Ms`, `timedOut`를 함께 기록한다(타임아웃·`ANALYSIS_UNAVAILABLE`는 `ai.call.fail`, 정상 완료는 `ai.call.ok`).
- 계획: [ai-analysis-5s-budget.md](plans/ai-analysis-5s-budget.md). 상세 결정: [DECISION_RECORD.md](DECISION_RECORD.md).

## 2026-11-30 할 일 근거 없는 공부 화면 판정 (#497)

- 분석 응답의 `RELATED`는 `MATCHED`·`FAR`만 보낸다. 근거가 부족한 공부 화면은 `UNCERTAIN`, JEV가 공부 자료가 아니라고 보고 할 일과도 맞지 않는 본문 화면은 `UNRELATED`다. 선택 입력 `screenType: SHORT_VIDEO`를 받는다. 판정 로그는 `ai.call.ok`에 남긴다. [결정](DECISION_RECORD.md), [로그 필드](api_spec.md)
- 검증: AI 테스트 549개 통과(LangSmith 추적 끔). 실제 E5 + 실제 JEV로 화면 817개를 탭 제목·본문 두 단계로 수정 전(dev `fd1b806e`)과 비교했다.
  - 새 규칙으로 딴짓이 된 화면은 3개(게임 공략 영상 2개, Not Found 1개)이고 공부 화면이 딴짓으로 바뀐 사례는 0개였다.
  - 합성 세트에서 자기 할 일 본문의 `MATCHED`는 57개로 같고, 이전 `RELATED + NOT_ENOUGH` 10개는 `UNCERTAIN`이 됐다.
  - 실제 YouTube 로그인 튜토리얼은 본문 4개 중 1개, 로그인 관련 쇼츠는 본문 8개 중 0개(제목 단계 1개)가 `MATCHED`였고 나머지는 `UNCERTAIN`이다.
  - VS Code OCR 예시 3개 중 로그인 컨트롤러만 `MATCHED`였다(JWT 필터는 JEV 0.54로 기준 0.55에 못 미침).
  - #501 방식으로 추출한 YouTube 일반 시청 페이지 본문 39건을 실제 E5·JEV가 연결된 AI API에 재입력했다. 오락·게임 공략 27건은 `UNRELATED` 22건, `UNCERTAIN` 5건이었다. 공부 영상 12건은 `RELATED + MATCHED` 1건, `UNCERTAIN` 10건, `UNRELATED` 1건이었다. 로그인 튜토리얼 4건과 둠피스트 공략 1건은 모두 `UNCERTAIN`이었다. 공부 영상의 `UNRELATED` 1건은 E5 활동 분류 단계에서 발생했다. 이 검증은 AI API 본문 재입력 범위이며 실제 세션 시간 집계는 확인이 남았다.

## Discord 화면 판정 검증 (#502)

- Discord 데스크톱은 메신저 보호 경로로 처리된다. Backend가 `PRIVACY_BLOCKED` / `SKIPPED`를 반환하며 AI에는 대화 내용이 들어오지 않는다. 학습 메신저 선택 여부는 Backend 이탈 집계에 적용된다. [#502](https://github.com/What-a-move/FocusOn/issues/502)

## 2026-11-30 topic-bank 방식 코드 정리 (#459)

- #377 병합 뒤 서버와 CI에서 쓰지 않는 topic-bank 매칭 코드(`topic_bank.py`, `topic_family.py`, `task_evidence.py`, `model/topic-bank.json`, `manifest.json`의 `topicBankSHA256`)를 지웠다. 기존 방식 평가 스크립트(`evaluation/build_topic_bank.py`, `evaluation/tech_family/`)도 함께 지웠다. 공부/딴짓 판정에 쓰는 `evidence.py`, `discovery.py`는 유지한다.
- 기존 방식 재현: #377 병합 직전 dev 커밋 `b6d9a2f`에서 실행한다 (`git checkout b6d9a2f -- AI`). [기존 평가 보고서](https://github.com/What-a-move/FocusOn/blob/b6d9a2f/AI/evaluation/tech_family/REPORT.md)
- 테스트는 `AI/tests/conftest.py`가 화면 전송을 꺼서, `AI/.env`에 TypeSafe 키가 있어도 실제 TypeSafe를 부르지 않는다. AI 테스트 512개 통과.

## 2026-11-26 목표 보조 지연·중복·문구 개선

- `CLEAR`·`NEEDS_SUGGESTION`·`NEEDS_SELECTION` 경로의 2차 JEV 사후 검증(`verify_generated`)과 후보별 `repair` 루프를 제거해, 1차 JEV 1회 + Claude 1회 생성으로 완료되도록 개선했다. 2차 JEV의 `preserves_user_intent`가 추천(좁히기)·분할(쪼개기)·프로필 확장과 충돌해 `NEEDS_QUESTION`으로 강등되던 문제와 6~9.8초 지연을 해소했다.
- `RecommendedGoalBatch`의 공백·대소문자 무시 중복 제목 검증, 결정적 중복 제거(`_validate_candidates`: 2개 이상 정상 반환, 2개 미만 `NEEDS_QUESTION` fallback 전환) 및 `goal_routes.py`의 `ValidationError` 502 방어로 HTTP 500을 차단했다.
- 질문·후보 프롬프트 및 출력 검증에 한국어 해요체 고정과 보기 전제 표현(`다음 중`, `아래에서` 등) 금지를 반영했다.
- `AI/README.md`에 Python 3.11+ 및 `uv` 실행 안내를 보강했다. (`screen_activity` 토크나이저 경고는 담당 팀원 영역으로 코드를 수정하지 않음.)
- 계획: [goal-clarify-fixes-PLAN.md](features/goal-clarify-fixes-PLAN.md). 상세 결정: [DECISION_RECORD.md](DECISION_RECORD.md).

## #29 화면 분석 근거 응답

- AI 내부 분석 응답은 매칭된 할 일과 정제 본문에서 확인한 학습 개념을 최대 1개 제공한다. [내부 계약](api_spec.md)
- #462: 학습 근거 라벨은 할 일 문구·프로필에서 나온 이름만 쓴다. 본문에서 잘라 낸 코드 식별자는 2026-11-30 팀 결정으로 뺐다. JEV는 구현에 필요한 정확한 API·구성 요소·동작을 설명하는 문서를 할 일 학습으로 평가한다. 합성 입력으로 민감해 보이는 이름 10종이 근거가 되지 않는 것을 확인했고, 코드 이름만 보이는 화면은 근거가 없다.
- AI 테스트 451개와 하위 테스트 27개가 통과했다. 실제 E5를 사용한 분석 API 검증에서 React DOM은 근거 1개를 반환했고 React 탭 제목과 SQL `FAR`는 빈 배열을 반환했다.

## 2026-11-26 encoder tokenizer 경고 (#361)

- 서버 시작 때 나오던 `fix_mistral_regex` 경고는 transformers 4.57.3의 오탐이다. 화면 분석 encoder는 `Metaspace` 분할만 써서 경고가 말하는 정규식과 무관하다. `fix_mistral_regex=False`로 경고만 껐고 토큰 결과는 같다.

## 2026-11-25 로컬 본문 근거 매칭 추가

- 2번 FAR 보완 위에 1번 본문 매칭을 적용했다. 같은 06·07의 비교 가능 151개 조합에서 세부 판정은 115/151에서 127/151로 올랐다. FAR 593/660에서 594/660, 같은 기술 FAR 0건에서 1건이었다. AI 테스트 450개와 하위 테스트 27개 통과.

## 2026-11-25 로컬 기술 계열 FAR 보완

- 저장 화면의 FastAPI 재현 975개 조합에서 다른 기술 FAR는 51/660에서 593/660으로 늘었다. 같은 기술 FAR는 0/171이었다. AI 테스트 448개와 하위 테스트 27개를 통과했다.

## 2026-11-25 기술 계열 오프라인 평가

- 기존 할 일 매칭에 기술 계열 FAR만 보충했다. 기존 51/660에서 600/660으로 증가했고, 세부 할 일 정답은 두 경우 모두 116/159였다. 같은 기술의 잘못된 FAR 6건은 Express 화면 2개였다. [결과와 재현](https://github.com/What-a-move/FocusOn/blob/b6d9a2f/AI/evaluation/tech_family/REPORT.md#세부-할-일-매칭과-기술-계열-far-결합)
- 01~05에서 기준을 고정하고 06·07을 채점했다. 기존 → 실험 기준 다른 기술 FAR 51/660 → 636/660, 세부 할 일 정답 116/159 → 65/164였다. [결과 및 재현](https://github.com/What-a-move/FocusOn/blob/b6d9a2f/AI/evaluation/tech_family/REPORT.md)

## 2026-11-25 DR-031 할 일 매칭 주제 목록 대조

- 선택한 할 일끼리만 비교하던 매칭에 고정 공부 주제 목록(2,782개) 대조와 본문 조각 판정을 더했다. 앱 창 제목은 매칭하지 않는다. [결정](DECISION_RECORD.md)
- 로컬 dev Backend·AI 왕복 5개 테스트 합계(맞음/엉뚱/놓침)가 480/106/55에서 544/80/17로 바뀌었다. AI 테스트 444개·하위 테스트 27개 통과.

## 2026-11-24 DR-030 할 일 매칭

- E5 활동 판정 이후 RELATED에서만 세션 목표와 프로필 항목을 비교해 `matchedGoalId`·`matchStatus`를 반환한다. 확정 목표의 초안이 없는 경우 `POST /internal/v1/goals/profile`로 Claude 프로필을 생성한다. [내부 계약](api_spec.md)

- 팀의 사람 검수에서 오판으로 보고했던 사례 중 AI가 만든 기대 라벨이 잘못됐고 실제 판정은 맞는 사례를 확인했다. 검수 전 합성 화면의 기대 라벨 불일치는 운영 정확도·오판율·머지 근거에서 제외한다. 실제 모델 평가 수치는 사람이 확정한 기대 라벨로 다시 산출한다.

> AI 담당자가 작업 시작 시 가장 먼저 읽는 문서다.
> 작업이 끝나면 현재 상태와 다음 담당자가 알아야 할 내용을 갱신한다.

## 2026-11-23 E5 화면 분석 API

`POST /internal/v1/analysis-runs`에서 10,168건 E5 활동 분류를 실행한다. 시작 시 체크포인트 검증 및 예열을 거친다. Backend envelope와 응답 필드 5개를 유지한다. 기존 화면 분석의 Kiwi·Qwen 경로는 온라인 API에서 제거했다. [실행 방법](../README.md#백엔드-화면-분석)

로컬 검증에서 AI 테스트 425개·하위 테스트 27개, 기존 Java AI 클라이언트 테스트 15개·실제 왕복 2개가 통과했다. 실제 가중치를 띄운 HTTP API에 고정 평가 화면 131개를 재생한 결과, 메타데이터와 본문 요청 232건이 기존 E5 판정과 일치했다. F1 연도 선택 목록의 카드번호 오탐도 기존 수정대로 해소했고 카드번호 차단을 회귀 검증했다.

## 목표와 페이지 관련성 비교 (#277)

- 11월 17일 A-1 목표 확장을 별도 로컬 Streamlit에서 평가한다. 목표와 화면은 평가자가 직접 입력하고, 고정된 모델·페이지·임계값으로 목표 한 줄과 확장 목록의 Hybrid 후보를 비교한다.
- OpenAI 실험은 `gpt-5-mini`와 `text-embedding-3-small`이 기본값이다. Upstage 실험은 `solar-mini4`와 Solar Embedding 2 query/passage를 사용한다. 두 실행 경로와 키 설정은 [AI 실행 안내](../README.md)를 따른다.
- 판정 화면에는 목표 생성 시간, 문단별 점수, 관련·무관 본문 비율과 CSV 다운로드가 있다. 분석 실패와 보호 화면을 분리해 표시한다. 운영 FastAPI 모델·공개 신뢰도·서버 알림은 기존 계약을 따른다.
- 로컬 비교 화면에서 Jev를 단독 또는 Hybrid와 함께 실행할 수 있다. 두 목표 조건에 같은 전처리를 적용하고, Jev 판정·선택지 확률·호출 수·처리 시간을 표와 CSV에 추가했다.

## 담당 영역

### 2026-11-08 베타 화면 판정 현재 상태

- AI 경로는 `POST /internal/v1/analysis-runs` 하나다. 입력 검증 뒤 Kiwi + Qwen Hybrid 판정을 동기 반환하고 과거 `/internal/v1/analysis-runs/analyze`는 제거했다.
- `FOCUSON_ANALYSIS_DECISION_MODE=candidate`에서는 미보정 후보 점수가 0.6 이상일 때 후보를 `decision`으로 반환하고 `promptVersion`에 `-uncalibrated`를 표시한다. 낮거나 없는 점수는 `UNCERTAIN`이다. 이 점수는 보정된 확률이 아니다. `AI/.env.example`은 베타 테스트를 위해 candidate를 명시한다.
- 앱·탭 메타데이터의 `UNRELATED`는 `UNCERTAIN`으로 유지하고 글자 기반 보완을 요청한다. 모델 실패는 `UNCERTAIN` / `ANALYSIS_UNAVAILABLE`; 제외·민감 입력은 모델 호출 전 409 차단이다.
- Desktop OCR은 `contentPayload.text`만으로 처리하며 `ocr.confidence`·`captureStatus` 누락 시 값을 만들어 넣지 않는다.
- `/health`는 실제 임베딩 요청과 2560차원 검증 결과를 알린다. 최신 dev의 Java Backend에는 AI API 호출 코드가 있지만 실제 모델·제품 알림 왕복은 미검증이다. 사용자 전달에 따라 AI는 0.6을 사용하며, 현재 dev Backend 코드는 0.75이므로 Backend 담당자의 변경과 통합 검증이 필요하다.
- 학교 Ollama의 합성 HTTP 40건 p95는 2.32초였고, DOM 20건 p95는 3.76초였다. DOM 경로의 3초 목표는 미달이며 동시 부하 및 제품 전체 성능은 검증되지 않았다. 실측 범위는 [SETUP 보고서](features/school-ollama-embedding-SETUP.md)를 따른다.

- 실제 HTTP FastAPI→Tailscale→Qwen 순차 합성 40건에서 p95 2.32초, 최대 4.04초, 3초 초과 2건이었다. DOM 20건 p95는 3.76초로 목표 미달이다. 측정 범위·제한은 학교 Ollama SETUP의 실측 절을 따른다.

- 2026-11-03 사용자 요청으로 AI용 Docker 배포 구성과 이미지를 제거했다. 배포 백엔드 호스트에서 학교 PC로 Tailscale 연결을 설정하고 실제 FastAPI 실행 위치와 호출 경로를 확인해야 한다.

- 학습 목표와 화면·페이지 정보의 관련성 판단
- OCR·페이지 텍스트 정제와 입력 품질 판단
- 페이지 이동·체류 시간을 이용한 목표 이탈 및 학습 흐름 분석
- MediaPipe가 클라이언트에서 계산한 상태값의 보조 분석
- 분석 결과의 상태값·점수·신뢰도 반환
- AI API 입력·출력 계약 관리
- 평가 데이터와 모델·프롬프트 품질 확인

## 기능별 PR 상태와 충돌 해소 기준

이 문서는 목표 보조 PR [#137](https://github.com/What-a-move/FocusOn/pull/137)과 학습 정리 PR [#138](https://github.com/What-a-move/FocusOn/pull/138)의 구현 상태를 함께 기록한다. 각 기능의 코드는 해당 PR 브랜치에 있으며 한쪽 브랜치가 다른 쪽 실행 코드까지 포함한다는 뜻은 아니다. 두 PR은 최신 dev를 각각 반영했고, 이 공통 문서는 동일하게 유지해 병합 순서에 따른 충돌을 피한다.

- 공개 목표 decision 4종·화면 개입 v1·Client별 OCR·개인정보 계약은 최신 dev 기준을 보존한다. 2026-11-03 Notion 조회는 404였으므로 새 제품 계약을 확정하지 않았다.
- #12 내부 clarityStatus 6종과 공개 decision 4종의 변환, 목표 길이 200자 내부 설정과 제품 2~40자의 정합성, 서비스 인증·Backend 연결은 후속 검증이다.
- #29는 합성 DOM 기반 생성 코어와 Streamlit 개발 시연 단계다. Desktop 개발 데모는 이 PR에서 제거했다. 실제 수집·최종 관련성·Server Worker/저장·제품 조회 통합 완료가 아니다.
- 원문 trace opt-in은 #12의 로컬 비민감 수동 테스트에 한정한다. 제품 로그 정책이나 실제 사용자 데이터 전송 허가로 사용하지 않는다.

### 목표 보조 #12 브랜치 구현 이력

- 2026-11-03 목표 보조 생성 제공자를 Claude로 변경했다(GA-038). 로컬 `CLAUDE_API_KEY`를 그대로 인식하고 Streamlit·FastAPI가 같은 어댑터를 사용한다. 합성 목표의 질문 스트리밍·프로필·추천 실제 호출은 모두 Schema 검증을 통과했다. JEV 판단값·Router·제품 API 계약은 변경하지 않았다. 기존 ChatOpenAI의 자동 생성 trace는 제거됐고 JEV·Laya 비교 trace는 유지한다.
- Claude 전환 검증: what-a-move에서 `pytest AI/tests -q --ignore=AI/tests/openai_test.py` 87개 통과(6.35초), 기존 Offline Router 15건 오류 0건. tracing을 끄고 실행했다. 미추적 `openai_test.py`는 import 시 외부 호출을 하므로 사용자 파일을 유지한 채 제외했으며 커밋하지 않는다.
- PR #160 충돌 해소: 최신 dev의 관련성 라우트와 버전 고정 의존성을 유지하고 생성 어댑터 교체 위치를 `src/api/goal_routes.py`로 옮겼다. 학습 정리의 별도 OpenAI 실험과 `demos/requirements.txt`는 변경하지 않았다.
- dev 동기화 후 최종 회귀: 같은 명령으로 **405 passed, 27 subtests passed(14.70초)**, Offline Router 15건 오류 0건. 처음 확장 실행은 로컬 Kiwi 의존성 미설치로 실패했으며 dev에 명시된 `kiwipiepy==0.23.1` 설치 뒤 전체 통과했다. PR은 [#160](https://github.com/What-a-move/FocusOn/pull/160)이며 dev 대비 수정은 AI 19개 파일로 제한했다.

- 이번 필드 정합성 변경은 `LANGSMITH_TRACING=false LANGCHAIN_TRACING_V2=false LANGSMITH_TRACE_RAW_GOAL_TEXT=false PYENV_VERSION=what-a-move PYTHONPATH=AI pyenv exec python -m pytest AI/tests -q`로 73개 통과를 확인했다. 모델은 Fake/Mock으로 검증했고 Backend·실제 모델 통합은 미검증이다. 최초 실행에서 로컬 `.env`의 tracing 설정으로 LangSmith 연결 실패 로그가 발생해 이후 검증에서는 tracing을 껐다. `.env` 값은 변경하지 않았다.
- 2026-10-25 #12 연동 필드: AI 내부 요청이 `goalText`, `conversationTurn`, `clarificationSessionId?`, `previousAnswers[{question,answer}]`를 수신·직렬화하고 정상 응답에 대화 ID를 그대로 반환한다. 추적용 내부 `requestId`와 이행용 이전 입력 별칭은 유지한다. 회차 0~2와 답변 수 일치·최대 2개를 검사하며 두 답변 뒤 직접 질문·Repair fallback 질문 모두 추가 생성하지 않는다. AI HTTP 경로의 SDK 재시도는 0이다. Backend의 공개 경로·ID 발급/소유권·목표 생성 연결·1초→3초 재시도는 미구현이며 해당 담당자의 후속 작업이다. 이번 기준은 사용자가 전달한 팀 메시지이며 Notion 연결 도구는 404로 최신 본문을 재확인하지 못했다.
- Issue #12에서 JEV 판단, Claude 구조화 생성, LangGraph 분기·1회 Repair를 결합한 학습 목표 설정 보조를 구현했다.
- `POST /internal/v1/goals/clarify`와 camelCase Pydantic 계약, 공통 422·502·503 오류 응답을 구현했다.
- 6개 `clarityStatus`, 후보별 JEV 검수, 전체 재평가, fallback, 로그 개인정보 제외를 Fake 기반 테스트로 검증했다.
- Offline 평가 Fixture와 명시적으로만 실행되는 JEV Live 평가 경로를 추가했다.
- 실제 JEV·Claude Workflow를 수동 확인하는 로컬 Streamlit 테스트 화면을 추가했다. 최초 `목표 저장`은 분석만 시작하고 `CLEAR` 결과의 최종 확인 후에만 현재 테스트 세션 메모리에 저장하며, 제품 저장소나 학습 세션은 변경하지 않는다.
- 로컬 목표 보조는 TypeSafe 공식 API의 `TYPESAFE_API_KEY`로 JEV 판단을 호출하고, Claude 공식 API의 `ANTHROPIC_API_KEY`로 구조화 생성을 호출한다. Vercel AI Gateway 설정과 우회 경로는 제거했다.
- Streamlit은 1차 JEV 판단을 먼저 표시하고, 사용자가 다음 단계 생성 버튼을 누를 때만 Claude 질문·추천·GoalProfile 생성과 후속 JEV 검수를 실행한다. 후보별 JEV 검수와 실패 후보 Repair는 최대 3개를 병렬 실행한다. 확인 질문은 Claude 생성 요청을 기본 2건 병렬 실행해 먼저 도착한 유효한 질문 하나만 사용하고, 이미 답한 질문은 제외한다.
- 질문 생성은 Streamlit에 실제 Claude 문구 초안을 스트리밍 표시한다. 5초는 성능 목표이며, 유효한 모델 질문은 즉시 사용하고 로컬 기본 질문은 질문 생성 시작 후 10초 이상 지났을 때만 사용한다. 두 호출이 일찍 실패하거나 기존 질문만 반복해도 기본 질문을 조기 표시하지 않는다. 설정·인증 오류는 바로 표시한다. 이전 OpenAI의 합성 목표 1회 Live 확인에서 첫 초안 1.933초, 최종 질문 2.748초였으나 최초 JEV 판단·화면 렌더링을 포함한 P95 지연과 실제 비용은 검증되지 않았다.
- Streamlit에서 질문에 답하면 답변 문구가 목표 입력값에 반영되고, 해당 문장으로 다시 판단한다. 목표 입력은 계속 편집할 수 있으며 검증된 `CLEAR` 결과를 사용자가 최종 확인하기 전에는 저장하지 않는다.
- Streamlit의 JEV 판단 결과는 확률·구체성 수치만 있는 JSON 대신 판단 항목, 값, 한국어 설명이 나란히 표시되는 표로 요약하며 원본 JSON은 펼침 영역에 유지한다. `CLEAR`의 최종 확인 정보가 생성된 뒤에도 같은 판단 표를 계속 표시한다.
- 목표 명확성 Router는 최초 구현의 4개 JEV 질문과 Score Threshold를 사용한다. 강한 `INVALID`·복수 목표·불명확 용어 판정 후 `is_usable_goal` 0.60, 구체성 신뢰도 0.45, 구체성 점수 2.00/1.00 기준으로 `CLEAR`·추천·질문으로 분기한다.
- 최초 JEV 판단의 영어 instructions와 criteria, snake_case state(`goal_text`, `selected_goal_text`, `clarification_answers`)를 복원했다. 질문 답변에 주제·활동·범위가 있으면 최종 GoalProfile과 추천 후보에 반영한다.
- Claude 공식 SDK `messages.parse`·`messages.stream`을 사용한다. 기본 모델은 `claude-haiku-4-5-20251001`, 최대 1,200 출력 토큰이며 OpenAI 전용 설정과 생성 의존성을 제거했다. `CLAUDE_API_KEY`도 인식하며 표준 `ANTHROPIC_API_KEY`가 우선이다.
- Streamlit 목표 입력 시 로컬 `convaiinnovations/laya-multilingual`도 JEV와 동일한 state·네 typed question으로 비교 판단한다. Laya는 비교 표에만 쓰고 실제 상태, Workflow, GoalProfile, 저장에는 연결하지 않는다. 최초 비교는 패키지 설치와 공개 체크포인트 다운로드가 필요하다.
- LangSmith 로컬 수동 테스트는 `LANGSMITH_TRACE_RAW_GOAL_TEXT=true`일 때 목표 원문·선택 목표·후속 답변을 표시한다. `goal_assessment_comparison` 부모 trace 아래에 JEV와 Laya 판단을 함께 남기며, 각 모델 output에는 현재 Router 상태가 포함된다. 이 설정은 로컬 테스트 외 환경에서는 꺼야 한다.
- 2026-09-28 로컬 Live 확인에서 Laya 호출·응답 매핑은 정상이나, 단일 목표 `React Query 캐시 무효화 구현하기`와 `Spring Security JWT 인증 구현하기`도 복수 목표 Noul이 각각 86.57%, 97.12%로 나왔다. 현재 기본 모델의 목표 분류 zero-shot 결과는 원시 실험값으로만 표시하며 JEV 확률과 비교하거나 정책에 사용하지 않는다.

### 학습 정리 #29 브랜치 구현 이력

- 2026-10-27 공개 DOM 단건 평가: 사용자 지정 Databricks MemCurrent 글을 브라우저 DOM에서 직접 추출했다. 본문 14,816자에서 캡션 등을 제거한 11,790자에 현재 전처리 규칙을 적용한 결과 120자 초과 문장 39개가 탈락하고, 후보 80개 중 앞 20개(1,136자)가 선택됐다. 핵심 episodic/derived memory 정의와 검색·조회 도구 설명이 누락됐다. 공개 글임을 표시한 별도 OpenAI 1회 응답은 8.29초 completed였으나 영문 근거에 대한 한국어 개념명이 문자열 기반 검증을 통과하지 못해 최종 FAILED였다. 제품 코드·전송 설정은 변경하지 않았다. 원문/거절된 출력은 보관하지 않고 `AI/evaluation/learning_summary_public_dom_2026-10-27.json`에 메타데이터만 기록했다.
- 2026-10-27 추가 평가: 서로 다른 합성 DOM 8건(각 허용 근거 3개)을 `learning-summary-mvp-v3`·gpt-5-mini low로 각 1회 호출했다. 8/8 READY, 개별 4.87~12.49초·평균 7.75초, 동시 2건 묶음 총 31.20초, 재시도 0. 공개 세 필드·최대 5개·1,200자 한도는 통과했지만 Python의 근거 밖 메모리 효율 보충, Git의 가능성 표현 단정·상세 지식 보충, 통계 개요의 행동 권유가 보였다. 의미 정확도 100%로 해석하지 않는다. 입력·전체 출력·검토는 `AI/evaluation/learning_summary_eight_results_2026-10-27.md`와 JSON에 기록했으며 생성 코드는 변경하지 않았다.
- 2026-10-27 #29 MVP 형식을 재확인했다. 공개 결과는 `overview`, `keyConcepts[{name,briefExplanation,sessionEvidence}]` 최대 5개, `nextStartPrompt` 한 문장으로 고정하고 전체 1,200자 한도를 유지한다. 퀴즈 `reviewQuestions`와 별도 추천 `recommendedConcepts`는 추가 필드로 거절한다. 생성 모델은 개요·개념의 내부 근거 연결만 반환하고 다음 시작 지점은 검증된 세션 개념을 재확인하는 한 문장으로 코드에서 만든다. 원문 복사 강제 대신 짧은 확인 내용을 사용한다.
- 이전 임시 worktree의 소스·Git 연결이 사라져 `586965a`에서 #29 브랜치를 `.handoff/learning-summary`에 복구했다. 이전 미커밋 작업을 모두 복원했다고 간주하지 않는다. 환경변수 또는 현재/기본 작업 폴더 AI/.env에서 키만 읽는 연결도 복구했다. #12 변경은 건드리지 않았다. 8503은 다른 프로젝트이므로 종료하지 않고 8504로 실행했다.
- 검증: `PYENV_VERSION=what-a-move PYTHONPATH=AI pyenv exec python -m unittest discover -s AI/tests -p 'test_learning_summary*.py' -v` 23개 통과. 합성 기본 입력으로 `gpt-5-mini` low 추론을 1회 호출해 5.77초 READY, 최종 세 필드와 근거 안의 다음 시작 문장을 확인했다. 로컬 Streamlit 8504 health=ok. 의미적 사실성 전체·실제 DOM 추출·Backend 연결 검증은 아니다.

## 현재 상태

### 완료된 작업

- AI 기본 디렉터리와 평가 디렉터리가 생성되어 있다.
- AI 전용 문서 구조와 기능별 템플릿을 구성했다.
- 공통 API 응답 초안은 루트 `docs/API_CONTRACT.md`에 정의되어 있다.
- 현재 활동 관련성 API, 분석 기준, Prompt 가이드를 초안으로 작성했다.
- 관련성, 학습 흐름, MediaPipe 사용자 상태를 분리된 기능으로 개발하는 방향을 정리했다.
- 현재 Notion의 목표 보조 4개 판정값, Client별 OCR 경로, `EXCLUDED`·`PRIVACY_BLOCKED` 분석 상태를 문서에 반영했다. 최근 7일 개인화 휴식은 P1 후보 초안으로 분리했다.
- Issue #3에서 AI 개발 불변 규칙, 다중 상태 모델, 데이터 수명, 평가 기준 문서 초안을 작성했다.
- Chrome DOM·Extension 내부 OCR과 macOS Desktop Apple Vision OCR 경로, ColPali 시각 콘텐츠 비교 실험 경로를 문서로 구분했다.
- 목표·논리 세션·회차·이벤트·시간 집계 계약을 `goal_session_spec.md`로 분리했다.
- 콘텐츠 감지·Chrome 내부 OCR·Desktop Apple Vision OCR·ColPali 입력 경계를 `content_acquisition_spec.md`로 분리했다.
- FocusSessionAgent, 피드백·개인화, 비동기 근거 기반 노트의 상세 계약 초안을 추가했다.
- Issue #16에서 PR #15의 최신 문서를 기준으로 MVP 이탈·카메라 정책, OCR `text`·`ocr` 입력, Hybrid 120건 팀원 보고를 문서에 반영했다. 이 문서화는 관련성·카메라 기능 구현 또는 팀의 최종 승인이 아니다.
- 2026-10-24 사용자 확정과 최신 화면 분석 문서를 기준으로 개입 `v1`의 연속/반복 조건·UNCERTAIN 구간 종료·5분 cooldown, 학습 정리 개념 객체 형식을 문서에 반영했다. Notion AI 분석 계약의 이전 수치와의 차이는 `docs/NOTION_SYNC_AUDIT.md`에 남겼으며 구현 완료를 뜻하지 않는다.

### 진행 중인 작업

- 루트 `docs/ARCHITECTURE.md`의 Desktop 중심 흐름과 Notion의 Extension 중심 기본안 차이 검토
- Server·Extension·공유 타입 담당자와 다중 상태 및 API 경로 검토
- 목표·세션·회차·이벤트 관계와 사용자당 동시 활성 회차 정책 검토
- Agent 도구 Schema·예산·Checkpoint 저장소 검토; 화면 판정 피드백 적용은 MVP 밖의 후속 기능
- 학습 노트 Queue·근거 Schema·재생성·삭제 정책 검토
- 기능별 PLAN·ERROR·REPORT와 GitHub Issue·PR 역할 정리
- ColPali 실행 위치와 개인정보·자원 예산 검토
- 카메라 MVP 로컬 분석과 AI 서버 입력 경계 확인

### 공통 통합에서 남은 작업 (#12·#29 내부 구현과 구분)

- #12 이외 AI 기능의 서버 진입점 및 제품 배포 연결
- 공개 계약과 내부 Schema 변환·서비스 인증·통합 검증
- OCR·페이지 텍스트 정제와 품질 판단 구현
- 규칙 기반 관련성 판단 구현
- 임베딩 기반 유사도 판단 구현
- LLM Fallback 구현
- Server 연동
- 성능·정확도 평가 자동화
- 목표·세션·회차·이벤트·집계 Schema 구현
- FocusSessionAgent 상태 그래프와 제한 도구 구현
- 화면 판정 피드백 저장·캐시·알림·집계 무효화 구현 (후속 기능, MVP 제외)
- #29 생성 코어의 Server 비동기 작업·저장·삭제 전파 연결
- 페이지 이동·체류 시간 기반 학습 흐름 분석
- MediaPipe 상태값 보조 분석
- YouTube 자막·PDF 추출 텍스트 연동

### 확인된 문서·코드 차이

- `packages/shared-types`는 Notion 기준 공개 상태 `RELATED`, `UNRELATED`, `UNCERTAIN`, `EXCLUDED`, `PRIVACY_BLOCKED`를 정의한다. 내부 AI 세부 상태는 API 경계에서 변환한다.
- Extension Manifest에는 아직 `activeTab`, `nativeMessaging` 권한이 없고 Content Script·Service Worker는 골격 상태다.
- Server에는 공통 응답·Access JWT·인증 5개 테이블의 Entity·Repository와 Google 교환·`auth/me`·요청 인증·초기 토큰 발급(Issue #49, PR #51, dev 병합 전)이 있다. 목표·세션·이벤트·AI 연동 코드는 없으며 refresh·logout·pairing API는 후속이다.
- #12 브랜치에는 목표 보조 API·모델·Workflow·테스트가, #29 브랜치에는 합성 DOM 학습 정리 코어·테스트가 있다. 다른 AI 모듈과 제품 통합의 구현 여부는 현재 브랜치의 실제 코드에서 확인한다.
- 목표 보조 #12와 학습 정리 #29는 별도 PR이다. 각 브랜치의 검증 결과를 제품 전체 또는 다른 브랜치의 완료 상태로 해석하지 않는다.
- 팀원 보고 Hybrid 99/120, Macro F1 0.732의 원자료·결합식·독립 holdout은 확인되지 않았다. 현재 `dev`에는 Hybrid 관련성 구현이 없다.
- 루트 아키텍처는 Desktop 화면 분석을 기본으로 설명하고, 최신 AI 기획은 Chrome DOM·Extension 내부 OCR과 macOS Desktop Apple Vision OCR을 Client별로 분리해 제안한다. 팀 합의 후 공통 문서를 갱신해야 한다.

## 현재 기술

- 언어: Python
- API 서버: #12 내부 FastAPI 구현, #29 제품 API 어댑터 미연결
- Schema 검증: #12·#29 Pydantic 사용, 공개 계약 변환 별도
- 테스트: #12 pytest, #29 unittest·Streamlit AppTest
- 모델: 임베딩 모델과 LLM 공급자 검토 필요
- 분석 대상: 화면·페이지에서 추출한 텍스트와 메타데이터
- OCR: Chrome Extension 내부 로컬 OCR과 macOS Desktop Apple Vision OCR의 독립 경로 제안; AI는 허용된 정제 텍스트만 평가
- 시각 분석: ColPali는 PDF·Canvas·이미지·슬라이드 대상 비교 실험 단계
- 카메라 분석: 선택 동의 기반 MVP 로컬 기능; 원본은 AI 서버로 보내지 않고 최소 상태 결과만 사용
- 원본 저장: 원본 화면·카메라 영상은 기본 저장하지 않음

## 예상 데이터 흐름

```text
Client별 사전 제외·권한 검사
  → Chrome DOM 우선 추출 → 부족할 때 Extension 내부 로컬 OCR
  → macOS Desktop 허용 화면 → Apple Vision OCR
  → 개인정보·품질 검사
  → Spring Server 인증·소유권·최신 버전 검증
  → AI 텍스트 정제
  → 규칙 기반 판단
  → 임베딩 판단
  → 애매한 경우 LLM 또는 FocusSessionAgent 판단
  → 관련성·흐름·행동 상태 분리
  → Server 결과 저장
  → Extension·웹 대시보드 상태·알림·기록 표시
```

## 반드시 지켜야 하는 조건

- 입력 데이터에 비밀번호·결제 정보·개인 메시지가 포함되지 않도록 확인한다.
- 원본 화면·카메라 영상을 기본 저장하지 않는다.
- OCR 실행과 원본 이미지 처리는 AI 서버 담당 범위에 포함하지 않는다.
- Server 또는 외부 ColPali로 원본 이미지를 전송하려면 현재 개인정보 결정 변경이 먼저 필요하다.
- 관련성 분석 API에는 체류 시간과 MediaPipe 상태값을 섞지 않는다.
- 학습 흐름과 사용자 상태는 별도 분석 기능으로 구현한다.
- 추출·분석·관련성·흐름·행동 상태를 서로 다른 필드로 관리하는 안을 검토한다.
- `OFF_TASK`만으로 `DRIFT_RISK`, 알림 또는 차단을 결정하지 않는다.
- 판단이 어렵거나 실패한 경우 목표 무관이나 이탈로 단정하지 않는다.
- 규칙이나 임베딩으로 충분히 판단 가능한 요청에는 LLM을 호출하지 않는다.
- 모델·프롬프트·임계값 변경은 `DECISION_RECORD.md`에 기록한다.
- 분석 결과에는 최소한 상태값과 신뢰도 기준을 포함한다.
- 오래된 목표·회차·탭 결과는 적용 전에 폐기한다.
- 같은 이벤트·세션 명령·노트 작업의 중복 처리는 멱등해야 한다.
- 목표 문장 수정은 화면 판정 정정 피드백으로 저장하지 않는다. 화면 판정 수정·삭제·개인화는 MVP에서 제공하지 않는다.
- 학습 시간은 Server가 계산하고 LLM이 추정하지 않는다.
- 학습 노트는 관찰 근거 없이 이해·해결 완료를 주장하지 않는다.
- 회차 종료와 시간 저장은 학습 노트 생성 성공에 의존하지 않는다.
- 기능 추가 전 `features/` 안에 기획서를 먼저 작성한다.
- `EXCLUDED`·`PRIVACY_BLOCKED`는 공개 `relation`의 비분석 상태로 처리하고 콘텐츠 payload를 AI에 보내지 않는다. 확인된 `EXCLUDED`에서 별도 동의·권한이 유효하면 로컬 카메라 분석만 허용하지만 집계·전송은 별도 승인 전 금지한다. 최신 제외 상태 확인 불가 또는 `PRIVACY_BLOCKED`에서는 화면·카메라 분석을 중지하고 타이머를 유지한다.
- 목표 보조는 사용자의 최종 확인 전 확정 목표로 사용하지 않는다.

## 작업 종료 시 갱신

- 완료·진행 중·미착수 작업
- 입력·출력 계약 변경
- 모델·프롬프트·임계값 결정
- 발생한 오류와 평가 결과
- 다음 작업과 선행 조건

## Issue #11 AI 구현 상태 (PR #43)

### 2026-11-03 dev 통합

- 목표 보조 PR #137의 실행 흐름과 화면 관련성 실험 경로를 보존한다. 목표 생성은 GA-038에서 Claude로 교체했다. FastAPI에 두 라우터를 연결하고 공통 스키마와 의존성을 통합했다. 목표 보조 내부 API의 서비스 인증과 공개 응답 변환, Backend 연동은 여전히 후속 검토 대상이다.
- 화면 관련성 UI만 제거했으며 목표 보조 Streamlit 테스트 화면은 유지한다. 실제 모델·Backend 왕복은 이번 통합 검증에 포함하지 않는다.
- 별도 임시 Python 환경에서 두 기능의 전체 회귀 363 passed, 16 subtests passed. 합성 입력·Mock 기반이며 실제 외부 모델 호출은 하지 않았다.

### 2026-11-03 FastAPI 실험 분석

- `POST /internal/v1/analysis-runs/analyze`에서 기존 입력 검증 뒤 Kiwi + Qwen Hybrid를 실행한다. `FOCUSON_ANALYSIS_DECISION_MODE=candidate`이면 후보를 decision으로 반환하고 promptVersion에 `-uncalibrated`를 붙인다. 메타데이터 무관 후보는 UNCERTAIN, 분석 실패는 UNCERTAIN/ANALYSIS_UNAVAILABLE이다. 미보정 confidence는 본문 RELATED에 `0.7 * decisionScore + 0.3 * relatedCoverage`, 본문 UNRELATED에 `unrelatedCoverage * (1 - relatedCoverage)`, 메타데이터 RELATED에 decisionScore를 쓴다. 점수 누락 시 null이며 베타 후보를 강등하지 않는다. 기본 safe 모드는 보정 confidence 누락 시 UNCERTAIN이다. 정식 수신 경로와 서버 소비 방식의 연동은 후속 작업이다. [상세](features/fastapi-relevance-analysis-REPORT.md).
- 합성 벡터 기반 전체 회귀 289 passed, 16 subtests passed. 실제 학교 Qwen은 Tailscale 호스트 DNS 실패로 호출하지 못했다. Backend 연동·confidence 보정은 남았다.

### 2026-11-03 Streamlit 화면 제거

- 사용자 요청으로 Streamlit 화면 및 UI 전용 테스트/의존성을 제거했다. 기존 Hybrid 분석 runner는 `evaluation/analysis_runner.py`로 보존했고 관련 테스트와 보정 CLI 참조를 갱신했다. FastAPI는 기존 수신·검증 경로이며 Backend 연결 및 분석 실행은 후속 작업이다.
- Kiwi 0.23.1을 시스템 Python과 프로젝트 Python에 설치하고 AI requirements에 명시했다. 프로젝트 Python의 AI 회귀는 284 passed, 16 subtests passed다. 실제 Qwen/Backend 왕복은 이번 회귀에 포함되지 않는다.


### 2026-10-29 FastAPI 수신

- `POST /internal/v1/analysis-runs`의 서비스 인증·수신·기존 Schema/Adapter 연결·목표/관측 대조·활성/제외/민감정보 검사를 구현했다. 응답은 `200 RECEIVED`, `analysisExecuted: false`. 저장·Queue·모델 호출은 없다. Client 공개 컬럼은 유지한다.
- 내부 request/goal/context/extractionStatus/선택 ocr envelope는 Backend 합의가 필요하다. `FOCUSON_AI_API_KEY` 필수. 실행법과 합성 예제는 `features/fastapi-reception-REPORT.md`를 따른다.
- 새 수신+화면 계약69건 통과. 실제 임시 Uvicorn HTTP에서 health/수신/OpenAPI200·미인증401 확인 후 종료했다. 전체 회귀는209 passed,75 failed(기본 환경 Kiwi 미설치),1 skipped,16 subtests passed다.
- 아래 10/28 이전의 "HTTP route 없음"은 이 작업 전 이력이다. 실제 Backend·분석기 연결과 공개 판정 응답은 계속 미완료다.

- 이 PR에는 AI 내부 입력 검증·전처리·관련성 분석, Streamlit 평가 경로, 공개 계약 변환/응답 검증 코드가 포함되어 있다. 실제 Server HTTP route와 Client 수집부터 결과 적용까지의 운영 왕복은 연결되지 않았다.
- 현재 실행 경로는 `graphless_hybrid`와 `streamlit_runner.compare_graphless`의 Kiwi + Qwen Hybrid다. 2026-10-28 미사용 Graph 분석기·생성 Prompt·OpenAI Client·ChromaDB 저장소·이전 7방식 비교/평가 CLI를 제거했다. 공용 벡터 수학은 `src/analysis/vector_math.py`로 분리했다. 고정 retrieval 지침·점수·임계값·입력/기대 라벨은 변경하지 않았다.
- 최신 전달 계약 기준 메타데이터는 RELATED만 확정한다. 그 외의 정상 관측은 Chrome DOM 또는 Desktop OCR로 확인하고, Chrome viewport OCR은 P1로 보류한다. DOM/OCR text 한도는 2,000자다. Client 캡처·민감정보 제거와 Server의 실행 문맥 제공은 각 담당 영역이다.
- 공개 응답 confidence 보정/독립 검증, 실제 Backend·Client 연결 및 비동기 결과 순서 검증은 남아 있다. 상세 범위와 기존 점검 기록은 `features/screen-analysis-contract-v1-REPORT.md` 및 `NEXT_TASK.md`를 따른다.

- Graph 분석기에만 있던 운영 후보의 이벤트 캐시/단계별 수집 callback은 현재 실행 경로로 이식하지 않았다. 현재 평가의 해시 기반 벡터 재사용과 제품 이벤트 멱등·역순 결과 적용은 별개다. Backend 통합 시 후자를 구현·검증해야 한다. 과거 Graph 평가 결과는 이력으로 남긴다.

### 2026-10-28 Graph 미사용 코드 정리 검증

- 임시 Python 3.11 환경의 전체 AI 회귀: 262 passed, 16 subtests passed. 실제 Qwen/OpenAI 요청 없이 HTTP Mock·합성 벡터·Kiwi·Streamlit UI를 검사했다.
- 기존 고정 48건을 삭제 전 HEAD와 정리 후 코드에 동일한 합성 벡터로 실행했다. 시간/삭제한 Graph 진단 필드를 제외한 라벨·점수·근거·커버리지·임베딩 입력 해시가 모두 동일했다. 실제 모델 정확도 재평가를 뜻하지 않는다.
- 기존 임시 Streamlit 의존성 경로의 소스가 없어 첫 UI 수집에 실패했고, 저장소 requirements로 별도 임시 venv를 구성해 전체 검사를 통과했다. 기존 .env·DB·LangSmith 파일은 변경하지 않았다.

### 2026-10-28 공유 입력 컬럼 정합성 점검

- Client → Server 기준은 `packages/shared-types/src/index.ts`의 `AnalysisRunRequest`다. AI는 `guardStatus` 필수(nullable), `sequence >= 1`, nullable `windowTitle`을 반영하며 내부 정규화 시 제목 null은 빈 문자열로 바꾼다. DOM/OCR 성공 요청은 본문 텍스트를 요구한다.
- `contentType`은 공개 요청에 없어서 Adapter가 출처 기반으로 `CHROME_DOM → WEB_PAGE`, 그 외 `UNKNOWN`으로 설정한다. `qualityScore`/`contentHash`는 전처리 산출값이지 Client 입력 컬럼이 아니다.
- Server 전용 `runId`·목표 버전·탐색/세션 문맥은 `VerifiedContext`로 들어오도록 설계되어 있으나 실제 Server route는 연결되지 않았다. Desktop OCR의 `ocr.confidence`·`captureStatus` 및 `extractionStatus` 전달 위치도 담당자 합의/연동이 남았다.
- 2026-10-28 회귀: 화면 계약 47 passed; Kiwi 평가 모듈 2개를 제외하면 158 passed, 1 skipped, 16 subtests passed. 전체 실행은 환경에 `kiwipiepy==0.23.1`이 없어 해당 75건이 실패했고, 임시 설치도 네트워크 제한으로 불가했다. 실제 모델/API 왕복은 하지 않았다. 상세는 `features/screen-analysis-contract-v1-REPORT.md`를 따른다.

- #29 합성 근거용 `generate_synthetic_evidence_summary`는 RELATED 선별·동의·중복·민감정보 검사를 거쳐 기존 합성 생성 검증을 재사용한다. 실제 사용자 데이터와 서버 HTTP 연동은 미완료다.


## 2026-11-27 E5 ∥ JEV 병렬 할 일 매칭 재설계 (`feat/ai-goal-match-jev-e5`)

- `ActivityClassifier`에서 2,700개 고정 `topic-bank.json` 로드 및 체크섬 검증을 제거했다.
- `AI/src/models/screen_activity/jev_goal_matcher.py`를 추가해 `제목 + 본문(최대 2,000자) + 세션 할 일 목록`과 `is_different_study_topic` 질문을 `AsyncTypeSafeClient.system_one`으로 3초 타임아웃·1회 재실행 정책으로 호출한다.
- `AI/src/models/screen_activity/goal_match.py`의 `match_goal_async`가 로컬 E5 스코어링과 JEV 판별을 `asyncio.gather`로 병렬 실행하고, 가중합(`w_jev=0.65`) + JEV 비토(`jev_veto_threshold=0.35`) 결합으로 `MATCHED` / `FAR` / `NOT_ENOUGH`를 결정한다. JEV 최종 실패 시에는 `NOT_ENOUGH`로 fallback한다.
- 검증: `PYENV_VERSION=what-a-move PYTHONPATH=AI:. pyenv exec python -m pytest AI/tests/test_goal_match_jev_e5.py AI/tests/test_fastapi_analysis.py -q` **51 passed** (Fake E5 / Fake JEV / TestClient 기반). `AI/evaluation/evaluate_goal_match_jev_e5.py --smoke --sweep` 정상 통과.
- JEV Live 검증 (2026-11-27): 합성 4건(`exact_match`, `same_domain_rival_subtopic`, `different_subject_far`, `multi_goal_selection`)을 `TypeSafeJevGoalMatcher`로 실제 호출한 결과 **4/4 통과**, 지연 시간 **158.3~380.2ms**(평균 217.4ms, 3초 제한 이내), 같은 도메인 다른 주제(`React Query` vs `React useEffect`, E5=0.88)에서 JEV가 `0.03`으로 비토하고 `different_study_topic=0.94`로 `FAR` 판정 확인.
- JEV 질문 개선 후 Live 검증 (2026-11-28): `is_different_study_topic` 기준에서 같은 기술 내 인접 주제를 `false`로 명시한 뒤 합성 6건 호출 결과 **6/6 통과**(160.0~247.0ms). 인접 주제 3건(`멀티헤드 어텐션↔위치 인코딩` 0.03, `React useState↔props` 0.04, `Git branch↔stash` 0.05)은 `NOT_ENOUGH`로 보류되고, 다른 기술 2건(`Spring JWT` 0.77, `Django` 0.96)은 `FAR`로 분리됨.
- JEV 클라우드 전송 민감정보 마스킹 (2026-11-28): `AI/src/models/screen_activity/cloud_sanitizer.py`를 추가해 `TypeSafeJevGoalMatcher`의 `state`와 `questions` 조립 전 API Key·Bearer/JWT·DB 접속 자격증명·`.env` 시크릿·이메일·전화·주민번호·카드·IPv4를 타입별 태그로 치환하고, PEM 개인키 또는 본문 40% 이상 과다 마스킹 시 JEV 호출 자체를 생략(`NOT_ENOUGH`)한다. 단위 테스트 포함 **56 passed** 및 마스킹 본문 JEV Live 호출(`0.90`) 확인.
- `#362 reviewEvidence` 대체 구현 (2026-11-29): `goal_match.py`의 `review_concept`가 `topic-bank.json` 없이도 `goal.profile`(`core_topics`, `main_topic`) 및 정제된 `goal.text` 핵심 구를 한국어 조사·단어 경계 정규식으로 본문(`CHROME_DOM`·`DESKTOP_APP_OCR` `SUCCESS`)에서 매칭해 정제 개념 1개를 반환하도록 구현했다. 전체 회귀 **57 passed**.
- 미검증: 로컬 `what-a-move` 환경 `scikit-learn` 미설치로 실제 `ScreenEncoder` 로드 테스트 미실행, 44건 평가 원자료(`results.csv` 등) 부재로 44건 정량 평가 미실행.
