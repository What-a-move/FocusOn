# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: 화면 분석 실행(analysis-runs)·학습 정리
- 발생 일시: 2026-12-16 19:09~19:17 KST (QA 세션 138)
- 작성자: Backend
- 심각도: 높음(분석 결과 전체가 판단 보류가 되어 개입·학습 정리가 동작하지 않음)
- 상태: 원인 확인 중
- 관련 Issue·PR: Issue -, PR - (QA 기록: QA-세션1-학습세션-기록.md §9·§10)

## 오류 제목

- 확장 분석 요청 12건이 모두 200인데 결과가 전부 UNCERTAIN, 학습 정리가 INSUFFICIENT_DATA

## 실행 환경

- 운영체제: -
- Java: 25
- Spring Boot: 4.1.1
- 데이터베이스: -
- 실행 프로파일: -
- Client·AI 연결 상태: Desktop·Chrome 확장 연결, AI 서비스 상태 -

## API 정보

- Method: POST
- Endpoint: /api/v1/analysis-runs (확장), GET /api/v1/sessions/138/summary 및 학습 노트 조회(Desktop)
- 요청 조건: 학습 세션 138 RUNNING 중 확장이 TAB_META·CHROME_DOM을 2건씩 전송(MDN 문서 4개 페이지와 무관 공개 페이지 1개)
- 응답 상태 코드: analysis-runs 12건 모두 200(197~1,323ms)

## 재현 방법

1. Desktop과 Chrome 확장을 연결하고 목표 "QA 자바스크립트 문서 읽고 정리하기"로 40분 세션을 시작한다.
2. 확장을 연 Chrome에서 MDN 문서 4개 페이지를 약 80초 간격으로 열고, 그 사이 무관 공개 페이지를 90초 연다.
3. 약 7분 뒤 세션을 끝내고 종료 리포트와 학습 노트를 연다.
4. 같은 결과가 다시 나오는지는 확인하지 못했다. 재현 방법 미확인(1회 관측).

## 기대 결과

- MDN 4페이지는 목표 활동, 무관 페이지는 다른 활동으로 판정되고, 서로 다른 학습 근거가 2개 이상이면 학습 정리가 READY가 된다.

## 실제 결과

- 종료 리포트에서 7분 전부 판단 보류, 분석 안 됨 0분, 개입 없음. 학습 노트는 INSUFFICIENT_DATA(근거 2개 미만).

## 오류 메시지·로그

```text
서버 analysis 패키지에는 로그 출력문이 없어 서버 단계 로그가 없다(AnalysisAiClient가 X-Trace-Id 헤더만 전달).
AI 쪽은 traceId별 ai.call.start / ai.call.ok / ai.call.fail 을 남기지만 이번에는 접근하지 못했다.
조사한 traceId(일부): 2b12a55f-2c71-4e66-8937-727a4f404a0f, a830f2ab-f342-40a8-817e-c465509670e2
```

## 원인 및 해결

- 추정 원인: AI 분기 C(1단계가 UNCERTAIN) 또는 D(2단계 목표 매칭 약함·실패)가 가능성 있음. 근거가 약하며, 리포트 수치(분석 안 됨 0분, 판단 보류 7분)로 보아 분석은 완료 처리된 뒤 relation이 UNCERTAIN이었다고 추정한다.
- 실제 원인: 확정하지 못함. 확인한 사실만 적는다. (1) 확장→서버 12건은 모두 200이라 전송 단계는 정상이다. (2) 서버는 AnalysisRunStore.java:140~207에서 가드 설정, 세션이 RUNNING이 아님, lastResumedAt != prepared.runningSince()면 finalDecision이, latest 아님·순서 불신·currentEligible 위반·목표 버전 불일치면 eligibleDecision이 unavailable()(UNCERTAIN/ANALYSIS_UNAVAILABLE)로 바꾼다. (3) 학습 근거 reviewEvidence는 동의 스탬프가 일치할 때만 저장되고(AnalysisRunStore.complete), LearningSummaryWorker.MIN_EVIDENCE=2(LearningSummaryWorker.java:46)라 근거가 2개 미만이면 AI 호출 없이 INSUFFICIENT_DATA가 된다. 즉 INSUFFICIENT_DATA는 판단 보류의 결과이며 독립 원인이 아니다. 원인 후보는 AI 분기 A(classifier 미로드·extractionStatus 비정상), B(1단계 타임아웃), C, D와 서버 분기 E 중 어느 것인지 가려내지 못했다.
- 해결 방법: 해결하지 않음. 코드 변경 없음.
- 변경 파일: 없음

## 확인 결과

- 이번 문서 작성에서는 코드를 실행하지 않았다(문서만 변경). 실제 실행한 명령은 없다.
- 필요한 정보(확인 전까지 상태를 해결로 바꾸지 않는다).
  - AI 담당: 2026-12-16 10:09:58~10:15:21 UTC의 위 traceId별 ai.call.start·ai.call.ok·ai.call.fail 로그. 필드 rule, reasonCode, decision, timedOut, stage1Ms, stage2Ms, matchStatus, contentSource, extractionStatus, error_code. 먼저 MDN 첫 TAB_META와 첫 CHROME_DOM 2건.
  - Server 담당: 세션 138의 analysis_runs 행(status, relation, reasonCode, currentEligible, orderingUntrusted, source), 일시정지 기록과 lastResumedAt, 학습 근거 건수, 동의 스탬프 일치 여부. 개인 본문은 제외하고 읽기 전용으로 조회한다.

## 재발 방지 및 남은 작업

- 관측 공백: 서버 analysis 패키지에 분석 이벤트 로그가 없어 서버 단계(분기 E)를 로그로 구분할 수 없다. 분석 완료 시 traceId, status, relation, reasonCode, finalDecision이 unavailable()로 바꾼 사유(가드, RUNNING 아님, 재개 구간 불일치, eligible 위반)를 남기는 로그를 추가한다. 개인 본문과 URL은 남기지 않는다. 별도 Issue로 등록한다(아직 없음).
- 위 정보로 분기를 확정한 뒤 이 문서의 실제 원인·해결·재발 방지를 갱신한다. 담당 영역은 AI(분기 A~D)와 Server(분기 E)다.
