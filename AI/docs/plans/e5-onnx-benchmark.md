# E5 ONNX Runtime 벤치마크 및 조건부 전환 계획 (Loop Engineering)

- **작성일:** 2026-12-16
- **대상 worktree / 브랜치:** `.handoff/e5-onnx-benchmark` (`perf/ai-e5-onnx-benchmark`)
- **주의:** 벤치마크 결과 및 조건부 구현을 보고하기 전까지 **절대 머지·push·PR 생성하지 않는다.**

## 목적과 범위

EC2 CPU 2스레드 환경에서 1단계 화면 분류기(`ActivityClassifier`)의 E5 인코더(`intfloat/multilingual-e5-base`, 현재 PyTorch FP32) 병목을 완화할 수 있는지 루프 엔지니어링 방식으로 실측한다.

- **허용 수정 범위:** `AI/` 내부만 수정 (`server/`, `apps/`, `packages/`, 루트 설정/문서 수정 금지).
- **생성/수정 대상:**
  - `AI/docs/plans/e5-onnx-benchmark.md` (본 계획서)
  - `AI/evaluation/benchmark_e5_onnx.py` (벤치마크 및 양자화 실험 스크립트)
  - `AI/docs/e5-onnx-benchmark-report.md` (측정 리포트)
  - **(게이트 통과 시에만)** `AI/src/models/screen_activity/activity.py`, `AI/tests/test_screen_activity_onnx.py`
- **대용량 아티팩트:** `.onnx` 모델 파일은 Git 작업 트리에 저장하지 않고 `/tmp/focuson-onnx-bench/`에 생성한다.

## 입출력 계약

- **입력 평가셋:** `/Users/kshi3430/what-a-move/FocusOn/AI/evaluation/dev-v12-benchmark/focuson-combined-v12-eval-600.zip` 내 `eval/eval-0001.jsonl`..`eval-0006.jsonl` (600건: `STUDY` 300, `OFF_TASK` 150, `UNCERTAIN` 150).
- **실행 환경 통제 (EC2 CPU 2스레드 모사):**
  - PyTorch: `device="cpu"`, `torch.set_num_threads(2)`, `torch.set_num_interop_threads(1)`
  - ONNX Runtime: `CPUExecutionProvider`, `intra_op_num_threads=2`, `inter_op_num_threads=1`, `ORT_ENABLE_ALL`
- **추론 계약:** `ActivityClassifier`의 `ScreenEncoder.features()` + `TwoBranchHead`(`activity-head.pt`) + `model_result()` 게이트(`marginPp <= 1.0` -> `UNCERTAIN`)를 동일하게 통과한 최종 판정을 비교한다.
- **조건부 전환 계약 (`activity.py`):**
  - 게이트 통과 시에만 선택적 ONNX 백엔드(`AI_ENCODER_BACKEND=onnx` 또는 `encoder/model.onnx` 존재 시 활성화, 미존재 시 기존 PyTorch 폴백)를 추가해 기존 CI·테스트 호환성을 유지한다.

## 실패·예산 정책

- **예산:** 초기 기준선(Iteration 0) 포함 최대 **5회 반복**.
- **조기 종료:** **2회 연속** 개선이 없으면 즉시 중단하고 기준선(또는 최선 후보)을 보고한다.
- **회귀 롤백:** 정확도·Macro F1·오탐 지표가 기준선보다 **단 1건이라도 악화되면 즉시 회귀로 판정하고 롤백**한다(채택 불가).
- **예외 중단:** `onnxruntime` / `torch.onnx.export` 환경 오류가 재시도 후에도 해결되지 않으면 원인과 차단 지점을 보고하고 중단한다.

## 기계가 판별 가능한 완료 조건

### Hard Gates (모두 충족 시에만 ONNX 채택 및 `activity.py` 전환)

1. `STUDY -> OFF_TASK` 오탐 증가 `0건` (`candidate <= baseline`)
2. `UNCERTAIN -> OFF_TASK` 오탐 증가 `0건` (`candidate <= baseline`)
3. 600건 `Accuracy` 하락 `0.0%p` (`candidate >= baseline`)
4. 600건 `Macro F1` 하락 `0.0%p` (`candidate >= baseline`)
5. CPU 2스레드 `long DOM batch=4 P95` 지연시간 **>= 20% 단축** (순수 인코더+헤드 기준)
6. 기존 `AI/tests` 전체 통과 + 독립 검증자(`project-verifier`) `VERDICT: PASS`

### 보조 진단 지표 (600건 평가셋 한계 점검용)

- PyTorch FP32 대비 **라벨 Flip 건수**, **임베딩 코사인 유사도(mean / min / p05)**, **최대 확률 차이(`max_prob_diff`)**
- 모델 파일 디스크 용량(MB), 피크 RSS 메모리(MB)
- 채택 후보가 있더라도 600건 외 실전 분포 위험이 있으면 최종 리포트에 명시하고 머지 없이 보고한다.
