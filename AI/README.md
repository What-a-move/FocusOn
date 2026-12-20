# FocusOn AI

AI 서버는 **38,864건 E5 화면 활동 분류(`e5-base-activity-38864`)**와 **JEV + OpenAI(`gpt-4.1-mini` 기본) / Anthropic 목표 보조·학습 정리**를 제공한다. 화면 판정은 로컬 모델에서 실행하고 목표 보조·학습 정리는 설정된 제공자의 API를 사용한다.

## 실행

### 목표와 페이지 관련성 비교 (#277)

로컬 평가에서 직접 입력한 목표와 페이지의 관련성을 비교한다. 같은 페이지를 목표 한 줄과 확장 목록으로 각각 판정하고, 문단별 근거와 목표 생성 시간을 확인한다. 결과 CSV에는 페이지 원문을 넣지 않는다.

```bash
python -m pip install -r AI/requirements-dev.txt
PYTHONPATH=AI:. python -m streamlit run AI/evaluation/goal_profile_streamlit.py --server.address 127.0.0.1 --server.port 8511
PYTHONPATH=AI:. python -m streamlit run AI/evaluation/goal_profile_upstage_streamlit.py --server.address 127.0.0.1 --server.port 8512
```

두 실행 명령은 각각 별도 터미널에서 사용한다. OpenAI는 `OPENAI_API_KEY`, Upstage는 `UPSTAGE_API_KEY`를 로컬 `AI/.env`에서 읽는다. 비교 화면에는 합성 또는 비민감 공개 테스트 입력을 사용한다. 후보 점수와 임계값은 로컬 평가용이다.

같은 화면에서 **Jev로 평가**를 선택하면 `AI/.env`의 `TYPESAFE_API_KEY`로 목표 한 줄과 확장 목표를 각각 평가한다. **Hybrid도 함께 평가**를 끄면 TypeSafe 키 하나로 실행할 수 있으며, 이 경우 목표 확장 항목을 직접 입력한다. Jev의 기본 모델은 `jev-latest`이고 `TYPESAFE_MODEL`로 고정할 수 있다.

Jev는 직접 관련 콘텐츠와 필요한 선수 지식·문제 해결을 `RELATED`로 본다. 관련·무관 선택지 확률이 기본 0.65 미만이면 `UNCERTAIN`으로 보류한다. 제목 또는 불완전 추출로는 `UNRELATED`를 확정하지 않는다. 선택지 확률의 최솟값은 화면에서 조정할 수 있다. Jev 결과와 처리 시간은 비교 표·CSV에 표시된다. 제외·민감·추출 실패 입력은 기존 검사에서 걸러진다.

## 목표 보조 실행 (#12)

AI 서버를 아래 절차로 시작하면 `POST /internal/v1/goals/clarify`에서 JEV·LLM·LangGraph 목표 보조를 실행한다. Backend의 서비스 키와 로컬 `AI/.env`의 `FOCUSON_AI_API_KEY`를 맞춘다.

```dotenv
TYPESAFE_API_KEY=발급받은_TypeSafe_키
AI_LLM_PROVIDER=openai
OPENAI_API_KEY=발급받은_OpenAI_키
OPENAI_GOAL_MODEL=gpt-4.1-mini
OPENAI_SUMMARY_MODEL=gpt-4.1-mini
FOCUSON_ENGLISH_GOALS_100_ENABLED=true
AI_DOCS_ENABLED=false
# 선택: Anthropic 사용 시에만 AI_LLM_PROVIDER=anthropic과 함께 설정 (자동 폴백 없음)
# ANTHROPIC_API_KEY=발급받은_Claude_키
# CLAUDE_MODEL=claude-haiku-4-5-20251001
```

`OPENAI_API_KEY`가 있으면 기본 `AI_LLM_PROVIDER=auto`에서도 OpenAI(`gpt-4.1-mini`)를 사용하며, 운영 환경에서는 의도치 않은 전환을 막기 위해 `AI_LLM_PROVIDER=openai`를 명시하는 것을 권장한다. [현재 상태](docs/CONTEXT.md)와 [API 계약](docs/api_spec.md)에 세부 동작을 기록한다.

## 백엔드 화면 분석

`POST /internal/v1/analysis-runs`는 검증된 현재 화면을 로컬 38,864건(라벨 기준 `label-policy-2026-12-08` 수정본 `FocusOn_relabel_v3`, 실데이터 78.9%, 평가셋 중복·라틴 노이즈 제거, 합성 증강 없음) `multilingual-e5-base` + Two-Branch MLP(`e5-base-activity-38864`) 분류기로 판정한다. 탭·앱 메타데이터를 먼저 보내고 보류되면 Chrome DOM 또는 데스크톱 OCR 텍스트를 보낸다. 학습된 분류기의 공부 중·딴짓·보류를 기존 계약의 `RELATED`·`UNRELATED`·`UNCERTAIN`으로 전달한다. 요청의 목표 스냅샷은 세션 검증에 사용한다.

저장소 루트에서 **Python 3.11 이상**으로 실행한다(macOS 기본 `python3` 3.9에서는 시작되지 않는다). `uv`를 쓰는 경우 `AI/.venv`에 3.12 가상환경을 만들어 실행할 수 있다. 최초 설치 단계에서 고정된 E5 인코더를 준비한다. 설치 이후 화면 추론은 로컬에서 실행하고, 시작 시 워커당 모델을 한 번 로드하고 예열한다. `/health`가 503이면 설치 및 무결성을 확인한 뒤 서비스를 다시 시작한다.

```bash
# macOS 기본 python3(3.9) 대신 Python 3.11+ 가상환경 권장
uv venv --python 3.12 AI/.venv
source AI/.venv/bin/activate

python3 -m pip install -r AI/requirements.txt
python3 -m AI.src.models.screen_activity.setup_encoder
PYTHONPATH=AI:. python3 -m uvicorn AI.src.main:app --env-file AI/.env --host 127.0.0.1 --port 8001 --http h11 --workers 1 --no-access-log
```

`AI/.env`의 `FOCUSON_AI_API_KEY`를 Backend 환경의 같은 키와 맞추고 Backend의 기존 `AI_ANALYSIS_URL`에 AI 서버 주소를 사용한다. AI에서 분류 점수 차이가 1%p 이하이거나 최고 점수가 0.60 미만이면 보류한다. 확정 판정은 기존 미보정 응답 계약에 따라 `confidence: null`과 `e5-activity-v1-uncalibrated`를 반환한다.

운영 서버는 `AI/requirements.txt`를 사용한다. 회귀 테스트와 비교 시연은 아래 개발 설치 목록을 사용한다.

이전 Kiwi·임베딩 비교는 [오프라인 평가 보고서](docs/features/graphless-hybrid-calibration-REPORT.md)에 남아 있다.

```bash
python3 -m pip install -r AI/requirements-dev.txt
PYTHONPATH=AI:. python3 -m pytest AI/tests -q
```

회귀 테스트는 합성 벡터·HTTP Mock를 검증한다. 실제 Qwen 정확도·운영 성능 평가는 별도로 수행한다. 개발 자료 보정 CLI는 유지한다.

```bash
PYTHONPATH=AI:. python3 -m AI.evaluation.calibrate_graphless --help
```

### 학습 정리 (#29)

HTTP 계약과 생성·폴백은 합성 데이터와 외부 호출 Mock으로 검증한다.

```bash
PYTHONPATH=AI:. python3 -m pytest AI/tests/test_learning_summary_api.py AI/tests/test_learning_summary_openai.py -q
```

## 문서

- [AI 문서 안내](docs/README.md)
- [현재 상태](docs/CONTEXT.md) / [다음 작업](docs/NEXT_TASK.md) / [결정 기록](docs/DECISION_RECORD.md)
- [현재 화면 분석 계약 경계](docs/features/screen-analysis-contract-v1-REPORT.md)
- [평가 절차](evaluation/SIMILARITY_EVALUATION_GUIDE.md)
- [공개 계약 요약](../docs/API_CONTRACT.md) / [개인정보 기준](../docs/DATA_PRIVACY.md)
