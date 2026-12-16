# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: session-all-uncertain-hold
- 기능명: 화면·탭 분석 판정(판단 보류)
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-16 19:09 ~ 19:17 (KST)
- 작성자: jae1
- 심각도: 높음
- 상태: 원인 확인 중
- 관련 Issue·PR: -

## 오류 제목

- 목표와 관련된 MDN 페이지를 보고 무관한 페이지도 열었는데 활성 시간 7분 전체가 "판단 보류"로 집계되고 개입·학습 정리가 없었음

## 실행 환경

- macOS 버전: 26.6.1
- Mac 모델·칩: Apple Silicon
- Electron 버전: ^44.1.0
- Node.js·pnpm: 기록 없음
- 화면 기록 권한: 해당 없음
- 카메라 권한: 해당 없음

## 재현 방법

1. 본인 Google 계정으로 로그인하고 임시 Chrome 프로필에 확장(v0.1.0)을 연결한다.
2. 목표 "QA 자바스크립트 문서 읽고 정리하기", 40분, 강도 "보통"으로 집중을 시작한다(세션 138).
3. 약 80초 간격으로 MDN 4페이지를 열고, 중간에 목표와 무관한 공개 페이지(위키 문서)를 90초 연다.
4. 약 7분 뒤 "집중 끝내기"로 끝낸다.

같은 조건에서 반복 재현했는지는 미확인(1회).

## 기대 결과

- MDN 구간은 목표 활동, 무관 페이지 구간은 다른 활동으로 집계된다. 다른 활동이 1분을 넘으면 포키 개입이 있다. 서로 다른 근거가 2개 이상이면 학습 정리가 생성된다.

## 실제 결과

- 종료 리포트: 목표 활동 0분 / 다른 활동 0분 / 판단 보류 7분, 분석 안 됨 0분, 포키가 부름 없음.
- 집중 기록: 판단 보류 7분.
- 학습 노트: "정리할 학습 내용이 부족했어요"(`INSUFFICIENT_DATA`).
- 확장 쪽: `POST /analysis-runs` 12건 전부 HTTP 200, 197~1,323ms, 순서·간격 정상.

## 오류 메시지

```text
(오류 메시지 없음. 12건 모두 200 응답, 결과가 UNCERTAIN)
```

## 원인 및 해결

- 추정 원인: 분석 완료 상태에서 결과가 UNCERTAIN이 됐고(리포트 수치로 본 추정), 처음 보류가 생긴 계층·분기가 AI 분류·목표 매칭 단계인지 서버의 판정 변환 단계인지는 미확정이다. MDN 페이지가 목표와 관련 있는데도 0분이므로 AI 쪽(1단계 UNCERTAIN, 2단계 근거 약함)이 가능성이 있다고 보나 근거는 약하다.
- 실제 원인: 확인한 사실: Desktop·확장 전송 구간은 정상(200, 순서 정상). 코드로 확인한 사실: 리포트의 판단 보류는 완료 상태 분석 중 relation이 UNCERTAIN인 것이고 그 밖의 상태는 분석 안 됨으로 집계된다. 근거가 0개면 학습 정리는 `INSUFFICIENT_DATA`가 필연이므로 학습 노트 증상은 별도 원인이 아니다. 확정 못 한 것: AI 분기(분류기 미로드·추출 상태·1단계 시간 초과·1단계 UNCERTAIN·목표 매칭 실패·근거 약함), 서버 분기(가드·세션 RUNNING 아님·재개 시각 불일치·eligible 위반) 중 어느 것인지.
- 해결 방법: 해결 전. 이 문서는 Desktop 쪽 확인 사실만 기록한다. 화면 문구·표기 오류 3건은 별도 문서로 고쳤다(`report-zero-focus-positive-bubble`, `report-sub-minute-label-mismatch`, `notes-insufficient-evidence-no-guidance`).
- 변경 파일: (Desktop 코드 변경 없음)

## 확인 결과

- [ ] 같은 방법으로 재현되지 않는다. (미확인)
- [ ] 권한 허용·거부 양쪽을 확인했다. (해당 없음)
- [ ] 앱 재실행 후 정상 동작한다. (미확인)
- [ ] 관련 기능의 회귀가 없다. (미확인)

## 재발 방지 및 남은 작업

- 담당 영역: AI·Backend. 확정에 필요한 정보는 아래와 같다. QA 기록에서 서버·AI 로그를 읽지 못했다.
  - AI 로그: 2026-12-16 10:09:58~10:15:21 UTC, 확장→서버 `analysis-runs` 12건의 traceId별 `ai.call.start`·`ai.call.ok`/`ai.call.fail`. 볼 필드는 `rule`, `reasonCode`, `decision`, `timedOut`, `stage1Ms`, `stage2Ms`, `matchStatus`, `contentSource`, `extractionStatus`, `error_code`.
  - Backend: 세션 138의 `analysis_runs` 행(status, relation, reasonCode, currentEligible, orderingUntrusted)과 일시정지 기록(`lastResumedAt`), 학습 근거 건수·동의 스탬프 일치 여부(개인 본문 제외).
- 서버가 분석 완료 때 최종 판정 변경 사유를 로그로 남기는 작업은 PR #605에서 진행 중이다(제목 기준, 병합 여부 미확인).
- 일시정지 여부는 확인하지 못했다.
