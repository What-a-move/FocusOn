# 학습 세션 138에서 12건 분석이 모두 판단 보류가 된 문제

## 오류 기본 정보

- 오류 번호: 001
- 기능명: screen-activity
- 발생 일시: 2026-12-16 19:09~19:17 (KST, QA 세션 138)
- 작성자: Claude Sonnet 5.5 (2026-12-16 소급 작성, 원 작업 QA 기록 기반(원 조사자 -))
- 심각도: 높음
- 상태: 원인 확인 중 (입력 측 원인 확인, AI 측 로그 조회 대기)
- 관련 Issue·PR: Issue 없음 / PR #606(확장 입력 측 수정, 미병합 상태 확인)

## 오류 제목

- 학습 세션 138에서 12건 분석이 모두 판단 보류가 된 문제

## 실행 환경

- 운영체제: -
- Python: -
- AI 실행 방식: FastAPI(Uvicorn) 내부 API
- 모델·프롬프트 버전: `e5-base-activity-38864` (요청자 측 로컬 재현 값 기준)
- Client·Server 연결 상태: Desktop·Extension -> Backend -> AI. 12건 모두 HTTP 200, 197~1,323ms (확장 측 기록)

## 입력·출력 정보

- 입력 유형: `POST /internal/v1/analysis-runs` 12건(`TAB_META` 6, `CHROME_DOM` 6)
- 입력 조건: 목표 `QA 자바스크립트 문서 읽고 정리하기`, MDN 4페이지 + 무관한 위키 페이지 1개
- 기대 상태: MDN 4페이지는 목표 활동, 위키 피자는 다른 활동
- 실제 상태: 7분 전부 판단 보류, 개입 없음, 학습 노트 `INSUFFICIENT_DATA`

```text
종료 리포트: 목표 0분 / 다른 활동 0분 / 판단 보류 7분 / 분석 안 됨 0분
```

## 재현 방법

1. QA 세션 기록 기준: 사용자 계정으로 세션을 시작해 MDN 4페이지를 약 80초씩 열고 위키 피자를 90초 연 뒤 종료한다. 재현 절차 세부는 `QA-세션1-학습세션-기록.md`(QA 빌드 폴더)에 있다.
2. 이 조건의 재현을 AI 단독으로 확인하지는 못했다: 재현 방법 미확인.

## 기대 결과

- MDN 4페이지 목표 활동, 위키 피자 다른 활동(1분 넘으면 개입).

## 실제 결과

- 12건 전부 완료 상태의 `UNCERTAIN`으로 집계, 학습 근거 0건.
- 요청자 측 로컬 재현(우리가 검증하지 않은 값): 영어 위키 Pizza 공부 0.55로 판단 보류, 한국어 위키 피자 공부 0.62 오판.

## 원인 및 해결

- 확인한 원인: 확인한 것: (1) 확장이 보내는 본문 2,000자 중 영어 위키 페이지는 약 70%(1,408자)가 언어 선택 목록이고 실제 문서는 약 600자였다(PR #606 본문, 세션 138 traceId c8c23fcc 기준). 입력 오염이 AI 판정을 흔든다. (2) 서버 보류 집계 규칙상 위키 피자 `TAB_META`의 보류는 정상이다. 미확인: MDN 4페이지의 보류가 어느 AI 분기에서 생겼는지.
- 추정 원인: AI 분기 후보(AI/src/api/routes.py): A `classifier_not_loaded`/`extraction_status`, B `stage1_timeout`, C `classifier_*` UNCERTAIN, D `goal_match_failed`/`goal_evidence_weak`/`goal_matcher_off`/`goal_input_not_matchable`. MDN 보류는 C 또는 D가 가능성이 높다는 것은 근거가 약한 추정이다. 서버 분기(pause/resume 불일치)는 일시정지 여부를 확인하지 못했다.
- 해결 방법: 미해결. 입력 측 수정은 PR #606(위키 언어 목록 `li` 제외)이며 AI 변경은 없다.
- 변경 파일: -

## 평가 영향

- 영향을 받은 케이스: 언어 목록·메뉴가 본문 앞을 채우는 페이지(위키, 문서 사이트 사이드 메뉴)
- 정확도·재현율 변화: 측정 없음.
- 오판 가능성: 본문 앞부분이 목록으로 채워지면 판정이 보류 또는 오판 쪽으로 기운다. 영어 Pizza는 공부 0.55로 보류, 한국어 피자는 공부 0.62로 오판(요청자 로컬 값)이라 두 방향 모두 위험하다.

## 확인 결과

- [ ] 12개 traceId의 `ai.call.ok/fail` 조회 - 못 함(AI 서비스 로그 접근 경로 없음).
- [ ] 같은 입력으로 재현 - 못 함.
- [ ] 서버 `analysis_runs`·일시정지 기록 대조 - 못 함.

필요한 정보와 담당: AI 담당(AI 서비스 로그) - 2026-12-16 10:09:58~10:15:21 UTC 구간 12개 traceId별 `ai.call.start`, `ai.call.ok`/`ai.call.fail`의 `rule`, `reasonCode`, `decision`, `timedOut`, `stage1Ms`, `stage2Ms`, `modelLabel`, `matchStatus`, `contentSource`, `extractionStatus`, `textLen`, `error_code`, `modelVersion`. 먼저 MDN 첫 META·첫 DOM 두 건. Backend 담당 - 세션 138의 `analysis_runs` 행(status, relation, reasonCode, currentEligible, orderingUntrusted, source)과 일시정지 기록, 학습 근거 건수·동의 스탬프(개인 본문 제외). Extension 담당 - PR #606 병합과 실제 위키 페이지 확인. 확인 결과 표기는 원 PR·Issue 본문과 커밋 기록에 적힌 실행 결과를 옮긴 것이다. 이번 문서 작업에서 테스트를 다시 실행하지 않았다(못 함).

## 재발 방지 및 남은 작업

- AI 로그 조회 결과로 분기 A~D 중 어느 것인지 확정하고 이 문서를 갱신한다.
- AI가 입력 오염에 취약하다: 본문 앞부분이 언어 목록·메뉴로 채워지면 판정이 그쪽으로 기운다. 같은 `reasonCode`가 반복되는지 보고 `textLen`이 충분한데 보류인 경우를 별도 집계한다.
- 본문 앞부분이 반복되는 짧은 항목 나열이면 이를 감지해 보류 사유(`goal_input_not_matchable`)로 분리하는 방안을 검토한다. 구현 전 평가셋과 분리된 표본으로 검증한다.
- 서버가 분석 완료 시 traceId·status·relation·reasonCode와 `finalDecision` 변환 사유를 로그로 남기면 다음 조사에서 한 번에 구분된다는 제안이 QA 기록에 있다(Backend 영역).
