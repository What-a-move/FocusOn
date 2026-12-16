# E5 ONNX Runtime 벤치마크 리포트 (Loop Engineering)

- **작성일:** 2026-12-16
- **기준 커밋 / 브랜치:** `3ad066a6` / `.handoff/e5-onnx-benchmark` (`perf/ai-e5-onnx-benchmark`)
- **평가셋:** [focuson-combined-v12-eval-600.zip](file:///Users/kshi3430/what-a-move/FocusOn/AI/evaluation/dev-v12-benchmark/focuson-combined-v12-eval-600.zip) (`STUDY` 300, `OFF_TASK` 150, `UNCERTAIN` 150, 총 600건)
- **실행 환경:** macOS ARM64 CPU 2스레드 고정 (`AI_TORCH_NUM_THREADS=2`, `OMP_NUM_THREADS=2`, `intra_op=2`, `inter_op=1`), `TwoBranchHead` (`v13_TwoBranch_s42_relabel_v3_noaug`, `activity-head.pt`) 통과 최종 판정
- **결론:** **PyTorch FP32 유지 (ONNX 전환 미채택 · 머지 보류)** — 루프 2회차에서 2회 연속 개선 없음 조건에 걸려 조기 종료(`earlyStopped: true`)했고, `activity.py`는 수정하지 않았다.

---

## 1. Iteration별 비교표

| 항목 | Iter 0: `pytorch_fp32` (기준선) | Iter 1: `onnx_fp32` | Iter 2: `onnx_int8` (Dynamic) |
|---|---:|---:|---:|
| **루프 판정** | `BASELINE` | `ROLLBACK_SPEED_GATE_MISSED` | `ROLLBACK_QUALITY_REGRESSION` |
| **모델 디스크 (MB)** | 1,060.68 | 1,058.61 (-0.2%) | **265.26 (-75.0%)** |
| **Accuracy (600건)** | **90.5000%** (543/600) | **90.5000%** (543/600) | 89.1667% (535/600, **-1.33%p**) |
| **Macro F1** | **87.2788%** | **87.2788%** (0.00%p) | 85.3874% (**-1.89%p**) |
| **`STUDY → OFF_TASK` 오탐** | **0건** | **0건** (+0) | **1건** (+1, 회귀) |
| **`UNCERTAIN → OFF_TASK` 오탐** | **50건** | **50건** (+0) | **55건** (+5, 회귀) |
| **임베딩 코사인 유사도 (평균 / 최솟값)** | 1.0000 / 1.0000 | 1.0000 / 0.999999 | 0.9819 / **0.9586** |
| **최대 확률 차이 (`max_prob_diff`)** | 0.0000 | 0.000006 | **0.414862** (평균 0.0308) |
| **라벨 Flip 건수 (vs 기준선)** | 0 / 600 | **0 / 600** | **17 / 600** (2.8%) |
| `TAB_META` b=1 P50 / P95 (ms) | 21.23 / 24.55 | 14.67 / 15.23 (-38.0%) | 12.41 / 12.68 (-48.4%) |
| `short DOM` b=1 P50 / P95 (ms) | 47.26 / 47.69 | 42.21 / 43.71 (-8.3%) | 36.27 / 37.04 (-22.3%) |
| `long DOM` b=1 P50 / P95 (ms) | **136.39 / 138.54** | 165.87 / 168.10 (+21.3%) | 153.98 / 155.64 (+12.3%) |
| `long DOM` b=4 P50 / P95 (ms) | **498.36 / 515.45** | 682.40 / 698.23 (**+35.46% 느림**) | 624.07 / 630.63 (**+22.35% 느림**) |
| 600건 전체 일괄 시간 (ms) | **24,799.2** | 33,369.6 | 30,176.9 |
| 벤치마크 프로세스 피크 RSS (MiB)* | 2,007.4 | 3,452.9 | 1,876.2 |

> \* **RSS 참고:** 벤치마크 스크립트([benchmark_e5_onnx.py](file:///Users/kshi3430/what-a-move/FocusOn/.handoff/e5-onnx-benchmark/AI/evaluation/benchmark_e5_onnx.py))가 `ActivityClassifier` 초기화 시 PyTorch 인코더를 먼저 로드한 뒤 ONNX 세션으로 교체했기 때문에, `onnx_fp32`의 피크 RSS(3,452.9 MiB)에는 일시적인 이중 적재분이 포함돼 있습니다.

---

## 2. Hard Gate 판정

| Hard Gate | 기준 | `onnx_fp32` | `onnx_int8` |
|---|---|---:|---:|
| `STUDY → OFF_TASK` 오탐 증가 | `<= +0건` | **PASS** (0 vs 0) | **FAIL** (1 vs 0) |
| `UNCERTAIN → OFF_TASK` 오탐 증가 | `<= +0건` | **PASS** (50 vs 50) | **FAIL** (55 vs 50) |
| `Accuracy` 하락 없음 | `>= 90.50%` | **PASS** (90.50%) | **FAIL** (89.17%) |
| `Macro F1` 하락 없음 | `>= 87.28%` | **PASS** (87.28%) | **FAIL** (85.39%) |
| `long DOM batch=4` P95 20% 이상 단축 | `<= 412.36ms` | **FAIL** (698.23ms, -35.46%) | **FAIL** (630.63ms, -22.35%) |

---

## 3. "600건 평가셋이 쉬울 수 있다"에 대한 진단

- **`onnx_fp32`**: 600건 전체 임베딩 코사인 유사도 최솟값이 `0.999999`, 최대 확률 차이가 `0.000006`으로 PyTorch FP32와 수치적으로 사실상 동일합니다(`Flip 0/600`). 평가셋 난이도와 무관하게 모델 출력 보존에는 문제가 없습니다.
- **`onnx_int8`**: 600건에서도 이미 균열이 명확하게 관측됐습니다.
  - 임베딩 코사인 유사도가 최솟값 `0.9586`(평균 `0.9819`)까지 떨어졌고, 일부 경계 사례에서 3-class 확률 차이가 최대 **`0.4149`(41.5%p)** 벌어졌습니다.
  - 라벨 Flip이 **`17/600건`(2.8%)** 발생했으며, 실제 공부 화면(`caseId: 87d528ff03154476d0d3`) 1건이 `STUDY` → `OFF_TASK`로 뒤집혔고 `UNCERTAIN` → `OFF_TASK` 오탐도 5건 늘었습니다.
  - 즉, 600건보다 더 어려운 실서비스/비-IT/한영 혼합 화면에서는 동적 INT8 양자화의 오알림 위험이 더 커질 수 있습니다.

---

## 4. 왜 긴 입력(`long DOM`)에서 PyTorch가 ONNX보다 빨랐는가 & 한계

- 짧은 시퀀스(`TAB_META`, `short DOM`)에서는 ONNX Runtime이 그래프 최적화·런타임 오버헤드 감소 효과로 PyTorch보다 `8%~48%` 빨랐습니다.
- 반면 토큰 길이가 긴 `long DOM`(`max_length=192`, `batch=1`·`4`)에서는 연산 대부분이 Attention/FFN 대형 행렬곱(GEMM)이 되는데, 본 측정 환경인 **macOS ARM64 CPU(2스레드)**에서는 PyTorch 2.14.0의 Apple Accelerate/NEON GEMM 백엔드가 ONNX Runtime 1.32.0 CPUExecutionProvider보다 빠르게 동작했습니다.
- **측정 환경 한계:** 실제 배포 대상인 **EC2 x86_64 Linux (AVX2/VNNI)** 환경에서는 ONNX INT8/FP32의 GEMM 속도 비율이 macOS ARM64와 다를 수 있으므로, 본 리포트의 속도는 macOS ARM64 CPU 2스레드 실측 기준으로 해석해야 합니다. (다만 **INT8의 정확도/코사인/Flip 회귀**는 x86_64에서도 동일 모델 가중치 구조상 개선되지 않으므로, 정확도 게이트 기준에서 INT8은 이미 부적합 판정입니다.)

---

## 5. EC2 8GB 디스크 영향 및 후속 권장 사항

1. `TwoBranchHead`(`activity-head.pt`)가 `torch.nn.Module`이며 Stage 2/기타 경로도 `torch`에 의존할 수 있어, ONNX만 추가하면 `onnxruntime` 패키지 + ONNX 가중치만큼 디스크가 오히려 늘어날 수 있습니다(EC2 8GB 루트 디스크 부담).
2. **현재 결론:** **PyTorch FP32 현행 유지**. `AI/src/models/screen_activity/activity.py`와 `AI/requirements.txt`는 수정하지 않습니다.
3. 만약 추후 **EC2 x86_64 인스턴스 실측**에서 `onnx_fp32`가 `long DOM batch=4` P95를 20% 이상 단축한다면, 그때 `onnx_fp32` 전환(정확도 손실 0%)만 별도로 재검토할 가치가 있습니다(스크립트 재실행: `python AI/evaluation/benchmark_e5_onnx.py --loop`).
