# AI HTTP 클라이언트 풀링 및 E5 ONNX Runtime 벤치마크 계획

- **작성일:** 2026-12-15
- **기준 상태:** PR `#585` 머지 완료 후 최신 `dev` 브랜치에서 작업 시작
- **수정 범위 제약:** `AGENTS.md` 최우선 규칙에 따라 `AI/` 내부 파일만 수정한다. 팀원 영역인 `AI/src/models/screen_activity/`는 이번 작업에서 수정하지 않는다.

---

## 1. 작업 범위 요약

| 항목 | 결정 | 산출물 단위 | 비고 |
|---|---|---|---|
| **1번** 목표 보조·프로필 HTTP 클라이언트 풀링 | **진행** | **Track A (PR 1개)** (`perf/ai-http-client-pooling`) | `TypeSafeJevClient`, `ClaudeGoalGenerationClient` 공용 재사용 |
| **2번** 학습 정리 API 풀링 + 타임아웃 방어 | **진행** | **Track A (PR 1개)**에 통합 | 공용 동기 `Anthropic` 클라이언트 + `asyncio.wait_for(..., timeout=18.0)` |
| **3번** 1단계 비-IT 공부 `OFF_TASK` 완화 (`#558`) | **제외** | 범위 외 | PR `#585`의 개발자 전용 정책과 충돌하며 팀원 `screen_activity/` 영역에 해당 |
| **4번** E5 ONNX Runtime 벤치마크 (FP32 vs INT8) | **진행** | **Track B (별도 실험·리포트)** | `activity.py` 미수정, 3종 비교 수치·디스크 영향 보고 후 채택 결정 |

---

## 2. Track A (PR 1개): 1·2번 — HTTP 클라이언트 풀링 + 학습 정리 타임아웃 방어

- **권장 브랜치:** `perf/ai-http-client-pooling` (최신 `dev` 기준 분기)

### 2.1 대상 파일 (`AI/` 내부만 수정)

- `AI/src/main.py`
- `AI/src/api/goal_routes.py`
- `AI/src/api/routes.py`
- `AI/src/learning_summary_openai.py` (필요 시 공용 `Anthropic` 클라이언트 생성 헬퍼만 추가하고, 기존 함수 시그니처 및 동기 테스트는 변경하지 않음)
- `AI/tests/` (공용 클라이언트 재사용·종료, `lifespan` 미실행 폴백, 학습 정리 타임아웃 단위 테스트 추가)

### 2.2 설계 상세

1. **`lifespan` 공용 클라이언트 관리 (`AI/src/main.py`)**
   - 서버 시작 시 `app.state`에 아래 3개 공용 클라이언트를 초기화하고, 서버 종료 시 안전하게 정리(`aclose()` / `close()`)한다.
     - `goal_jev_client`: `TypeSafeJevClient(settings)` (목표 보조용, `goal_assistance_max_retries=0`)
     - `goal_claude_client`: `ClaudeGoalGenerationClient(settings, wait_for_fallback_deadline=False)` (목표 보조·프로필 공용)
     - `learning_summary_client`: 동기 `Anthropic` 클라이언트 (내부 `httpx.Client` 커넥션 풀은 스레드 세이프. API 키 미설정 시 `None`으로 두어 `/health` 기동에 영향이 없도록 함)
2. **기존 테스트 호환성 유지 (`goal_routes.py`, `routes.py`)**
   - 기존 단위 테스트(`test_goal_api.py` 등) 중 상당수가 `lifespan`을 실행하지 않는 `ASGITransport(app=app)` 호출을 사용하거나 `monkeypatch` / `learning_summary_client_factory`를 통해 클라이언트를 교체한다.
   - `app.state`에 공용 클라이언트가 존재하면 재사용하되(요청 종료 시 닫지 않음), `app.state`에 없거나 테스트 팩토리(`learning_summary_client_factory`)가 주입된 경우에는 기존처럼 요청 단위로 생성·종료하는 폴백 경로를 유지한다.
3. **학습 정리 라우트 타임아웃 방어 (`AI/src/api/routes.py`)**
   - `create_learning_summary`에서 `run_in_threadpool(generate_synthetic_evidence_summary, ...)` 호출을 `asyncio.wait_for(..., timeout=18.0)`으로 감싼다.
   - 내부 생성 예산(16초)과 Backend 요청 타임아웃(20초) 사이인 **18.0초**를 방어선으로 두어 FastAPI 스레드풀 장기 점유 및 무한 대기를 방지한다.
   - `asyncio.TimeoutError` 발생 시 공용 로거로 `ai.call.fail` 로그를 기록하고 HTTP `503` (`BUDGET_EXHAUSTED` 계열 에러 응답)을 반환한다.

### 2.3 완료 및 검증 기준

- 기존 `AI/tests` 단위 테스트 전체 통과
- 신규 단위 테스트 통과:
  - 공용 클라이언트 재사용 및 `lifespan` 종료 시 `aclose()`/`close()` 호출 확인
  - `lifespan` 미실행 환경 및 테스트 팩토리 주입 시 요청 단위 생성·종료 폴백 확인
  - 학습 정리 18초 초과 시 `503` 응답 및 `ai.call.fail` 로그 확인
- 로컬 서버 기준 `/internal/v1/goals/clarify` 및 `/internal/v1/goals/profile` 연속 3회 호출 시 1회차 대비 2·3회차 지연 시간 감소 실측 기록
- 루프 엔지니어링 절차에 따라 독립 검증자(`project-verifier`) `VERDICT: PASS` 확인 후 PR 생성

---

## 3. Track B (별도 실험/리포트): 4번 — E5 ONNX Runtime 벤치마크 (FP32 vs INT8)

### 3.1 범위 및 제약

- 팀원 영역인 `AI/src/models/screen_activity/activity.py`는 **수정하지 않는다.**
- 운영 의존성 파일인 `AI/requirements.txt`도 채택 결정 전까지 **수정하지 않는다.** (`onnxruntime` 등 벤치마크용 패키지는 별도 실험 환경 또는 `AI/requirements-eval.txt` 기준으로 분리 사용)
- EC2 환경 제약(루트 디스크 8GB, CPU 2스레드 동시성)을 반영하여 측정한다.

### 3.2 비교 대상 3종 및 실행 조건

1. **PyTorch FP32 (기준선):** `AI_TORCH_NUM_THREADS=2`
2. **ONNX Runtime FP32:** `intra_op_num_threads=2`, `inter_op_num_threads=1`
3. **ONNX Runtime INT8:** 동적 양자화(`quantize_dynamic`), 동일 스레드 조건 (`intra_op_num_threads=2`, `inter_op_num_threads=1`)

### 3.3 산출물 및 측정 지표

- **산출물:** `AI/evaluation/` 아래 독립 벤치마크 스크립트 + 3종 비교 결과 리포트(Markdown)
- **측정 지표:**
  - **정확도:** `AI/evaluation/` 내 가용 평가셋 기준으로 `TwoBranchHead`(`activity-head.pt`) 통과 후 Macro F1 및 **`STUDY → OFF_TASK` 오탐률 변화** (팀원의 전체 `FocusOn_relabel_v3` 대비 로컬 평가셋 표본 한계를 리포트에 명시)
  - **성능:** 단건·배치(`batch=1`, `4`) P50 / P95 지연시간(ms)
  - **리소스:** 프로세스 피크 RSS 메모리, 모델 파일 및 런타임 패키지 디스크 점유량 (`TwoBranchHead`가 PyTorch를 계속 필요로 하는지 numpy/ONNX로 함께 분리 가능한지도 함께 평가)

### 3.4 채택 게이트

아래 조건을 실측표로 확인한 뒤 **PyTorch 유지 / ONNX FP32 / ONNX INT8** 중 채택안을 결정한다(실측 전 INT8 바로 적용 금지).

- `STUDY → OFF_TASK` 오탐 악화 없음 (0 회귀)
- Macro F1 하락폭 `<= 0.5%p`
- 유의미한 P95 지연 단축 확인
- EC2 8GB 디스크 및 메모리 허용 범위 충족 여부 확인

---

## 4. 진행 순서 체크리스트

1. [ ] 열려 있는 PR `#585` 머지 완료 확인
2. [ ] `dev` 브랜치 최신화 후 Track A 브랜치(`perf/ai-http-client-pooling`) 생성
3. [ ] Track A 구현 (1번 목표·프로필 풀링 + 2번 학습 정리 풀링·18초 타임아웃 방어) 및 테스트/지연 실측
4. [ ] 독립 검증자(`project-verifier`) `VERDICT: PASS` 확인 후 Track A PR 생성
5. [ ] Track B 벤치마크 스크립트 작성 및 PyTorch FP32 / ONNX FP32 / ONNX INT8 3종 비교 실행
6. [ ] 비교 리포트 작성 및 채택안(PyTorch 유지 / ONNX FP32 / ONNX INT8) 공유·결정
