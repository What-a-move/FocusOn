## 2027-01-01 S7z Looped MoE 배포 확인 및 타 전공 확장 후속 (`feat/ai-s7z-looped-moe-nonit`)

- `dev` 병합 후 EC2 재배포 시 `activity-head.pt`(4.75 MB, `headSHA256=63b482fd`) 무결성 검증 통과, `/health` 200, CPU `stage1Ms` 변화(~0.4 ms 이내)를 확인한다. (이상 시 `AI_OOD_LOOPED_MOE_ENABLED=false`로 즉시 `v13` 단독 롤백 가능)
- **Extension 전달 항목 (크롤링 검증 중 확인)**: `apps/extension/extension/shared/page-rules.ts`의 `CARD_NUMBER` 정규식이 학술·위키 문서의 13자리 ISBN(`978-89-...`)을 카드번호로 오탐해 본문 전송을 차단(`sensitive: true`)하는 현상을 확인했다. Luhn 체크섬 검증 또는 `ISBN` 예외 처리를 Extension 담당자와 협의한다.
- **타 전공 추가 고도화**: 현재 S7z는 비-IT 학습 데이터 0건(Zero-shot)으로 6개 전공 `89.1%`, 인문/법학 `77%`, `other_study` `81.8%`를 달성했다. 향후 역사·어학 유튜브 등 소량 비-IT 다전공 실데이터를 추가 학습할 때 생명·기계공학 LODO 봉인셋을 유지하며 85~90%+로 추가 개선하고, 비-IT 오픈 시점에 `/goals/clarify`의 `is_usable_goal` 개발자 전용 제한 완화를 함께 검토한다.

## AI 운영 환경 경량화 반영 (#588)

- 배포 스크립트는 기존 가상환경에 `pip install`만 실행한다. 운영 디스크 사용량에 반영할 때 깨끗한 운영 가상환경을 준비한 후 기존 서비스 절차로 전환하고 `/health`와 실제 분석 요청을 확인한다.
- Desktop DMG 크기는 이 측정 범위 밖이다. Desktop 패키지는 Electron과 정적 출력·네이티브 리소스를 담는다. 확인한 현재 정적 에셋은 코드에서 참조된다. 이전 정리 내역은 [Desktop 미사용 CSS·에셋 정리](../../apps/desktop/docs/features/unused-css-assets-cleanup-REPORT.md)에 있다.

## 2026-12-11 목표 길이 및 MVP 통합 QA (PR #585)

목표 보조 생성·검증은 한국어·한영 혼합 2~40자, 영어 전용 2~100자다. 화면 분석·프로필·학습 정리의 내부 수신 상한은 100자다.

- **P0 — 1단계 비-IT 공부 `OFF_TASK` 오판 해결 (`AI/src/models/screen_activity/`, 담당자 작업)**: 로컬 E5 목표 유사도로 `OFF_TASK → UNCERTAIN` 완화 기준 검토 및 평가(외부 JEV 전송 범위 변경 필요 시 `docs/DATA_PRIVACY.md` 및 Desktop #524 동의 고지 협의 선행).
- **단계적 100자 배포 순서**:
  1. AI #585가 `dev`에 병합·배포되면 AI 수신 경로(`/internal/v1/analysis-runs`, `/internal/v1/goals/profile`, `/internal/v1/learning-summaries`, 직접 입력 `clarify`)는 이미 100자 영어 목표를 수용하고, AI 생성 후보는 `FOCUSON_ENGLISH_GOALS_100_ENABLED=false` 기본값으로 40자 이하만 반환한다.
  2. Backend #597 운영 설정에 `FOCUSON_ENGLISH_GOALS_100_ENABLED=true`를 적용해 100자 영어 목표 저장을 켠다.
  3. 이어서 AI EC2 환경에도 `FOCUSON_ENGLISH_GOALS_100_ENABLED=true`를 적용해 41~100자 영어 추천 후보·Q&A 합성 목표 반환을 활성화하고, Desktop 실계정 통합 QA에서 한국어·한영 혼합 40/41자와 영어 100/101자를 확인한다.
- **배포 검증·후속**: #564 EC2 재배포 확인, #526 100자 영어 목표 실계정 확인, 이슈 #566 마무리.

## MVP 배포 전 clarify 인증 확인 (#573)

- PR #575 반영 후 EC2에서 Backend의 기존 서비스 키로 목표 구체화가 성공하는지 통합 QA에서 확인한다.

## 수정 라벨 MLP(`e5-base-activity-38864`) 배포 확인과 후속 (#574)

- `dev` 병합 후 EC2 자동 반영을 확인한다: `/health`의 `modelVersion: e5-base-activity-38864`, 동시 부하의 `stage1Ms`·`stage2Ms`·`timedOut: false`. 헤드 크기는 이전과 같다(약 3.7MB).
- 시험셋 A 딴짓 탐지 감소(480 → 457건)와 프론트·백엔드 탭 제목 판정 하락(87.8 → 84.1%) 원인을 분석한다. 학습 데이터 라벨은 맞으므로 평가셋에 맞춘 보강이 아니라 학습 구성 기준으로 접근한다.
- 실제 사용 분포로 판정 문턱을 맞출 별도 조정셋(실제 페이지)을 모은다. 평가셋으로는 문턱을 고르지 않는다.

## #564 `combined_v13` 및 동시요청 마이크로 배칭 EC2 배포 확인

- 본 브랜치(`fix/564-ai-disambig-midbody-batch-lock`)가 `dev`에 병합되면 EC2 `focuson-ai` 재배포 후 `/health`, `modelVersion: e5-base-activity-39384` 응답과 동시 부하 시 `stage1Ms`·`stage2Ms`·`timedOut: false` 로그를 확인한다.
- 남은 비-IT 교과목(`교과 외` 83.9%) 및 실제 Windows/macOS 데스크톱 추가 표본 확보는 후속 데이터 확장 단계에서 이어간다.

## #526 영어 학습 목표 배포 확인

- 배포 후 Desktop에서 영어 목표 입력부터 질문·추천·목표 저장까지 사용 흐름을 확인한다.

## 2026-12-08 화면 판정 남은 핵심 문제 (#558 측정 중 확인)

- **목표와 무관하게 1단계가 공부를 딴짓으로 확정하는 문제 (P0)**: 1단계 분류기는 목표를 보지 않고, `OFF_TASK`면 2단계(할 일 매칭) 없이 바로 `UNRELATED`가 된다. `combined_v12` 평가셋 공부 화면 3,635건 중 15건이 딴짓으로 판정됐고, 그중 8건이 비-IT 공부(임진왜란 위키·설민석 한국사·세계사 특강·중국어·토익 LC·히라가나·미생물학)였다(교과 외 공부 116건 중 6.9%). 확신도가 0.80~1.00이라 문턱으로는 막을 수 없다. 목표가 한국사·어학인 사용자는 실제 공부 중에 딴짓 알림을 받는다. 로컬 E5 목표 유사도로 `OFF_TASK → UNCERTAIN` 완화가 가능한지 측정하고, 외부 JEV 확인이 필요하면 `docs/DATA_PRIVACY.md`의 전송 범위(공부 판정 화면만) 변경을 팀과 먼저 합의한다.
- **목표와 정확히 맞는 공부도 3건 중 1건은 보류 (P1)**: 한글 목표 ↔ 영어 공식 문서 24쌍 중 16건만 `MATCHED`였다. 놓친 8건은 JEV 점수 0.19~0.56으로 매칭 문턱을 낮춰도 회복되지 않았고, 목표를 영어로 바꿔도 비슷했다. 확인된 원인은 본문 앞 보일러플레이트다(tutorialspoint BFS 페이지 본문 2,000자가 전부 사이드 메뉴, arXiv는 초록 없음). Extension `inspectPage`의 본문 추출에서 내비게이션·메뉴를 걷어내는 작업을 Extension 담당자와 협의한다.
- **문서 홈 화면의 FAR 정책 (P2)**: Bokeh·Helm·pytest 문서 홈처럼 평가셋에서 보류로 둔 화면 68건이 JEV 학습자료 확신도 0.9 이상으로 `RELATED/FAR`가 된다. 알림이 아닌 할 일 추가 제안(GOAL_ADD_PROMPT)이라 피해는 작지만, 문서 홈을 "다른 공부"로 볼지 정책을 정한다.
- **동시요청 한계**: 마감순 락으로도 CPU 2스레드 기준 4.2초 안에 약 8건이 상한이다. 운영 로그에 `ANALYSIS_TIMEOUT`이 늘면 인스턴스 CPU 확장 또는 대기열 상한(빠른 거절)을 검토한다.

## 2026-12-08 `e5-base` `combined_v12` EC2 배포 및 실측 후속 (#556)

- 본 브랜치(`chore/556-ai-e5-base-v12-classifier`)가 `dev`에 병합되면 `deploy_ec2.sh`가 `focuson-ai`를 재시작한다. 배포 후 `/health`, `ai.call.ok`의 `modelVersion: e5-base-activity-39019` 응답과 CPU `stage1Ms` 지연을 확인한다.
- 실제 데스크톱 OCR(`284`건)·`APP_META`(`52`건) 표본을 다양한 앱/레이아웃으로 1,000건 이상 추가 확보한 뒤 합성 데스크톱 비중 추가 축소 및 5-시드 분산 축소를 재검토한다.

## 2026-12-08 목표 보조 Desktop 전달 사항 (#547, `AI/` 외 경로)

- **Desktop `문장 수정` 후 질문 횟수 미초기화 (`apps/desktop/features/goal/GoalSetting.tsx` 84~87줄)**: `resetClarification()`이 `clarificationSessionId`와 `answers`만 비우고 `asked`를 `0`으로 초기화하지 않아, 질문 화면에서 `문장 수정`으로 돌아가 새 문장을 입력해도 이전 `asked`가 유지되어 2회 미만 질문에서 조기 `"질문을 모두 썼어요"` 분기로 빠질 수 있다. Desktop 담당자가 `resetClarification()` 내 `setAsked(0)` 추가 여부를 확인한다.
- **Desktop·Backend 목표 40자 제한과 영어 목표 UX (`apps/desktop/features/goal/GoalSetting.tsx` 338줄, `server/.../GoalService.java` 403~406줄)**: 입력창·DB는 `2~40자`로 제한되어 있으며 영어 문장도 40자 이내 입력은 정상 통과한다. 40자를 넘는 긴 영어 문장 허용이 필요하면 Product/Backend/Desktop 합의 후 길이를 상향한다.

## 2026-12-08 `e5-base` `combined_v10` EC2 배포 및 실측 후속 (#548)

- 본 브랜치(`chore/548-ai-e5-base-v10-classifier`)가 `dev`에 병합되면 `deploy_ec2.sh`가 `setup_encoder`로 `intfloat/multilingual-e5-base`(약 1.11 GB)를 설치하고 `focuson-ai`를 재시작한다. 배포 전후 EC2 루트 디스크 여유 공간(8 GB 환경)과 `/health`, `ai.call.ok`의 `modelVersion: e5-base-activity-41571` 응답 및 CPU `stage1Ms` 지연을 확인한다.

## 2026-12-08 학습 정리 Desktop·Backend 전달 사항 (#551, `AI/` 외 경로)

- **Desktop `StudyNote.tsx` `nextStartPrompt` 미표시 (`apps/desktop/features/notes/StudyNote.tsx` 112줄)**: 현재 `Notebook` 컴포넌트가 `{ overview, keyConcepts: concepts }`만 구조 분해해 렌더링하고 API로 내려주는 `nextStartPrompt`를 화면에 표시하지 않는다. 노트 상세 화면과 집중 리포트에 `nextStartPrompt` 표시 영역을 추가해야 한다.
- **Desktop `INSUFFICIENT_DATA` 안내 문구 (`apps/desktop/features/notes/StudyNote.tsx` 24줄)**: 현재 `INSUFFICIENT_DATA` 제목이 `'이번에는 학습 기록만 남겼어요'`로 되어 있어 정리에 필요한 학습 기록/근거가 부족하다는 안내가 분명히 드러나도록 문구 조정이 필요하다.
- **Backend / 배포 확인 (`server/.../LearningSummaryWorker.java`, EC2 환경)**: Backend(`MIN_EVIDENCE = 2`, `LearningSummaryOutputGuard` 총합 1,200자 제한)와 AI 계약은 변경 없이 정렬되어 있다. PR `#550`·`#551` 반영 후 EC2 AI 재배포 및 운영/스테이징 `ANTHROPIC_API_KEY` 잔액을 확인한다(로컬 `.env` 키는 2026-12-08 기준 HTTP 400 `credit_balance_too_low` 확인).

## 2026-12-01 학습 정리 2,400자 선별·목표 보조 즉시 Fallback 배포 후속 (`fix/ai-summary-trim-and-question-fallback`)

- 본 브랜치(`fix/ai-summary-trim-and-question-fallback`)를 `dev`에 병합해 EC2 AI 서비스에 반영한다. Backend·Frontend 계약 변경은 없다.

## 2026-11-30 화면 분석 5초 응답 예산 배포 및 실측 후속 (#505, `fix/ai-analysis-5s-budget`)

- **EC2 최신 dev 병합 및 AI 재배포**: `#504`·`#505`가 모두 `dev`에 병합된 뒤 EC2에 AI 서비스를 재배포하고, `GET /health`의 `commitSha`와 Stage 2 타임아웃 시 `UNCERTAIN / ANALYSIS_UNAVAILABLE` 응답 및 `#504` 통일 로그(`stage1Ms`, `stage2Ms`, `timedOut` 포함)를 확인한다.
- **배포 서버 실 E5 CPU 지연 시간 측정**: 배포된 EC2에서 `ai.call.ok`/`ai.call.fail` 로그의 `durMs`, `stage1Ms`, `stage2Ms`, `timedOut` 분포를 수집해 실제 E5 CPU 환경에서 5초 이내 응답률과 4.2초 예산의 적정성을 확인한다.
- **EC2 배포 트리거 확인 (인프라/배포 담당 전달 사항, `AI/` 외 경로)**: `.github/workflows/deploy-ec2.yml`의 변경 감지 경로에서 이전 배포(`fd1b806`) 시 `ai=false`로 AI 서비스가 재시작되지 않았던 원인을 점검하고, 필요 시 `deploy_ec2.sh`에서 `APP_COMMIT_SHA` 환경변수 주입 여부를 함께 검토한다.

## #497 후속

- Extension·Backend 담당: `screenType: SHORT_VIDEO` 전송·전달과 계약(Notion API 명세 포함) 확정. AI는 수신을 지원한다.
- Frontend·Backend 담당: 근거가 부족한 공부 화면이 `RELATED` 대신 `UNCERTAIN`으로 오므로 관련 시간이 줄고 판단 보류 시간이 늘어난다. 화면 문구와 리포트를 실제 세션에서 확인한다.
- AI: 관련 튜토리얼·VS Code 코드처럼 할 일과 맞는데 JEV 점수가 기준(0.55) 근처이거나 낮아 보류되는 화면을 모아 질문 문구·기준을 조정한다.

## Discord 보호 후속

- #502: Discord 데스크톱 사례는 메신저 보호 경로를 사용하므로 AI 모델 재현 대상에서 제외한다. 실기기 이탈 집계 확인은 Desktop·Backend QA에서 진행한다.

## 본문 근거 매칭과 기술 계열 FAR 후속

- 제목만으로 작업을 확정하는 경로를 새 화면에서 검증한다. Kubernetes 사례 두 화면의 같은 기술 FAR와 Service 오매칭은 사람 검수로 확인한다.
- 실제 Desktop·Extension과 Backend 왕복에서 FAR 안내와 응답 지연을 확인한다. [비교 결과](https://github.com/What-a-move/FocusOn/blob/b6d9a2f/AI/evaluation/tech_family/REPORT.md#본문-근거-매칭과-기술-계열-far-구현-비교)

## DR-030·031 할 일 매칭 검증

- 실제 클라이언트와 함께 할 일 매칭 정확도와 오판을 사람이 검수한 독립 표본으로 확인한다. AI 생성 기대 라벨과의 불일치는 검수 전까지 오판으로 집계하지 않는다. 0.80·0.81·0.90·0.93·0.01은 고정 실험 기준이며, 보류·불완전 본문에서 FAR를 반환하지 않는다.
- 분석 본문은 2,000자까지라 앞부분이 언어 목록·메뉴로 차면 할 일을 놓친다(영어 위키). Extension 본문 추출 위치는 Frontend Issue로 분리한다.
- 한국사 화면처럼 E5 활동 판정이 공부를 `UNRELATED`·`UNCERTAIN`으로 보면 할 일 매칭이 실행되지 않는다. 활동 분류기 개선은 별도 Issue로 분리한다.

## 10,168건 E5 API

팀 환경에서 로컬 모델을 설치하고 `/health` 확인 후 기존 Backend 주소 설정으로 연결한다. 실제 베타 세션에서 공부 시간당 오알림과 딴짓 누락을 측정한다.

## 병행 진행: 학습 정리 Issue #29

- #462 배포 후 실제 계정에서 할 일 용어가 보이는 메모와 문서를 차례로 열고, 서로 다른 할 일 개념 2개가 저장되어 학습 정리가 생성되는지, 1개뿐이면 `내용이 부족했어요`가 보이는지 확인한다.
- 분석 응답의 `reviewEvidence` 수신·저장을 Backend에 연결하고, 근거 2개 이상인 세션의 정리 생성 경로를 검증한다. [내부 응답 계약](api_spec.md)
- Chrome은 탭 제목에서 `RELATED + MATCHED`가 나오면 DOM 요청을 생략한다. 해당 경로에서 본문 근거를 확보하는 방식은 Extension 담당과 검토한다.

- 공개 영문 DOM 평가에서 확인한 우선 개선: 120자 초과 문장을 통째로 버리는 처리, 문서 앞부분 20개만 선택하는 처리, 표 제목·헤딩 조각의 근거 인정, 영문→한국어 개념명의 문자열 포함 검증을 재설계한다. 핵심 정의 보존·문맥 연결·다국어 근거 검증을 함께 평가하고 기존 민감값/근거 밖 생성 방어를 유지한다. 공개 글 단건 실험은 실제 사용자 화면 외부 전송 승인이나 Extension 연동 완료를 의미하지 않는다.
- 8건 평가 후속: `AI/evaluation/learning_summary_eight_results_2026-10-27.md`에서 Python의 근거 밖 설명 보충, Git의 가능성→단정 변화, 통계 개요의 권유 문장, 정형적인 다음 시작 문장을 검토한다. 이번에는 각 1회·총 8회 호출과 기록만 했으며 Prompt/생성 코드 수정은 하지 않았다. READY 8/8을 의미적 사실성 통과율로 오해하지 않는다.
- 2026-10-27 최종 형식은 `{overview,keyConcepts[],nextStartPrompt}`로 고정했다. 복습 퀴즈·별도 추천 개념을 MVP에 추가하지 않는다. 다음 시작 지점도 검증된 세션 개념 안에서만 안내한다. 코드 변경 시 추가 필드 거절·최대 5개·전체 1,200자·근거 밖 개념 배제를 회귀 검사한다.
- 복구한 실행 폴더: `/Users/kshi3430/what-a-move/FocusOn/.handoff/learning-summary`. 실행은 `PYENV_VERSION=what-a-move pyenv exec streamlit run AI/demos/learning_summary_streamlit.py --server.port 8504 --server.address 127.0.0.1 --server.headless true`. 키는 환경변수 → 현재 AI/.env → Git 기본 작업 폴더 AI/.env 순서다. 8503의 다른 프로젝트와 혼동하지 않는다.
- 이번 검증은 자동 23개·합성 OpenAI 1회 READY(5.77초)다. 실제 DOM·#11 관련성·Server·개인정보 승인·Desktop '이어서 집중하기' 제품 연결과 통합 검증은 후속 작업이다. 시연의 합성 입력 버튼은 제품의 수동 재생성 기능이 아니다.
- Branch: `feat/29-ai-learning-summary` (최신 `origin/dev`에서 분리; #12의 미커밋 변경과 격리)
- 현재 상태: Streamlit에서 DOM 계약형 합성 입력(pageType, title, text, ocr, 추출 상태·방식·버전)을 편집하고, RELATED 페이지의 서로 다른 문단을 허용 근거로 만드는 로컬 전처리를 구현했다. 사용자가 선택한 경우 해당 합성 근거를 OpenAI에 보낸다. 이전 형식 탐색 3회 뒤 출력 한도를 올려 재호출했고 기본 합성 DOM 입력에서 READY 결과를 확인했다.
- 다음 단계: 성공 응답과 근거 검증을 다양한 합성 DOM 입력으로 평가하고, 실제 Extension 추출 구현 시 제안 JSON 형식을 담당자와 대조한다. 이후 Server·AI 내부 요청 Schema와 서비스 인증을 담당자와 확정한 뒤 FastAPI 어댑터를 연결한다. Server 세션 ENDED/소유권/동의·30초 입력 마감·단일 Worker·20초 Timeout·1분/5분 재시도·보존/삭제를 구현하고 Desktop 조회 UI를 연결한다.
- 선행: #11 최종 관련성 결과, Server 세션/인증, Extension/Desktop 제외·추출 경로. Notion 기획은 `REVIEW`이며 미합의 API/ERD를 확정으로 취급하지 않는다.
- 후속 모델 선택: DOM 추출·실제 화면 데이터 연동 시 외부 제공자·지역·보존·학습 이용·사용자 고지를 논의하고 승인하기 전에는 제품 데이터를 외부 모델에 보내지 않는다. 현재 Streamlit 시험은 합성 입력만 대상으로 한다.

# AI 다음 작업

- [#277](https://github.com/What-a-move/FocusOn/issues/277)의 비교 화면으로 새 평가 사례의 목표 한 줄과 확장 목록 결과를 남긴다. 같은 모델·임계값으로 오판과 처리 시간을 비교한 뒤 새 데이터로 기준값을 검증한다. 제품 알림 지연은 Backend 통합 검증에서 별도로 측정한다.
- Jev의 초기 선택지 확률 기준 0.65를 합성·공개 사례에서 검토한다. 학습 화면을 무관으로 판정한 사례와 판단을 보류한 사례를 따로 기록하고 Hybrid와 비교한다.

- Backend 배포 환경에서 학교 PC 모델 주소를 실제로 resolve/connect 할 수 있는지 `/health`와 함께 확인한다. 최신 dev의 AI 호출 Adapter는 구현되어 있으나 배포와 실제 연결 확인은 남았다.

- 2026-11-08 `POST /internal/v1/analysis-runs` 단일 판정 경로, 베타 candidate 응답, 실제 모델 health probe, OCR 품질 필드 선택성을 구현했다. 최신 dev Backend의 호출부와 실제 AI 모델 왕복을 확인하고 AI의 0.6에 맞춘 Backend 변경과 실제 실행 환경의 AI·Backend 왕복을 확인해야 한다. Desktop→Server→AI→지속 이탈 알림 전체 왕복은 아직 검증하지 않았다. [결과](features/fastapi-relevance-analysis-REPORT.md).

화면 관련성 Streamlit UI는 2026-11-03 제거했다. Hybrid runner는 `evaluation/analysis_runner.py`에 유지하며, 목표 보조의 별도 Streamlit 테스트 화면은 유지한다.

## 가장 먼저 진행할 작업

- 작업명: Server Adapter에서 AI 단일 판정 경로를 실제 호출하고 전체 이탈 알림 왕복을 확인한다.
- 담당 영역: AI + Server + Desktop/Extension 계약 담당자
- 상태: AI 내부 경로 구현 완료. Backend Java 호출부는 구현됐고 실제 왕복은 미검증이다. `features/fastapi-relevance-analysis-REPORT.md` 참고.

## 현재 계약 기준

Client → Server 요청은 `packages/shared-types/src/index.ts`의 `AnalysisRunRequest`를 따른다. 본문은 `clientRunId`, `contentSource`, `observedAt`, `sequence`(세션·출처별 1부터 증가), `guardStatus`(필수 nullable), 선택 `metadata`, 선택 `contentPayload.text`다. `sessionId`는 URL path에 있다.

Server → AI에서는 인증된 세션·목표·실행 문맥을 조회해 `VerifiedContext`와 확정 목표를 함께 제공해야 한다. Client가 보내지 않는 `runId`, `goalId`, `goalVersion`, `navigationId`, `isActiveTarget`, `sessionStatus`, `exclusionMode`를 Client JSON에 임의로 추가하지 않는다.

## 남은 작업

1. Server가 공개 요청을 검증하고 현재 `VerifiedContext`·확정 목표를 조립해 단일 AI 경로에 연결한다. `AI/examples/analysis-reception.json`과 `FOCUSON_AI_API_KEY` Bearer 인증을 사용한다.
2. Desktop OCR `contentPayload.text`만으로 호출하고 `ocr.confidence`·`captureStatus`를 필수로 요구하지 않는지 확인한다.
3. Server 결과 계약이 `decision`, nullable `confidence`, `reasonCode`, `modelVersion`, `promptVersion`를 수용하고 `-uncalibrated`를 기록하는지 확인한다.
4. Server timeout·연결 실패·모델 실패를 알림 근거가 아닌 `UNCERTAIN` / `ANALYSIS_UNAVAILABLE`로 정규화하는지 통합 검증한다.
5. Desktop→Server→AI→지속 이탈 타이머·알림을 실제 환경에서 확인하고 DOM 경로 p95 3초 목표를 다시 측정한다.
6. 독립 검수 자료로 confidence를 보정하기 전까지 베타 모드를 유지하되 운영 배포 환경에는 적용하지 않는다.

## 현재 검증 결과와 제한

- `PYTHONPATH=AI:. python3 -m pytest AI/tests/test_screen_analysis_contract.py -q`: 47 passed.
- `AI/tests/test_graphless_hybrid.py`, `AI/tests/test_graphless_metadata.py`를 제외한 AI 회귀: 158 passed, 1 skipped, 16 subtests passed.
- 전체 회귀 실행 시 현재 Python 환경에 `kiwipiepy==0.23.1`이 없어 Kiwi 의존 평가 테스트 75건이 실행되지 못했다. 네트워크 제한으로 임시 설치도 완료하지 못했다.
- 합성 fixture/FakeEmbedding으로 AI HTTP 경로 검증. 실제 Server endpoint와 Client 캡처/OCR 왕복은 검증하지 않았다. 기존 학교 Ollama 표본은 `school-ollama-embedding-SETUP.md`에서 범위를 확인한다.

## 선행 문서

- `docs/API_CONTRACT.md`, `docs/ARCHITECTURE.md`, `docs/DATA_PRIVACY.md`
- `AI/docs/api_spec.md`, `AI/docs/content_acquisition_spec.md`, `AI/docs/analysis_rules.md`
- `AI/docs/features/screen-analysis-contract-v1-REPORT.md`

- Server 관련성 분석 요청·결과 저장 연동
- Chrome 내부 OCR·Desktop Apple Vision OCR 왕복 PoC와 실패 경로 검증
- ColPali 시각 콘텐츠 기준선 비교 PoC
- 페이지 이동·체류 시간 기반 학습 흐름·목표 이탈 분석
- MediaPipe 얼굴·시선·자세 상태값 보조 분석
- YouTube 자막·PDF 추출 텍스트 연동
- 평가 자동화와 모델·Prompt Version 관리

## 완료 조건

- [ ] 기능 기획서를 작성했다.
- [ ] 입력·출력 계약을 공유했다.
- [ ] Health Check와 공통 응답 Schema가 동작한다.
- [ ] 다중 상태 또는 호환 상태 계약이 문서와 Schema에서 일치한다.
- [ ] 상세 분석기·모델 없이도 테스트가 실행된다.
- [ ] 개인정보·민감 데이터 제외 기준을 확인했다.
- [ ] 실행 명령과 의존성을 문서화했다.
- [ ] 결과 리포트를 작성했다.

## 작업 시작 전 확인

- [ ] `CONTEXT.md`를 읽었다.
- [ ] `DEVELOPMENT_RULES.md`와 적용 Rule ID를 확인했다.
- [ ] `DECISION_RECORD.md`를 읽었다.
- [ ] 관련 기능의 `*-PLAN.md`를 확인했다.
- [ ] Desktop·Extension·Server 담당자와 계약을 공유했다.

## PR #137 충돌 해소와 현재 구현 경계

- 기준: `dev`의 공개 목표 `decision` 4종과 최신 화면 개입 `v1`, Client별 OCR·개인정보 계약을 유지한다. 2026-11-03 Notion 조회는 404였으므로 새 계약을 확정하지 않았다.
- 이 브랜치의 목표 보조 코드는 내부 `clarityStatus` 6종을 반환하는 JEV·Claude·LangGraph 구현이다. 공개 4종으로의 Backend 어댑터는 아직 검증되지 않았고 내부 결과를 공개 응답에 그대로 사용할 수 없다.
- 내부 요청은 `requestId`, `goalText`, `conversationTurn`(0~2), 선택적 `clarificationSessionId`, `previousAnswers[{question,answer}]`다. 회차와 답변 수가 같아야 하며 답변 2개 이후 추가 질문은 생성하지 않는다.
- 대화 ID의 발급·소유권·이력 검증, 사용자 최종 확인·목표 저장은 Backend 책임이다. AI는 전달받은 ID만 반환한다. AI HTTP 경로의 제공자 SDK 재시도는 0이며 Backend 재시도와 구분한다.
- 질문 스트리밍·최대 2건 병렬 생성·10초 이후 기본 질문 전환과 최대 3개 후보 검수/Repair는 유지한다. Laya는 비교 전용이다.
- 로컬 테스트용 원문 trace opt-in은 공유·배포 환경에 적용하지 않는다. 목표 최대 200자 내부 설정과 제품 2~40자, 내부 6종/공개 4종 변환은 통합 후속 검증 대상이다.

### #12 통합 전 확인

- 목표 생성은 GA-038의 Claude Haiku 4.5로 전환했다. 로컬 `.env` 또는 Streamlit Cloud Secrets에 `ANTHROPIC_API_KEY`(또는 `CLAUDE_API_KEY`)를 설정하고 서버를 재시작한다. Cloud Reboot·실제 사용자 UI 전체 흐름·JEV 후속 검수와 생성 품질 비교는 후속 확인이다. 다른 기능 브랜치의 OpenAI 설정은 이번 작업 대상이 아니다.
- Claude 전환과 최신 dev 충돌 해소는 [PR #160](https://github.com/What-a-move/FocusOn/pull/160)에서 검토한다. 목표 API 의존성은 dev의 분리된 `src/api/goal_routes.py`에 반영했으며 관련성 라우트·별도 학습 정리 데모를 보존했다. 전체 AI 회귀 405개·하위 테스트 27개 통과 후 Cloud 재시작·Live UI 검증을 이어간다.

- 2026-10-25 전달받은 계약대로 Backend 공개 `POST /api/v1/goals/clarify` DTO와 내부 AI 어댑터를 연결한다. 공개 입력은 `goalText`, `conversationTurn`, 선택적 `clarificationSessionId`, `previousAnswers[{question,answer}]`; 내부 AI 호출에는 `requestId`를 추가한다. Backend가 첫 대화 ID를 발급하고 소유권·유효성·권위 있는 회차를 확인한 뒤 공개 응답에 돌려주며 `POST /api/v1/goals`의 같은 ID를 확인한다. AI 응답의 ID echo는 인증·상태 저장을 대체하지 않는다.
- Desktop의 자동 재전송은 사용하지 않는다. Backend가 retryable 일시 실패에만 1초·3초 후 최대 2회 재시도하고 같은 ID·회차·답변을 유지한다. AI HTTP 경로의 제공자 SDK 재시도 0 설정은 반영했으나 Backend 재시도·Desktop/Server 통합은 해당 영역에서 구현·검증해야 한다.
- 로컬 `AI/.env`에 `TYPESAFE_API_KEY`와 `ANTHROPIC_API_KEY`를 설정한 뒤 JEV 판단 표, 질문·추천 생성, 후보 JEV 병렬 검수·Repair의 Live 흐름을 각각 최소 1회 검증하고 응답 지연·Rate Limit·실패 처리를 확인한다. 이때 `React Query에서 캐시 무효화 구현하기`와 구체성 2.00 이상 목표는 `CLEAR`, 구체성 1.00 이상 2.00 미만 목표는 `NEEDS_SUGGESTION`, 핵심 주제 또는 활동이 없는 목표는 `NEEDS_QUESTION`, 한국어 약어·오타·다중 목표·무효 입력은 기존 우선순위 상태인지 확인한다. 질문 답변 뒤 `interpretedGoal`과 추천 제목이 답변의 주제·활동·범위를 반영하는지도 확인한다.
- Streamlit에서 선택지·직접 입력 답변 후 목표 입력값이 한 번만 갱신되는지, 갱신된 문장을 사용자가 편집해 재분석할 수 있는지 Live UI에서 확인한다.
- 확인 질문 생성의 병렬 2건과 단일 호출 설정을 동일한 테스트 문장으로 비교해 P50·P95 지연시간, 질문 반복률, Claude 호출량·비용·Rate Limit을 기록한다. 실제 측정 전에는 속도 개선을 확정 성과로 기록하지 않는다.
- Live Streamlit에서 첫 질문 문구 표시 시각, 유효한 최종 질문 표시 시각, 10초 이후 기본 질문 전환, 취소된 병렬 호출의 비용·연결 정리를 확인한다. 5초는 강제 종료가 아닌 성능 목표로 P50·P95를 측정하고, 첫 JEV 판단과 화면 렌더링을 포함한 전체 체감 시간은 별도로 기록한다.
- `laya` 패키지와 `convaiinnovations/laya-multilingual` 체크포인트를 설치한 뒤 비교 표가 같은 네 판단 항목을 표시하는지 확인한다. Laya 응답·실패 여부와 무관하게 JEV `clarityStatus`, 질문·추천, 저장 경로가 동일한지 확인한다.
- Laya Multilingual 기본 모델은 목표 분류 Live sanity check에서 단일 목표도 복수 목표로 높게 응답해, 현재 값은 원시 실험값으로만 표시한다. 제품 판단에 사용하려면 한국어 목표 라벨 데이터로 fine-tune·확률 보정·holdout 평가를 별도 수행한다.

- 위 브랜치 실행 이력과 공통 공개 계약을 대조해 4종 응답 변환·목표 길이·인증을 담당자와 확인한 뒤 연결한다. PR 충돌 해소 자체를 통합 완료로 간주하지 않는다.

- #29 서버 담당자와 근거 입력·인증·결과 상태 계약을 확정하고, 실제 사용자 데이터의 제공자·보존·고지 조건을 확인한 뒤 HTTP 어댑터와 종료 후 생성 작업을 연동한다.


## 2026-11-27 E5 ∥ JEV 병렬 할 일 매칭 후속 작업 (`feat/ai-goal-match-jev-e5`)

- **44건 평가셋 정량 검증 및 임계값 튜닝**: 평가 원자료(`--data`, `results.csv` 등)와 실제 `TYPESAFE_API_KEY`가 있는 환경에서 `MatchConfig`(`w_jev`, `jev_veto_threshold`, `jev_match_min`, `e5_min_floor`, `combined_match_floor`, `jev_far_min`)를 튜닝한다. (목표: 잘못된 연결 ≤ 2건, 올바른 연결 ≥ 13/14, 올바른 FAR ≥ 10/14, 잘못된 FAR ≤ 1건)
- **환경 의존성 확인**: `AI/requirements.txt`의 `scikit-learn==1.9.0`이 설치된 환경에서 실제 `ActivityClassifier` 초기화 및 E5 모델 로드 회귀 테스트를 실행한다.


### Chrome `TAB_META` `MATCHED` 시 노트용 DOM 보충 연동 (Extension · Server 전달 사항)

- **대상 파일(AI 외 영역, 담당팀 수정 필요)**:
  - Chrome Extension: `apps/extension/extension/background/tab-analyzer.ts` (`TabAnalyzer.check`) 및 `RunResult` 타입
  - Spring Server: `/api/v1/sessions/{sessionId}/analysis-runs` 응답 DTO에 `matchStatus`, `reviewEvidence` 전달 확인
- **합의 조건**: `TAB_META` 응답이 `matchStatus == "MATCHED"`이고 `reviewEvidence`가 빈 배열(`[]`)일 때, 같은 탭·세션 상태(`stillShowing`)가 유지되면 Extension이 `CHROME_DOM`을 **1회만** 보충 전송한다.
- **판정 우선순위**: 보충된 `CHROME_DOM` 결과로 최종 판정 및 `reviewEvidence`를 함께 갱신하되, DOM 읽기 실패/차단 시 기존 `TAB_META`의 `MATCHED` 판정을 유지하고 재보충 루프를 돌지 않는다.
