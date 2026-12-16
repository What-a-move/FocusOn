# 다른 공부(FAR)로 분류되어 딴짓 화면이 RELATED로 나가던 문제

## 오류 기본 정보

- 오류 번호: 001
- 기능명: goal-match
- 발생 일시: 2026-12-08 (실제 JEV 238회 측정에서 확인)
- 작성자: Claude Sonnet 5.5 (2026-12-16 소급 작성, 원 작업 lyg123d)
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: Issue #558 / PR #559

## 오류 제목

- 다른 공부(FAR)로 분류되어 딴짓 화면이 RELATED로 나가던 문제

## 실행 환경

- 운영체제: -
- Python: -
- AI 실행 방식: FastAPI(Uvicorn) 내부 API
- 모델·프롬프트 버전: `combined_v12`, JEV(TypeSafe)
- Client·Server 연결 상태: JEV 외부 호출 포함

## 입력·출력 정보

- 입력 유형: 게임 공략 등 학습과 무관한 화면의 Stage 2 입력
- 입력 조건: JEV가 `different_study_topic >= 0.65`로 답하고 `study_material`은 낮음
- 기대 상태: `UNRELATED` 또는 `UNCERTAIN`
- 실제 상태: `RELATED / FAR`

```text
제목: <게임 공략 페이지> (축약) / JEV study_material 0.04, different_study_topic 높음
```

## 재현 방법

1. 수정 전 `dev`에 게임 공략 화면(`Subnautica 2 guides`)을 목표와 함께 `analysis-runs`로 보낸다.
2. JEV 실호출이 필요해 동일 점수를 다시 얻는다는 보장은 없다: 재현 방법은 부분적으로만 확인.

## 기대 결과

- 학습자료 확신도가 낮으면 FAR로 보지 않는다.

## 실제 결과

- `study_material` 0.04인데도 `RELATED/FAR`.

## 원인 및 해결

- 확인한 원인: PR #559 본문과 커밋 diff로 확인: FAR 판정이 `different_study_topic >= 0.65`만 보고 `study_material`을 확인하지 않았다.
- 추정 원인: -
- 해결 방법: `MatchConfig.far_study_material_min = 0.50` 추가. 미만이면 FAR가 아니고 기존 `not_study_max = 0.20` 규칙으로 `UNRELATED`/`UNCERTAIN`. 본문 재분류도 같은 조건일 때만 실행. JEV 응답 누락(NaN)은 기존 동작 유지.
- 변경 파일: `AI/src/models/screen_activity/goal_match.py`, `AI/tests/test_goal_match_jev_e5.py`, `AI/tests/test_goal_evidence_semantics.py`

## 평가 영향

- 영향을 받은 케이스: JEV가 다른 주제로 판정한 화면
- 정확도·재현율 변화: 진짜 다른 과목 공부 80건 중 FAR 유지 78/80, 픽스처 20/20, 딴짓 누수 `RELATED/FAR -> UNRELATED`.
- 오판 가능성: 공부 화면 2/80이 FAR에서 빠진다. 문서 홈 화면 68건이 `study_material` 0.9 이상으로 여전히 FAR가 되는 문제는 남아 있다(`NEXT_TASK.md` P2).

## 확인 결과

- [x] 같은 입력 조건으로 재현되지 않는다(실제 JEV 238회).
- [x] 정상 입력·경계 입력을 확인했다.
- [x] 실패가 `OFF_TASK`로 변환되지 않는다.

원 PR 기준: `pytest AI/tests -q` 639 passed, 37 subtests passed. 확인 결과 표기는 원 PR·Issue 본문과 커밋 기록에 적힌 실행 결과를 옮긴 것이다. 이번 문서 작업에서 테스트를 다시 실행하지 않았다(못 함).

## 재발 방지 및 남은 작업

- 문서 홈 화면의 FAR 정책(P2)을 정한다. 알림이 아닌 할 일 추가 제안이라 피해는 작다고 `NEXT_TASK.md`에 기록됨.
- FAR 판단에는 JEV의 두 점수를 함께 쓴다. 새 JEV 응답 필드를 쓰는 변경은 같은 가드가 유지되는지 테스트한다.
