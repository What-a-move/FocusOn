# 공부 화면이 RELATED로 판정돼도 학습 정리 근거가 0건이던 문제

## 오류 기본 정보

- 오류 번호: 001
- 기능명: learning-summary
- 발생 일시: 2026-11-30 (Issue #462, dev `05f98d20` 로컬 재현)
- 작성자: Claude Sonnet 5.5 (2026-12-16 소급 작성, 원 작업 lyg123d, kshi3430)
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: Issue #462 / PR #467, #469, #472, #475

## 오류 제목

- 공부 화면이 RELATED로 판정돼도 학습 정리 근거가 0건이던 문제

## 실행 환경

- 운영체제: -
- Python: -
- AI 실행 방식: FastAPI(Uvicorn) 내부 API
- 모델·프롬프트 버전: -
- Client·Server 연결 상태: Backend `learning_review_evidences` 저장, `LearningSummaryWorker` `MIN_EVIDENCE=2`

## 입력·출력 정보

- 입력 유형: MATCHED 공부 화면(`DESKTOP_APP_OCR` 메모, `CHROME_DOM` 공식 문서)
- 입력 조건: 목표: Spring Security JWT 필터 구현 계열, 프로필 주제는 한국어 설명
- 기대 상태: 화면마다 `reviewEvidence` 개념 1개, 서로 다른 개념 2개 이상이면 학습 정리 생성
- 실제 상태: `learning_review_evidences` 0건, `summary_status = INSUFFICIENT_DATA`, `evidence_count = 0`

```text
목표: Spring Security JWT 필터 구현 / RELATED 2건 -> reviewEvidence 0건
```

## 재현 방법

1. Issue #462 조건대로 Spring Security JWT 계열 목표와 JWT 필터 메모(OCR), 공식 문서 JWT 페이지(DOM)를 분석시킨다.
2. `/internal/v1/analysis-runs` 응답의 `reviewEvidence`가 비어 있고 학습 정리가 `INSUFFICIENT_DATA`가 되는지 본다.

## 기대 결과

- MATCHED 화면에서 `reviewEvidence`가 온다.

## 실제 결과

- `reviewEvidence`가 오지 않아 근거 0건.

## 원인 및 해결

- 확인한 원인: 커밋 f9563486 메시지로 확인: `review_concept`이 목표·프로필 문구가 본문에 그대로(verbatim) 있을 때만 개념을 돌려줬다. Claude가 만든 프로필 주제는 한국어 설명(`JWT 토큰 처리`)이라 영어 페이지나 코드 메모는 거의 맞지 않았다. 영문 문서에서 한글 목표 기반 추출이 안 되는 문제는 #469에서 별도 확인.
- 추정 원인: Issue 작성 시점에는 서버 저장 단계 누락 가능성을 분리하지 못했다. 이후 AI 쪽 원인이 확인됐다.
- 해결 방법: f9563486에서 본문 코드 식별자를 개념으로 쓰는 경로를 추가했으나, 본문에서 잘라낸 코드 이름을 저장·외부 전달하지 않는다는 데이터 기준에 맞지 않아 033c812a에서 끄고 #475에서 제거했다(#472는 3단어 이상 파스칼케이스 제한). 최종은 목표 용어·프로필 개념의 한영 매칭을 보강하고(#469, #475) 구현에 필요한 문서를 근거에 연결(d07e5188)했다.
- 변경 파일: `AI/src/models/screen_activity/goal_match.py`, `AI/tests/test_goal_match_jev_e5.py`

## 평가 영향

- 영향을 받은 케이스: 영어 문서, 코드 메모(OCR), 한글 목표
- 정확도·재현율 변화: 측정 없음.
- 오판 가능성: 식별자 경로는 제거됐다. 근거가 적게 나와 `INSUFFICIENT_DATA`가 되는 경우는 여전히 가능하다.

## 확인 결과

- [x] 같은 조건으로 재현되지 않는다(PR #475 `pytest` 529 passed, 29 subtests passed).
- [x] 본문 식별자 미저장 테스트가 추가됐다(PR #474).
- [ ] 실제 세션에서 학습 정리 생성까지 End-to-End - 못 함(기록 없음).

확인 결과 표기는 원 PR·Issue 본문과 커밋 기록에 적힌 실행 결과를 옮긴 것이다. 이번 문서 작업에서 테스트를 다시 실행하지 않았다(못 함).

## 재발 방지 및 남은 작업

- 세션 138처럼 모든 판정이 보류이면 근거가 0건이다(`screen-activity-uncertain-hold-session138-ERROR.md`).
- 본문에서 잘라낸 문자열을 개념 라벨로 쓰는 변경은 `docs/DATA_PRIVACY.md`의 저장·전달 기준을 먼저 확인한다.
