# Backend 결정 기록

## 2027-01-02 동의 문서 버전 2027-01-02 · 개입 정책 v3 기본값

- 동의 문서에서 화면 글자를 읽는 조건을 실제 동작에 맞추고, 서버에 저장하지 않는 자리 비움 기록의 1년 보관 문구를 뺐다. 기존 사용자에게 다시 동의받지 않는다(사용자 결정). 이전 버전의 저장 동의는 계속 유효하다.
- Desktop과 같은 PR에 담는다. 서버와 앱의 버전이 다르면 새 동의 저장이 `LOCAL_CONSENT_VERSION_MISMATCH`로 막힌다.
- 새 세션의 개입 정책 기본값을 v2에서 v3로 바꾼다(사용자 결정). 진행 중인 세션은 시작할 때 고정한 버전을 유지한다. 되돌릴 때는 `FOCUSON_INTERVENTION_POLICY_VERSION=v2`로 두고 Backend 컨테이너를 재생성한다. v3를 켠 실앱 QA는 남아 있다.

## Issue #698 개입 정책 v3 유예와 공백

- 일반 전경 전환·분석 보류는 첫 중단부터 20초까지 이어지며, 확정 `UNCERTAIN`이면 60초까지 보류한다. 공부 복귀는 15초에 확정 종료한다. 동일 전경에서 무관 판정 사이에 생긴 5초 이하의 재분석 공백만 누적한다.
- Receipt가 없어 이전 알림의 실제 전송 여부가 불명확하면 기존 계약대로 후속 후보 생성을 보류한다. 같은 전경의 pending 후보는 분석 완료 전까지 조회에서 숨긴다.
- 저장된 정책 버전과 시각을 기존 JSON으로 보존한다. 정책 기본값은 v2이며(2027-01-02에 v3로 변경) 스키마 마이그레이션은 없다.

## 2026-12-20 v0.1.2 Backend 정합성·실배포 안정화

- 분석 요청의 기준 목표는 세션 시작 사본이 아니라 검증된 `goals[0]`이다. 교체 후에도 AI 계약(`goalSnapshot`·`context.goalId`·`goal.goalId` == `goals[0]`)을 지킨다. 리포트 제목(`goalTextSnapshot`)은 그대로다.
- 기기 해제·계정 삭제·24시간 방치로 끝낸 세션의 `endReason`은 기존 `HEARTBEAT_TIMEOUT`을 쓴다. `SESSION_ABANDONED` 응답과 클라이언트가 이 값에 묶여 있어서다. 사유 분리는 FE 합의 후 별도로 한다.
- 24시간 방치 기준은 `updated_at` 컬럼이 없어 시작·재개·heartbeat·일시정지 구간 시각 중 가장 늦은 값으로 계산한다. `ENDING`은 짧은 전이 상태라 대상에서 뺐다.
- V22에서 "만료 질문 이력은 자동 삭제하지 않는다"고 했던 결정을 바꾼다. `DATA_PRIVACY.md`와 v0.1.2 운영 감사에 따라 `goal_clarification_sessions`는 `expires_at`(24h) 경과 시 지운다. 목표가 참조하는 행(FK)은 남긴다. 지운 세션을 다시 요청하면 `VALIDATION_ERROR` 대신 `NOT_FOUND`가 될 수 있다.
- `user_devices.display_name`은 NOT NULL이라 계정 파기 시 `삭제된 기기`로 덮어쓴다. 기기 행은 남긴다.
- 426 필터는 Spring Security 앞에 둬 만료 token을 가진 구버전 앱도 401이 아니라 426을 받게 한다. 헤더가 없거나 틀리면 통과시켜 v0.1.0·Extension을 막지 않는다.
- 목표 AI는 호출당 18초 deadline에 재시도 1회로 줄여 최악 37초로 nginx 60초 안에 둔다. 연결 오류 등 알 수 없는 전송 실패는 재시도 가능으로 본다.
- `/observation-context`·`/interventions`의 잠금은 쓰기 경로와 계정 잠금 순서를 공유해 이번에 바꾸지 않는다.
- EC2는 하나라 `main` push만 자동 배포한다. `dev`가 앞선 상태에서 `main` 배포가 돌아 롤백되는 사고를 막기 위해서다.

## 2026-12-19 #671 동의 문서 버전 2026-12-19

- Desktop 동의 문서의 국외 이전 고지를 보완해 서버의 현재 버전도 `2026-12-19`로 올린다. 이전 버전의 저장 동의는 계속 유효하고 DB 변경은 없다.
- Desktop과 같은 PR에 담는다. 서버만 먼저 배포되면 앱이 `LOCAL_CONSENT_VERSION_MISMATCH`로 막힌다.

## 2026-12-18 #651 동의 문서 버전 2026-12-18

- AI #650으로 목표 보조·학습 정리의 LLM이 OpenAI 우선이 되어 Desktop 동의 문서의 외부 AI 제공자 표기를 고쳤다. 서버의 현재 버전도 `2026-12-18`로 올린다. 이전 버전의 저장 동의는 계속 유효하고 DB 변경은 없다.
- Desktop과 같은 PR에 담는다. 서버만 먼저 배포되면 앱이 `LOCAL_CONSENT_VERSION_MISMATCH`로 막힌다.

## 2026-12-17 #624 동의 문서 버전 2026-12-17

- Desktop #618의 개인정보 처리방침에 PostHog(미국) 사용 통계 전송 고지를 추가해 서버의 현재 버전도 `2026-12-17`로 올린다. 신규 동의의 현재 버전 검증, 기존 동의의 유효성 및 DB 스키마는 유지한다.
- #618 소스는 `dev`에 반영됐다. 새 Desktop 빌드가 배포 가능한 상태에서 서버 PR 병합과 앱 게시를 같은 날, 가능한 가까운 시각에 진행한다. 서버 PR 병합은 EC2 자동 배포를 시작한다.

## #596 목표 문구 검증과 저장 한도

- [목표 설정 정본 §6.1](https://app.notion.com/p/3de0b6e5e64c80b6b067f5547e7dbcfd)과 Desktop 결정 055를 따른다. 신규 입력은 ASCII 영문자와 한글 음절·자모를 검사해 40자 또는 100자 상한을 적용한다. Backend가 먼저 배포되는 동안에는 긴 목표가 AI 분석에 들어가지 않도록 신규 입력 상한을 40자로 유지한다. AI #585 배포 확인 후 설정을 켜면 영어 전용 상한을 100자로 올린다. 저장 제약은 2~100자이며 기존 목표를 읽고 세션에서 사용하는 흐름은 유지한다.

## 2026-12-07 #545 보호한 시간은 합계로만 알린다

- Desktop 리포트 안내용 `privacyBlockedDurationMs`를 더한다. `activityTimeline`에 `PRIVACY_BLOCKED` 구간을 넣지 않는다. 타임라인에 새 값을 넣으면 배포된 앱과 누적 패턴·복귀 계산이 함께 바뀌기 때문이다.
- 첫 이탈 분포는 새 필드로 준다. 기존 `firstOffTaskMs`는 배포된 앱이 10개를 넘으면 화면을 읽지 못해 그대로 둔다.

## 2026-12-06 #479 동의 문서 버전 2026-12-05

- 개인정보 처리방침·화면 분석 동의에 국외 이전 고지(TypeSafe JEV·Anthropic, 미국)가 추가돼 `CURRENT_CONSENT_VERSION`을 `2026-09-17`에서 `2026-12-05`로 올린다. Desktop #524와 **같은 날** 배포한다.
- 서버는 새 동의를 현재 버전으로만 받는다(다른 버전은 400 `VALIDATION_ERROR`). 옛 버전으로 저장된 동의는 그대로 유효하고 온보딩도 완료로 남는다. 기존 사용자의 재동의 요구는 서버가 하지 않는다(별도 결정 필요).
- 앱과 서버의 동의 버전이 다르면 어느 쪽이 먼저 나가도 동의를 저장할 수 없다(앱이 버전 불일치를 막는다). 막히는 구간은 두 가지다.
  - 새 앱 + 옛 서버: 앱 배포 뒤 서버 배포 전까지. 서버 PR을 머지하면 자동 배포(약 3분, 재시작 20초)되므로 이 구간이 가장 짧다.
  - 옛 앱 + 새 서버: 서버 배포 뒤 사용자가 앱을 업데이트하기 전까지. 구간이 길 수 있다.
- 배포 순서: ① 랜딩 `/privacy`·`/terms` 배포 → ② Desktop #524 빌드 배포 → ③ 곧바로 서버 #530 머지 → ④ EC2에서 `currentVersion` 확인. ②와 ③ 사이를 몇 분 안으로 줄인다. 순서와 시각은 Desktop #524 담당과 배포 전에 확정한다.

## 2026-12-06 #528 배포용 전환

- 소프트웨이브가 끝나 시연 로그인(`POST /auth/demo/exchange`)·티켓 코드·시연 스크립트·`FOCUSON_DEMO_LOGIN_ENABLED`를 지운다. 이미 적용된 V42는 두고 V43으로 `demo_login_tickets`를 지운다. 아래 2026-12-01 #508 기록은 당시 결정이며 현재는 폐기됐다.
- `server.forward-headers-strategy`를 `native`로 바꾼다. nginx(`X-Forwarded-For` 전달 확인) 뒤에서 모든 요청의 IP가 같게 보여 IP당 한도(갱신 10분 300회 등)를 전체 사용자가 나눠 쓰던 문제를 고친다. 신뢰하는 프록시(사설 주소)가 붙인 값만 쓰므로 클라이언트가 보낸 가짜 헤더는 실제 IP 앞에 있어 무시된다.
- 집중 시작·연장 최대 시간을 5시간에서 12시간(`43,200,000ms`)으로 올린다(소프트웨이브 피드백). 5시간을 전제로 한 다른 서버 코드는 없다(자동 정리 180초, 멱등 기록 24시간, 세션 보관 1년). Desktop 최대값 변경(#525)과 같은 날 배포한다. 서버가 먼저 나가도 문제없다.

## 2026-12-01 #508 행사 시연은 1회용 티켓으로 로그인한다

- 사용자 결정으로 행사 계정은 Google 식별자 없이 서버에서 만들고, 부스 Mac은 1회용 티켓으로 기존 형식의 Desktop token을 받는다. 최초 Google 로그인·수동 기기 등록 없이 시연하기 위해서다.
- 로그인 우회 통로가 되지 않도록 기본은 꺼 두고, 티켓은 SHA-256만 저장하며 조건부 갱신 한 번으로 소비한다. 발급 API는 두지 않고 EC2에서 스크립트로만 만든다. 행사 뒤 `FOCUSON_DEMO_LOGIN_ENABLED=false`로 끈다.
- 동의는 사람이 해야 하므로 계정에 미리 넣지 않는다. 예시 기록에 필요한 기기는 로그인에 쓸 수 없는 해제 상태로 둔다.

## 2026-11-30 #478 할 일 종류는 조회 시 단어 규칙으로 나눈다

- 사용자 결정(오늘 서비스에 포함, 키워드 규칙)이다. 앞선 "goalTypes는 빈 배열" 기록(#420, 마감 전후 합의)을 대신한다.
- 회차의 첫 번째 할 일로 종류를 정한다. 무관 시간은 어느 할 일인지 알 수 없어 회차 단위로 묶는다. 할 일 문장은 응답·로그에 넣지 않고 결과를 저장하지 않는다(DB 변경 없음).
- 한계: 목록에 없는 표현은 `기타`가 되고, 여러 종류의 할 일을 담은 회차도 첫 번째 종류로만 센다.

## 2026-11-30 #477 대기 구간을 마감 전에 반영

- 사용자 결정으로 오늘 서비스에 포함한다. 아래 "마감 뒤 반영" 합의(2026-11-30 앞선 기록)를 대신한다. 서버 #480을 먼저 올리고 Desktop #482는 FE가 확인해 반영한다.

## 2026-11-30 #477 대기 구간은 일시정지와 따로 저장한다

- `session_pauses`에 넣으면 멈춤 횟수·자동 멈춤 표시와 Desktop의 사유 해석이 바뀐다. 새 테이블에 두고 리포트 계산에서만 활동이 아닌 구간으로 합친다.
- 대기를 벗어나는 명령(연장·종료)에서 한 번에 닫힌 구간을 저장한다. heartbeat는 바꾸지 않는다. 세션 삭제 때는 FK `ON DELETE CASCADE`로 함께 지운다.

## 2026-11-30 #495 요청 한도 상향

- 일반 인증 API는 분당 60회에서 180회로, 분석 요청은 분당 8회에서 40회로 올린다(2초 머무름이면 분당 30회). 토큰 갱신은 일반 API와 분리해 사용자·기기당 60회를 유지한다. 배포 QA에서 설정 연속 저장이 429가 됐고, #486 뒤 확장의 분석 간격이 짧아졌기 때문이다. 로그인·갱신·연결 코드 한도는 그대로다.
- 트레이드오프: 분석 한도가 늘어 AI·JEV 호출 상한도 커진다. 한도는 계속 단일 서버 메모리 fixed window다.

## 2026-11-30 Backend 이미지 빌드에서 apt 제거

- Ubuntu 패키지 저장소 장애로 배포가 두 번 실패했다. 이미지에 curl을 설치하지 않고 상태 확인을 bash `/dev/tcp`의 readiness 200 확인으로 바꾼다. 빌드가 의존하는 외부 저장소를 줄이기 위해서다.

## 2026-11-30 #489 dev 머지 시 테스트 서버 자동 배포

- 사용자 결정으로 `dev`의 server·AI·배포 워크플로 push도 EC2에 배포한다. 시연 준비 중 최신 `dev`를 바로 확인하기 위해서다. 배포 전 DB 백업·복원 확인은 그대로다.
- `main` push 배포는 유지하며 같은 서버를 `main`으로 바꾼다. 발표 직전의 머지는 서버를 재시작시키므로 시간을 맞춘다.

## 2026-11-30 마감 전후 범위 합의

- 연장 대기 구간의 시간순 표시는 마감 뒤 서버가 구간을 내려주는 방식으로 진행한다. 그때까지 Desktop은 위치를 확정할 수 없으면 서버의 판정별 합계를 보여 준다(#467).
- 누적 패턴의 `goalTypes`는 분류 기준이 없어 빈 배열로 두고, Desktop은 마감 전 해당 영역을 숨긴다(#471).
- 학습 정리 근거는 본문에서 잘라 낸 식별자를 받지 않기로 했다(#462). 서버 저장 규칙은 그대로이고 AI가 보내는 라벨의 출처만 좁힌다.
- 테스트 서버 재배포와 `main` 자동 배포 전환(#453·#454)은 따로 정한다.

## 2026-11-29 #420 누적 패턴은 저장 없이 조회 시 회차별 투영을 합친다

- 회차 요약·일간 리포트와 같은 `SessionActivityReader` 투영을 써서 기준이 갈라지지 않게 한다. 최대 60일 회차를 읽지만 집계 테이블은 두지 않는다. 기간은 고정 `studyDate`로 고르고, 칸 분할만 요청 시간대로 한다. 할 일 종류는 서버 분류가 없으므로 임의 라벨을 만들지 않고 빈 배열로 둔다.

## 2026-11-29 #421 Chrome 보호 상태는 새 저장 없이 현재 Extension 관측에서 읽는다

- Extension이 이미 보호 관측을 보내므로 별도 상태 갱신 API 없이, 유효한 Extension 전경 context의 현재 관측을 실시간 정책과 같은 순서 규칙으로 골라 상태를 정한다. 남은 시간은 context lease를 따른다. 탭·전경 변경은 새 관측·새 context가 대신하므로 이전 상태를 따로 지우지 않는다.

## 2026-11-29 #418 복귀는 다음 이탈 알림 전 첫 관련 화면으로만 연결한다

- 한 복귀를 두 알림에 쓰지 않도록 다음 이탈 알림 전까지만 찾고, 멈춤을 넘으면 같은 실행 구간이 아니므로 연결하지 않는다. #450에서 첫 SENT 확인부터 검증된 복귀까지 30초 이하를 "바로 돌아옴"으로 확정했다. 복귀가 없으면 null, 확인된 복귀가 30초를 넘으면 false다.

## 2026-11-29 #417 회차 흐름은 저장된 판정을 다음 관측까지 이어 계산한다

- 새 테이블 없이 조회 시 분석 기록과 멈춤 구간으로 계산한다. 한 판정은 다음 관측·멈춤·종료까지 유효하다는 실시간 정책 전제를 그대로 쓰고, 제목만 본 무관 판정은 `UNCERTAIN`으로 센다. 실패·보호는 구간을 만들지 않아 "분석 안 됨"으로 보인다. 별도 집계 요청에 따라 `EXCLUDED / SKIPPED`는 회차 요약의 제외 시간으로 보인다.

## 2026-11-29 #416 학습 정리 관찰 문장은 개념 이름으로 만든 고정 문장을 임시로 보낸다

- 팀 결정 A(2026-11-29): 학습 정리는 개념 이름만으로 만든다. 화면 관찰 문장은 저장하지 않는다.
- AI #414는 근거마다 `observation`(1~120자)을 필수로 받지만 서버는 DATA_PRIVACY에 따라 화면 본문을 저장하지 않는다. AI가 선택값으로 바꿀 때까지 "화면에서 '개념' 개념을 확인했습니다." 형태의 고정 문장만 보내 원문 없이 연동을 연다. AI 스키마가 정의 밖 필드를 거절하므로 `requestId`·`evidenceId`·`observedAt`은 보내지 않는다.

## 2026-11-29 #415 철회한 사용자의 학습 근거는 바로 지운다

- 팀 결정 2-B. 90일 보관 대신 철회 즉시 삭제한다. 동의 저장 transaction 안의 `RequiredConsentWithdrawal` 이벤트로 지워 철회 기록과 삭제가 함께 확정된다. 이미 생성된 학습 정리(복습 노트)는 근거와 별개로 1년 보관을 따른다.
- 근거 조회와 AI 요청 사이의 철회를 반영하기 위해 사용자 → 정리 행 잠금 아래 동의와 시도 번호를 확인한 뒤 비동기 HTTP 요청을 제출한다. AI 응답 대기는 잠금을 해제한 뒤에도 진행되며, 결과 저장 때 기존 시도 번호와 GENERATING 상태를 다시 확인한다.

## 2026-11-28 #389 세션 데이터는 세션 단위로 1년 뒤 통째로 지운다

- DATA_PRIVACY 보관 기간을 따라 종료 후 1년이 지난 세션을 하위 기록과 함께 지운다. 항목별로 따로 지우지 않고 세션 단위로 지워 남은 조각이 생기지 않게 한다. 삭제 순서는 탈퇴 계정 정리와 같고, 목표·동의 이력·설정은 세션 데이터가 아니므로 남긴다.

## 2026-11-28 #383 메신저 보호 판정과 시간 집계

- DR-025·DR-026 및 VERIFIED 분석 POST 명세를 적용한다. 공개 판정은 `PRIVACY_BLOCKED`이며 미등록인 경우의 이탈 신호는 내부 정책에만 사용한다. 관측 시점의 집중 설정과 비교한 뒤 `LEARNING` 또는 `OTHER`만 분석 행에 저장한다.
- 기존 보호 요청은 기존 경로를 유지하며 전경과 순서가 유효한 관측만 구간을 바꾼다. 설정 변경은 새 관측에서 반영된다. [기획서](features/learning-messenger-analysis-PLAN.md).

## 2026-11-28 #384 학습 근거 저장의 동의 확인

- #384는 접수와 완료의 약관·개인정보·화면 분석 동의 버전과 서버 동의 시각이 일치할 때만 학습 근거를 저장한다. 공개 분석 응답 및 개입은 기존 완료 정책을 따른다.

## 2026-11-28 #381 딴짓 종류는 서버 고정 목록으로 분류

- 결정: AI를 부르지 않고 `urlHost`(가장 구체적인 상위 도메인부터)·`appName` 고정 목록으로 정하며 목록 밖은 `OTHER`다. 카테고리만 저장하고 host·앱 이름은 저장하지 않는다. 최종 relation이 UNRELATED일 때만 값을 둔다(메타데이터만 근거인 UNRELATED 포함, 명세 그대로).
- 이유: Notion 리포트 설계서("서버가 도메인·앱 목록 규칙으로 정한 카테고리 하나")와 데이터 최소화.

## 2026-11-28 #379 근거는 완료 재검증을 통과한 판정에서만 저장

- 결정: `AnalysisRunStore.complete`의 최종 판정에 남은 근거만 같은 transaction에서 저장한다. 동의는 `SCREEN_ANALYSIS`를 그대로 쓰고(Desktop 문구 반영), 같은 개념은 정규화 라벨 해시로 세션당 1건, 보관은 분석 실행과 같은 종료 후 90일이다.
- 이유: #364가 정한 폐기 규칙(동의·보호·세션·목표 재검증)을 저장에도 그대로 적용하면 별도 동의 재확인 경로 없이 철회 후 저장을 막을 수 있다. 종료 뒤 완료분 예외는 아직 합의 전이라 넣지 않았다.

## 2026-11-27 #374 하루 목표는 세션 시작 때 고정하고 그날 첫 세션 값으로 판정

- 결정: 세션을 처음 저장할 때 사용자 하루 목표를 함께 고정한다. 달성은 그날 확정 세션 합계 ≥ 그날 첫 세션의 고정 목표이며, 도입 전 세션은 기본 60분으로 본다. 진행 요약의 기본 날짜는 최근 세션 시간대(없으면 Asia/Seoul)의 오늘이다.
- 이유: Notion 계약(목표를 바꿔도 지난 날짜 결과 불변)을 따르고, 저장 뒤 갱신으로 세션 명령 버전이 오르는 것을 막는다.

## 2026-11-27 #373 새 설정은 선택 필드, 주간 목표 null은 지우기

- 결정: 새 필드는 PUT에서 없으면 저장값을 유지한다. `weeklyTargetMs`만 "없음"과 "null"을 구분해 null을 미설정으로 저장한다(JSON 원본으로 받음). 하루·주간 목표는 분 단위 ms만 받는다.
- 이유: Notion 호환 규칙(기존 Desktop의 4필드 요청 허용)과 주간 목표 해제를 함께 만족한다.

## 2026-11-27 #364 학습 정리 근거 수신 범위

- 기존 AI 판정의 정규화와 완료 시점의 세션·목표 재검증을 근거에도 적용한다. 근거 누락이나 형식 오류는 해당 근거만 버린다. 개념의 의미 검증은 AI가 담당하며 서버는 출처·본문 유무, 구조와 안전 조건을 확인한다.
- 종료 뒤 완료한 분석의 공개 판정은 현재 흐름의 `UNCERTAIN`을 따른다. 노트 전용 30초 예외는 사용자 저장·생성 동의와 연결되는 후속 작업이다. [기획서](features/analysis-review-evidence-PLAN.md).

## 2026-11-26 #318 회고 메모는 학습 정리와 같은 민감정보 기준으로 거절

- 결정: 민감정보 패턴을 `common.privacy.SensitiveText`로 옮겨 학습 정리 저장 검사와 회고 메모 검사가 같이 쓴다. 메모에 민감값이 있으면 부분 마스킹하지 않고 400으로 거절하며 응답에는 필드 이름만 준다. 동시 저장은 세션 행 잠금으로 막는다.
- 이유: 기준이 두 곳에서 갈라지지 않게 하고, 사용자 원문을 응답·로그로 되돌려 보내지 않는다.

## 2026-11-26 #317 일시정지 구간은 세션 명령 트랜잭션에서 여닫는다

- 결정: 구간은 pause·자동 일시정지와 같은 트랜잭션에서 열고 resume에서 닫는다. 세션당 열린 구간은 하나이며, 남은 열린 구간이 있으면 새 일시정지 시각으로 먼저 닫는다. 시각은 서버 시각이다.
- 이유: 세션 상태와 구간이 어긋나지 않아야 하고, 예외 상황에서도 일시정지 명령이 500으로 실패하면 안 된다.
- 종료: 일시정지 중에 세션을 끝내면 마지막 구간은 닫지 않고 `resumed_at`을 NULL로 둔다. Notion API 명세 `GET /api/v1/sessions/{sessionId}/pauses` 응답 설명("종료 전 일시정지 중이면 마지막 resumedAt은 null")과 ERD `session_pauses`("resumed_at은 재개 없이 끝나면 NULL")를 따른 것이다. 리포트는 마지막 열린 구간을 세션 종료 시각까지로 본다.

## 2026-11-25 #320 교체는 같은 자리 덮어쓰기, 수정 잠금은 할 일 사본 기준

- 결정: 교체는 `session_goals`의 해당 자리를 새 할 일 사본으로 덮어쓰고 이력을 남기지 않는다. 세션 시작 목표(`learning_sessions.goal_id`·`goal_text_snapshot`)는 리포트 제목이라 그대로 둔다. 목표 수정·삭제 잠금은 사본이 있는 세션이면 사본만 보고, 사본이 없는 옛 세션만 시작 목표를 본다.
- 이유: 재설계 정리(덮어쓰기·이력 없음)를 따르고, 교체로 빠진 할 일을 세션 중에도 고칠 수 있어야 한다. 새 세션은 시작 때 고른 할 일을 모두 사본으로 남긴다.

## 2026-11-24 #314 범위는 PATCH로 덮어쓰고, 다시 만들기는 별도 요청

- 결정: 문구 수정 시 PATCH에서 AI를 부르지 않는다. 문구가 바뀌면 이전 범위를 비우고, Desktop이 `POST /goals/{id}/profile`로 다시 만든다. 같은 문구 재전송은 범위를 지우지 않는다.
- 이유: Desktop이 「다시 만들기」 버튼을 직접 두기로 했고(2026-11-24 요청), PATCH가 AI 지연에 묶이지 않는다. 재설계 정리의 「문구 수정 시 다시 확장」은 이 버튼으로 대신한다.

## 2026-11-25 #342 기존 v2에 선택 가능한 비율 조건 추가

- 같은 실행 구간의 확정 판정 시간을 10분 창으로 잘라 기존 알림 경로에서 평가한다. 관련 시간 조각은 설정이 활성화된 환경의 기존 정책 JSON에 서버 시각만 보관한다.
- 이전 JSON에서 누락된 관련 시간을 추정하면 이탈 비율이 커지므로 첫 추적 시점 이후만 비교한다. 분모·발동값·최소 관측 시간은 운영 정책으로 확정될 때까지 설정을 비활성으로 둔다.

## 2026-11-25 #347 개입 타임라인과 미전송 근거에 현재 목표 버전 적용

- 기존 정책 JSON에 goalVersion을 보관한다. 값이 없는 JSON은 버전 1에서만 재사용한다. 새 목표 버전의 관측을 받으면 이전 누적과 미전송 후보를 정리한다.
- 실제 전송의 증거인 receipt는 기존 방식으로 인정한다. 5분 cooldown과 전송 여부 불명 시 보류는 유지한다.

## #350 재분석 직전 FAR 시간 보존

- #350은 검증된 Desktop 재분석 예약 시 기존 FAR 체크포인트를 한 번 합산한 뒤 닫는다. 분석 대기, 보호, 이전 목표·전경은 합산에 사용하지 않는다.

## 2026-11-24 DR-030 세션 명령 버전과 할 일 버전을 분리

- 순서대로 고정한 목표 사본을 분석 AI에 전달한다. 목표 집합 변경은 별도 버전을 증가시키므로 일시정지·재개에 쓰는 명령 버전과 충돌하지 않는다.
- 분석 뒤 다른 목표 버전이 활성화되면 이전 요청의 결과를 보류한다. 유효한 관련 판정에 목표 집합 내부의 매칭 ID만 연결한다.
- FAR 누적은 검증된 본문 관측과 전경 heartbeat로 확인한다. 전경 이동·분석 대기나 판정 근거 부족 사이의 시간은 제외한다.

## 2026-11-23 #313 할 일 목록은 학습 노트 목록과 같은 cursor 형식

- 결정: `GET /goals`는 `{items, nextCursor}`, 최신순(`goalId DESC`), limit 기본 20·1~50으로 둔다. `todoStatus`만 바꾸는 PATCH는 활성 세션 검사를 하지 않는다.
- 이유: Desktop이 이미 쓰는 목록 형식과 맞추고, 세션 중 할 일 완료 표시는 세션 사본에 영향을 주지 않는다.

## 2026-11-23 #319 matchStatus는 판정을 버리지 않는 보조 값으로 받음

- 결정: AI 응답에 `matchStatus`가 없거나 허용 밖이면 판정은 그대로 쓰고 값만 null로 둔다. 확정 RELATED가 아니면 저장하지 않고 DB CHECK로도 막는다. 마이그레이션은 V28이다.
- 이유: AI 배포 순서와 상관없이 서버를 먼저 올릴 수 있고, 보조 값 오류로 딴짓 판정까지 잃지 않는다. V26·V27은 #300·#301이 이미 사용했다.

## 2026-11-21 #301 휴식 제안의 "이탈 1회"는 강도별 반복 기준을 넘긴 딴짓 구간

- 결정: 설계서 8.1의 "이탈 이벤트"를 강도별 반복 기준(약하게 60초·보통 30초·적극 20초)을 넘긴 딴짓 구간으로 본다. 시작 시각이 5분 이내로 이어진 이탈이 3회 이상이면 그 순간 이탈 알림 대신 휴식 제안을 만들고, 실행 구간마다 한 번만 만든다.
- 이유: 알림 자체를 세면 5분 알림 간격 때문에 "5분 이내 3회"를 거의 만족할 수 없다. 기존 반복 규칙과 같은 기준이라 짧은 화면 전환은 세지 않는다. 「잠시 쉬기」 뒤 재개하면 실행 구간이 바뀌어 자연스럽게 다시 센다.

## 2026-11-21 #300 NOT_OFF_TASK는 기존 반응 API의 새 값으로 받음

- 결정: 새 엔드포인트 없이 기존 acknowledgements의 `action`·`status`에 `NOT_OFF_TASK`를 더한다. `OFF_TASK` 알림에만 허용하고, 다른 반응처럼 첫 결정만 남긴다. 딴짓 구간에는 영향을 주지 않는다.
- 이유: 반응 하나를 고르는 기존 흐름과 같고, Desktop은 PENDING만 읽어 하위 호환된다. 오판 신고가 구간·알림 간격을 바꿀지는 팀이 정하지 않았다.

## 2026-11-21 #299 삭제 계정은 하루 유예 뒤 학습 기록을 지우고 동의 이력은 남김

- 결정: 계정 삭제 24시간 뒤 학습 기록을 익명화가 아니라 삭제한다. 동의 이력과 익명화된 계정·Google 연결 행은 남기고, 기기·토큰·연결 코드는 별도 보관 기준 작업으로 둔다.
- 이유: 학습 기록은 계정 없이 쓸 곳이 없어 삭제가 가장 단순하다. 유예는 무신호 종료(180초)와 학습 정리 작업이 끝날 시간을 주면서 30일 기준 안에 든다. 동의 이력은 DATA_PRIVACY상 3년 보관이다.

## 2026-11-21 #298 목표 세분화는 서버 대화 상태로 받아 목표마다 저장 (2026-11-23 수정)

- 결정: Goal AI의 `goalProfileDraft`는 공개 응답에 싣지 않고 서버 대화 상태에 보관했다가, AI 확인 목표 생성 시 `goals.profile_json`에 저장한다. 세션 시작 때는 목표 문구·세분화 사본을 `session_goals`(세션당 최대 3개, 지금은 1개)에 고정한다. 형식이 어긋나면 버리고 목표 생성은 막지 않는다. 문구를 수정하면 지운다.
- 이유: 재설계 A-1은 1차에서 사용자에게 숨기기로 했고, Desktop 계약을 바꾸지 않고 붙일 수 있다. 2026-11-23 팀이 세션당 목표 1개 원칙을 버리고 할 일 최대 3개 선택으로 정해, 세션 쪽 사본을 처음부터 목록으로 둔다. 세분화는 판정 보조라 시작을 막으면 안 된다.

## 2026-11-21 #297 개입 근거는 마지막 판정이 아니라 구간을 이은 무관 판정

- 결정: 이벤트의 `analysis_run_id`에는 타임라인의 `offTaskRun`(열린 딴짓 구간을 마지막으로 이어 준 무관 판정)을 저장한다.
- 이유: v2에서 판단 보류로 멈춘 뒤 cooldown이 풀린 heartbeat에서 알림이 생기면 `latestRun`은 보류 판정이 된다. 오판 신고의 정답 데이터가 틀어지지 않게 근거를 무관 판정으로 고정한다.

## 2026-11-21 #296 판단 보류 구간 멈춤을 정책 v2로 분리

- 결정: 판단 보류·분석 장애는 딴짓 구간을 끊지 않고 멈추는 규칙을 정책 `v2`로 넣고 새 세션부터 적용한다. 알림 조건 표는 v1과 같다.
- 이유: 진행 중 세션의 저장된 타임라인과 섞이지 않게 하고, 세션에 고정된 정책 버전 원칙(API_CONTRACT)을 지킨다. snapshot 구조가 같아 마이그레이션이 필요 없다.

## 2026-11-19 #290 계정 삭제 시 Google 연결 처리

- 결정: 삭제 시 `oauth_identities`를 `unlinked_at=now`, `provider_subject='deleted:<행 ID>'`로 바꾸고 닉네임을 해제한다. 같은 Google 계정의 다음 로그인은 새 계정을 만든다. 학습 기록 삭제·익명화는 후속 작업으로 분리한다.
- 이유: `(provider, provider_subject)` 전체 유일성(V1)을 유지하면서 재가입을 막지 않고, Google sub를 남기지 않아 DATA_PRIVACY의 탈퇴 계정 익명화 기준에 맞춘다. 닉네임 유일 인덱스가 다른 사용자를 막지 않게 한다.
- family 폐기 사유는 기존 CHECK에 있는 `DEVICE_REVOKED`를 써서 마이그레이션을 추가하지 않았다.

## 2026-11-21 #289 학습 노트 목록의 불량 READY 처리

- 결정: 목록은 단건 조회의 READY 검증에 실패한 항목만 빼고 나머지를 반환한다. 다음 커서는 건너뛴 행까지 포함한 마지막 조회 행 기준이라, 한 페이지 항목 수가 `limit`보다 적어도 `nextCursor`가 있을 수 있다. 뺀 항목은 세션 ID만 경고 로그로 남긴다. 단건 조회는 그대로 503이다.
- 이유: V20 이전 불량 READY는 보존돼 있어, 목록에서도 503을 던지면 그런 행이 하나라도 있는 사용자는 학습 노트 목록을 영구히 열 수 없다.

## 2026-11-19 #289 학습 노트 목록의 커서·권한

- 결정: 커서는 마지막 항목의 `종료시각(epoch 마이크로초)_세션ID` 문자열로 하고 `(endedAt, id)` 키셋 페이지네이션을 쓴다. Extension은 단건 조회와 같이 403 `SESSION_QUERY_FORBIDDEN`이다. 목록 항목은 Notion 2.4의 필드만 담고 `nextStartPrompt`는 넣지 않는다.
- 이유: 정렬 기준이 `endedAt`이라 기존 `GET /sessions`의 ID 커서로는 같은 종료 시각·역순 ID에서 누락·중복이 생길 수 있다. 각 항목은 단건 조회와 같은 READY 검증을 거쳐 불량 저장값을 노출하지 않는다.

## 2026-11-21 #288 정리 worker 실행 스레드와 민감값 검사 범위

- 결정: `LearningSummaryWorker.run()`은 전용 단일 스레드(`SingleFlightRunner`)에 처리를 넘기고 바로 돌아온다. 앞선 실행이 남아 있으면 그 주기는 건너뛴다. 저장 직전 민감값 검사는 긴 영숫자를 "숫자와 문자가 섞인 32자 이상"으로, 키워드 검사를 "키워드 뒤에 값이 붙은 경우"로, 여섯 자리 숫자를 "OTP·인증번호 문맥"으로 좁혔다.
- 이유: `@Scheduled` 기본 스케줄러는 스레드 1개를 세션 heartbeat 정리·연결 코드 정리와 함께 쓴다. AI 호출(건당 최대 약 23초 × 20건)이 이 스레드를 붙잡으면 ABANDONED 정리가 수 분 늦어진다. TaskScheduler bean을 추가하면 Boot 기본 스케줄러가 빠져 다른 작업이 그 bean으로 몰리므로 bean으로 만들지 않았다. 민감값 패턴은 긴 Java 클래스 이름·"token: 설명"·"100000건" 같은 정상 학습 문장을 버려 재시도 3회 뒤 FAILED가 되는 오탐이 있었다.

## 2026-11-19 #288 학습 정리 생성 위치와 작업 방식

- 결정: 모델은 AI가 호출하고(AI #29 PLAN), 서버는 DB 기반 polling worker로 작업을 관리한다. 점유는 조건부 UPDATE + `attempt_count`를 fencing token으로 쓰고, lease는 60초다. AI 주소·키는 분석과 같은 `AI_ANALYSIS_URL`·`FOCUSON_AI_API_KEY`를 쓴다.
- 이유: 별도 큐 인프라 없이 PostgreSQL만으로 세션당 단일 작업·재시작 복구·늦은 결과 차단을 보장할 수 있다. 같은 AI 서비스이므로 새 환경 변수를 늘리지 않는다.
- 근거 부족 판단은 서로 다른 `dedupe_hash` 2개 미만이다. 출력 검사에서 민감값이 의심되면 결과 전체를 버리고 재시도한다(부분 마스킹 없음, Notion 5.5).
- AI가 근거를 공급하기 전까지 정리는 INSUFFICIENT_DATA로 끝난다. 404보다 정확한 상태를 주기 위해 근거 공급 합의를 기다리지 않고 파이프라인을 먼저 넣었다.

## 2026-11-18 #274 기기 해제의 대상·응답 기준

- 결정: 이미 `REVOKED`·`LOGGED_OUT`인 기기와 숫자가 아닌 ID는 404 `DEVICE_NOT_FOUND`로 응답한다. 호출한 Desktop 자기 자신도 해제할 수 있다. Extension 호출은 `GET /devices`와 같이 401 `AUTH_RELOGIN_REQUIRED`다.
- 이유: `GET /devices`가 ACTIVE만 보여 주므로 목록에 없는 기기는 없는 기기와 같게 취급하고, Notion 명세의 "최신 기기 목록을 다시 조회한다" 처리와 맞춘다. 자기 해제를 막을 근거가 명세에 없고 결과가 로그아웃과 같아 위험이 없다.
- 폐기는 로그아웃·연결 해제와 같은 사용자 → family 잠금 순서로 직렬화해 refresh·재로그인 경쟁에서 살아 있는 token이 남지 않게 한다.
- 해제된 Desktop의 진행 중 세션은 이 API에서 끝내지 않는다. 세션 종료 계약(버전·멱등 키)을 이 API에 섞지 않기 위해서이며, heartbeat 정리(180초)에 맡긴다.

## 2026-11-16 #265 목표 다듬기 AI 호출의 인증 키

- 결정: `GoalAiClient`는 분석 AI(`AnalysisAiClient`)와 같은 `FOCUSON_AI_API_KEY`를 재사용해 `Authorization: Bearer`로 보낸다. 별도 키를 새로 만들지 않았다.
- 이유: 목표 다듬기 AI도 같은 내부 서비스가 유료 모델을 쓰고, 분석 호출이 이미 이 키로 서버 전용 호출임을 검증하고 있어 키를 늘리지 않는 쪽을 택했다.
- 키가 비어 있으면 요청 전에 `UNAVAILABLE`(재시도 불가)로 실패시킨다. 빈 키로 `Authorization: Bearer `를 보내 AI 쪽 로그에 애매한 401을 남기지 않기 위해서다.

## 2026-11-13 #261 heartbeat 응답의 version 계산

- 결정: 응답 `version`은 응답 시점의 세션 명령 버전이다. 목표 도달 시 `recordHeartbeat`(네이티브 UPDATE)가 올린 값, 즉 조회한 엔티티 버전 + 1을 돌려준다.
- 이유: 네이티브 UPDATE는 영속성 컨텍스트의 엔티티를 갱신하지 않는다. 세션 행을 `PESSIMISTIC_WRITE`로 잠근 상태라 다른 요청이 끼어들 수 없어 계산값이 저장값과 같다.
- 일반 heartbeat·중복 재전송·PAUSED 계열 응답은 버전이 변하지 않으므로 현재 엔티티 버전을 그대로 쓴다.

## 2026-11-13 #250 활성 세션 조회의 서버 시각 기준

- `GET /sessions/active`에 `accumulatedAt`(누적 시간이 확정된 서버 시각)과 `serverNow`를 추가했다. Extension이 `accumulatedActiveMs + (serverNow - accumulatedAt)`부터 세어 heartbeat 주기(10초)만큼 뒤처지는 표시를 없앤다.
- 요청서는 `accumulatedAt`을 `last_heartbeat_observed_at`으로 정했지만 이 값은 Desktop이 보낸 `clientObservedAt`(기기 시계)이다. 서버 시계와 빼면 기기 시계 오차가 그대로 들어가므로 서버가 heartbeat를 받은 시각 `last_heartbeat_at`을 쓴다. 마지막 재개 시각(`last_resumed_at`)이 더 늦으면 그 값을 쓴다(재개 직후 누적 값은 재개 시점의 값이기 때문).
- RUNNING이 아닌 상태에서는 시간이 흐르지 않으므로 `accumulatedAt`을 `null`로 내린다. Notion 정본에 없는 결정이며 API 명세서 DB 갱신이 필요하다.

## 2026-11-10 PR #207 리뷰 보완 — 로컬 권한 이벤트·학습 정리 조회

- 이벤트 저장은 세션당 256건으로 제한한다. 한도 뒤에도 필수 정지는 같은 트랜잭션에서 반영하고, 새 이벤트만 `409 SESSION_LOCAL_EVENT_LIMIT_EXCEEDED`(재시도 불가)로 거절한다. 이미 저장된 이벤트의 재전송은 200을 유지한다. 새 오류 코드이므로 Notion 공통 Error Code 정책에 먼저 정의해야 한다(BE-002). 현재 Notion 복제본은 읽기만 했고 수정하지 않았다.
- 180초 생존 기준을 지난 RUNNING 세션에 이벤트가 오면 `AUTO_PAUSED`로 되돌릴 수 없는 정리 우회를 막기 위해 `ABANDONED`를 먼저 확정·커밋한 뒤 `409 SESSION_ABANDONED`를 반환한다. 기준 시각은 현재 `lastResumedAt`과 마지막 유효 heartbeat 중 최신값이다.
- 위 만료 선확정은 **새 이벤트에만** 적용한다. 이미 저장된 재전송은 만료 뒤에도 상태 변경 없이 200이다(PR 본문의 "이미 처리된 재전송은 200" 계약 유지, CodeRabbit 2차 리뷰 반영). 만료 세션의 최종 정리는 heartbeat cleanup이 맡는다.
- Extension 사이트 접근 권한 유실(`LOCAL_EXTENSION_HOST_PERMISSION_MISSING`)은 연결이 유지된 상태이므로 `pauseReason: REQUIRED_PERMISSION`이다. `EXTENSION_UNLINKED`는 실제 연결 해제에만 남긴다(Desktop 복구 안내가 다름). Codex 리뷰 P2 반영이다.
- V19 checksum을 바꾸지 않고 V20에서 READY 필수 문구의 공백뿐인 값을 새 쓰기에서 거절한다. 기존 행은 보존해야 하므로 CHECK는 `NOT VALID`이며, 조회 시 불량 READY는 `503 SERVICE_UNAVAILABLE`로 막고 저장 값은 바꾸지 않는다.

## PR205 리뷰 보완 — 기존 정책의 경계 보장 (2026-11-09)

공개 API/확정 사용자 동작은 유지한다. 정책 현재성은 명시적 context 안에서 선택하며, 일반 재분석은 후보를 보존하고 표시만 동결한다. NOT_SENT 후보가 TTL 안 남아 있으면 같은 후보만 재시도한다. 필수 동의 철회는 동의 저장 transaction의 사용자→세션 잠금 안에서 구간을 즉시 종료해 재동의가 중단을 숨기지 못하게 한다. 선택 CAMERA_ANALYSIS 철회는 화면 정책을 끊지 않는다. cooldown 중 표시를 차단하며 '새 관측'은 완료 시각이 아닌 실제 서버 receivedAt으로 검증한다. heartbeat 정책 평가는 원래 transaction의 connection cleanup 뒤에 시작해 작은 pool에서도 새 transaction이 연결을 얻을 수 있게 한다.


## 2026-11-09 #182 실제 알림 계약 승인

전경 context PUT/GET과 deliveries POST를 #182 범위 안에 추가하는 사용자 승인을 받았다. 전경 lease30초, 유효 RUNNING heartbeat만 연장·만료 복구는 새 번호, 최초 SENT receipt 서버 수신부터5분 cooldown, UNKNOWN/유실은 추가 생성 보류다. GET/ack를 전송으로 취급하지 않는다. Desktop 확인했어 UI5분은 유지한다. 표시 직전 context/보호 및 monotonic TTL 검증은 소비자 담당이다. Notion 계약을 구현 전에 기록한다. AI 실연결 QA는 사용자 지시로 보류하며 합성 검증과 실제 앱 알림을 구분한다.


## 2026-11-09 최종 변경 — AI 숫자 점수 기준 0.6

- 사용자의 최신 지시로 앞선 0.75 결정을 대체한다. 숫자 confidence는 0.6 미만이면 UNCERTAIN, 정확히 0.6 이상이면 기존 권한·출처·보호·시간 정책을 추가 검증한다.
- 숫자 점수를 반환하는 -uncalibrated 베타 응답도 0.6이다. 기존 승인된 -uncalibrated + confidence:null 예외는 변경하지 않는다. APP_META/TAB_META UNRELATED 비누적·실패 시 안전 보류도 유지한다.
- 서버 AnalysisAiClient와 경계/중간값 회귀를 0.6으로 변경했다. AI PR #190 head252b513은 아직 0.75이므로 AI 담당의 별도 수정이 필요하다. AI/shared-types/Frontend는 직접 수정하지 않았다.
- 사용자 추가 승인으로 Notion AI 분석 계약 4.4/7장의 confidence 기준과 베타 예외 내 수치 참조 총 5곳을 0.6으로 수정하고 재접속 후 저장을 확인했다. 공통 docs/API_CONTRACT.md와 Backend DEVELOPMENT_RULES의 현재 숫자 기준도 0.6으로 동기화했다. null 예외/이탈 시간/cooldown은 유지했다.
- 실제 AI/학교 Ollama/포키 전체 왕복·production adapter/receipt 연결 완료를 뜻하지 않는다.


## 2026-11-09 이전 결정 — AI 숫자 점수 기준 0.75 (이후 0.6으로 대체)

- 사용자 확정: 공통 문서 기준 0.75로 Backend·AI 연동을 진행한다. 0.6으로 낮추지 않는다.
- 숫자 confidence는 0.75 미만이면 UNCERTAIN, 정확히 0.75 이상이면 다른 권한·출처·보호·정책 게이트를 추가 검증한다. 점수만으로 개입을 생성하지 않는다.
- 숫자를 반환하는 베타 -uncalibrated 응답에도 같은 0.75를 적용한다. 기존 승인된 -uncalibrated + confidence:null 예외는 별도 계약이며 이번 승인으로 임의 제거/확장하지 않는다.
- 현재 AnalysisAiClient와 PR #190 실제 코드가 이미 0.75라 임계값 코드 변경은 필요 없다. 실제 AI/학교 Ollama/포키 왕복 QA는 여전히 별도다.


## 2026-11-09 #182 내부 구현과 통합 경계

- 상태: 사용자 승인된 내부 구현. 새 전경/receipt 공개 계약은 미확정, Notion 새 정책 동기화는 미완료.
- 분석 processing을 확정 UNCERTAIN과 분리한다. 같은 실행/context의 기존 episode·확정 누적을 유지하고 대기 중 시간/생성만 동결한다. 확정 실패/UNCERTAIN/보호/RELATED는 종료한다.
- 사용자 추가 승인: rolling 창 내부 clipping·열린 구간 1회 포함, 미전송 TTL 30초. 확인했어 이후 5분은 기존 확정 Desktop UI 상태다.
- 서버 내부 상태는 typed JSONB 시간 조각과 cause revision, 개입은 nullable pending slot/원인 UNIQUE 및 최초 action/actedAt으로 중복을 막는다.
- 유효 heartbeat commit 후 별도 transaction에서 fresh 세션을 평가한다. 평가 실패가 생존 commit을 취소하지 않는다. outbox는 구현하지 않았으며 다음 유효 관측/heartbeat 재평가를 사용한다.
- 기본 foreground adapter는 없음. 실제 전경 context/관측 소속·receipt 없이는 production 개입 생성을 보류한다. GET/사용자 ack를 전송으로 취급하지 않는다.
- #182 서버 합성 QA와 실제 AI→포키 QA를 분리한다. P1~P7 담당/선행은 PLAN 및 이슈 추적표를 따른다.


> Spring Boot 백엔드의 API·DB·인증 결정을 기록한다.
> 기존 결정을 지우지 않고 새로운 번호로 추가한다.

## 결정 033 - Heartbeat 시계 역행과 정리 작업 격리

- 2026-11-08 PR #178 리뷰: 결정 032의 과거 관측 일괄 무시를 보완한다. 시계 역행 후 누적 시간이 이전 값보다 증가하면 서버 경과 시간 검증을 통과한 신호만 처리한다. 동일 시각과 진행 없는 과거 신호는 재전송으로 무시한다.
- 잠긴 사용자 정리는 다음 주기로 넘기고 후보별 실패는 다른 후보와 격리한다. 순번이 없는 지연 신호와 시계 역행은 완전히 구분할 수 없다.

## 결정 032 - Heartbeat 재전송과 시간 검증 구현 기준

- 2026-11-07 Issue #167: 같은 관측 시각은 재전송으로 간주해 누적 시간과 생존 시각을 갱신하지 않는다. 과거 관측도 무시한다.
- 미래 관측과 활성 시간 증가는 기존 일시정지의 서버 경과 시간 + 30초 허용 기준을 재사용한다. 비정상 시간 부풀리기와 먼 미래 시각 저장을 방지한다.
- 이슈 댓글로 근거를 공유했다. Notion API 정본에 접근하지 못해 수치·동일 시각의 정본 일치 여부는 미확인이다.

## 결정 001 - 백엔드 프레임워크

- 결정일: 2026-09-03
- 담당 영역: Backend
- 상태: 확정

### 결정 내용

백엔드는 Spring Boot와 Java를 사용한다.

### 결정 이유

REST API 기반으로 Desktop·Extension·AI를 연결하고 팀의 백엔드 기술 방향을 맞추기 위해서다.

## 결정 002 - 계층 책임 분리

- 결정일: 2026-09-03
- 담당 영역: Backend
- 상태: 제안

### 결정 내용

Controller는 요청·응답 처리, Service는 비즈니스 로직, Repository는 데이터 접근을 담당한다.

### 후속 확인

- [ ] 패키지 구조 확정
- [ ] 공통 응답 형식 확정
- [ ] 예외 코드 목록 확정
- [ ] API 문서화 방법 확정

## 결정 003 - 공통 응답 형식 및 Authorization 헤더 (결정 010으로 변경)

- 결정일: 2026-09-12
- 담당 영역: Backend
- 상태: 변경됨
- 관련 Issue: #4

### 결정 내용

응답 형식은 루트 `docs/API_CONTRACT.md` 기준(`success`/`data`/`message`, 최상위 `code` 없음)을 그대로 따른다. 인증이 필요한 API는 `Authorization: Bearer {token}` 헤더를 사용한다. 상세는 `server/docs/DEVELOPMENT_RULES.md` BE-001, BE-004 참고.

### 결정 이유

당시 사용하던 Notion `FocusOn API 데이터베이스`의 일부 응답 예시에 최상위 `code` 필드가 섞여 있어 클라이언트마다 다르게 파싱할 위험이 있다고 판단했다.

### 고려한 대안

- Notion 예시대로 최상위 `code`를 표준으로 채택 — 루트 `docs/API_CONTRACT.md`를 다시 바꿔야 하고 이미 이 형식을 참고 중인 다른 영역과 재조율이 필요해 기각.

### 영향받는 API·Entity

- 모든 REST 응답 (공통 형식)

### 후속 확인

- [ ] Desktop·Extension·AI 담당자에게 공유하고 이견 확인
- [ ] Notion API 데이터베이스의 `code` 필드 예시 정리

최신 Notion 명세가 확정되면서 이 형식은 사용하지 않는다. 결정 010을 따른다.

## 결정 004 - 공통 ErrorCode 초안 (결정 010으로 변경)

- 결정일: 2026-09-12
- 담당 영역: Backend
- 상태: 변경됨
- 관련 Issue: #4

### 결정 내용

`INVALID_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INTERNAL_ERROR` 6개를 공통 ErrorCode 초안으로 둔다. 상세는 `server/docs/DEVELOPMENT_RULES.md` BE-002 참고.

### 결정 이유

Notion `ErrorCode` 페이지가 비어 있어 모든 API 명세가 실체 없는 "공통 ErrorCode 처리"만 참조하고 있었다.

### 후속 확인

- [ ] Notion `ErrorCode` 페이지에 동일 내용 반영
- [ ] 기능별 추가 코드 발생 시 이 결정에 이어서 기록

Notion `공통 Error Code`가 확정되었으므로 이 초안은 사용하지 않는다.

## 결정 005 - AUTH_001(구글 로그인) 응답 스펙

- 결정일: 2026-09-12
- 담당 영역: Backend
- 상태: 폐기 (Notion API 계약으로 대체)
- 관련 Issue: #4

### 결정 내용

이 기록의 미정 초안은 더 이상 사용하지 않는다. Google 로그인 교환의 요청·응답은 Notion `FocusOn API 명세서`의 `POST /api/v1/auth/google/exchange` 계약을 기준으로 한다. 로컬 엔드포인트 요약은 `docs/API_CONTRACT.md`를 함께 갱신한다.

## 결정 006 - notifications.triggerSource

- 결정일: 2026-09-12
- 담당 영역: Backend
- 상태: 폐기
- 관련 Issue: #4

### 결정 내용

미정. API 응답의 `triggerSource` 필드가 ERD `notifications` 테이블 컬럼에 없다. 컬럼을 추가할지, 다른 필드 조합으로 응답 시점에 계산할지 확인이 필요하다.

최신 MVP API 명세에 이 요구가 없으므로 현재 구현 범위에서 제외한다.

### 후속 확인

- [ ] ERD `notifications` 테이블 컬럼 추가 여부 결정

## 결정 007 - REPORT_001 필드

- 결정일: 2026-09-12
- 담당 영역: Backend
- 상태: 해결됨
- 관련 Issue: #4

### 결정 내용

미정. 두 필드가 ERD `session_reports` 테이블 컬럼에 없다. 저장값인지, 조회 시점에 다른 데이터로 집계하는 값인지 확정이 필요하다.

리포트 필드는 최신 Notion의 일간·세션 요약·학습 정리 행을 그대로 따른다.

### 후속 확인

- [ ] 저장 vs 집계 여부 결정 후 ERD·API 문서 갱신

## 결정 008 - 목표 수정 응답

- 결정일: 2026-09-12
- 담당 영역: Backend
- 상태: 해결됨
- 관련 Issue: #4

### 결정 내용

미정. `GOAL_004`(목표 수정) 응답 필드가 `GOAL_002`/`GOAL_003`과 다르다. 수정된 필드만 부분 응답할지, 전체 목표 객체를 반환할지 확정이 필요하다.

최신 계약은 `PATCH /api/v1/goals/{goalId}` Notion 행을 따른다.

### 후속 확인

- [ ] 부분/전체 응답 여부 결정

## 결정 009 - 수정 API의 HTTP 메서드

- 결정일: 2026-09-12
- 담당 영역: Backend
- 상태: 해결됨
- 관련 Issue: #4

### 결정 내용

미정. `USER_004`는 PUT, `GOAL_004`는 PATCH를 사용 중이다. 전체 필드 교체는 PUT, 부분 수정은 PATCH로 통일할지 기준 확정이 필요하다.

사용자 설정·프로필은 PUT, 목표 일부 수정은 PATCH로 최신 Notion 행에 확정되었다.

### 후속 확인

- [ ] 수정 API 전체에 적용할 HTTP 메서드 기준 확정 후 `docs/API_CONTRACT.md` 반영

## 결정 010 - API 계약 원본과 공통 응답

- 결정일: 2026-09-21
- 상태: 확정

### 결정 내용

Notion `FocusOn API 명세서`를 엔드포인트 계약의 원본으로 사용한다. 성공은 `{ "data": ... }`, 오류는 `code`, `message`, `retryable`, `retryAfterSeconds`, `requestId`, `details`를 최상위에 둔다. 폐기된 예전 `API 명세`는 사용하지 않는다.

## 결정 011 - 세션 명령과 Heartbeat

- 결정일: 2026-09-21
- 상태: 확정

### 결정 내용

세션 생성·일시정지·재개·연장·종료는 `Idempotency-Key`를 사용하고 기존 세션 상태 명령은 `If-Match-Version`도 사용한다. Heartbeat에는 두 헤더를 사용하지 않으며 10초 주기로 보낸다. 무신호 60초는 `ABANDONED` 후보 기준이다. 현재 RUNNING 구간의 첫 유효 heartbeat 전에는 `lastResumedAt`(최초 시작은 `startedAt`)을 기준으로 삼고, 마지막 유효 신호 뒤 총 3분(180초)까지 복구되지 않으면 마지막 서버 확정 누적 시간과 `HEARTBEAT_TIMEOUT` 사유로 `ABANDONED` 자동 종료한다. 그 전에 신호가 복구되면 후보를 해제한다.

## 결정 012 - MVP와 P1

- 결정일: 2026-09-21
- 상태: 확정

### 결정 내용

`GET /api/v1/sessions`와 `GET /api/v1/reports/weekly`는 P1으로 유지하고 나머지 확정 API를 MVP로 구현한다.

## 결정 013 - PostgreSQL과 migration

- 결정일: 2026-09-21
- 상태: 확정

### 결정 내용

PostgreSQL 17을 Docker Compose로 실행하고 Flyway로 스키마를 관리한다. 애플리케이션과 DB 시간대는 UTC를 사용한다.

## 결정 014 - 제외 도메인·개입 정책·학습 정리

- 결정일: 2026-10-12
- 상태: 확정

개입 임계값·UNCERTAIN 처리의 최신 기준은 결정 018로 변경됐다. 아래 내용은 2026-10-12 당시 결정 이력이다.

### 결정 내용

- 분석 제외 목록은 사용자별 별도 저장 모델로 관리하고 정규화한 `host`만 저장한다. 온보딩에서 빈 목록을 허용하며 설정 API의 `PUT`은 전체 교체 방식으로 동작한다.
- 개입 정책 버전은 세션 시작 시 고정하고 분석 기록과 개입 이벤트에 함께 저장한다. `UNCERTAIN`은 30초까지 기존 이탈 구간을 보류하고 초과 시 종료하며, `RELATED`가 확인되면 기존 이탈 구간과 카메라 알림 후보를 즉시 초기화한다. 15초 미만의 짧은 화면 전환은 이탈 구간으로 집계하지 않는다.
- 학습 정리는 `overview`, `keyConcepts`, `nextStartPrompt`만 제공한다. 자동 복습 질문과 퀴즈는 MVP에서 제외한다.
- 집중 달력은 `studyDate`와 종료 확정 세션의 검증된 누적 시간을 사용하고, 하루 `60,000ms` 이상이면 활동일로 표시한다.

### 영향받는 API·Entity

- `GET`, `PUT /api/v1/users/me/analysis-excluded-domains`
- `GET /api/v1/reports/calendar?month=YYYY-MM`
- `user_analysis_excluded_domains`, `learning_sessions`, `analysis_runs`, `intervention_events`, `learning_review_evidences`, `learning_summaries`

## 결정 015 - 첫 migration의 인증 범위

- 결정일: 2026-10-19
- 주제: 로그인용 PostgreSQL 저장 모델
- 상태: 확정
- 결정 내용: Flyway V1은 인증에 필요한 `users`, `oauth_identities`, `user_devices`, `token_families`, `refresh_token_records`로 범위를 한정한다. 기기당 활성 token family 최대 1개와 family당 활성 Refresh Token record 최대 1개는 PostgreSQL 부분 유니크 인덱스로 보장한다. 목표·세션 등 다른 도메인은 후속 migration에서 추가한다.
- 결정 이유: 첫 로그인 작업에 필요한 저장 모델을 하나의 Issue에서 ERD와 대조하고, 동시 로그인·토큰 회전의 중복 활성화를 DB에서 막기 위해서다.
- 영향받는 API·Entity: 인증 저장 모델; 공개 API 계약 변경 없음.
- 관련 Issue·PR: [#32](https://github.com/What-a-move/FocusOn/issues/32), [PR #35](https://github.com/What-a-move/FocusOn/pull/35).

## 결정 016 - 인증 저장 모델 리뷰 반영

- 결정일: 2026-10-19
- 주제: Token Family 소유 관계와 Google 계정 조회
- 상태: 확정
- 결정 내용: 로컬 DB에 적용된 V1은 그대로 두고 V2에서 `token_families(device_id, user_id)`가 같은 사용자 소유의 `user_devices(id, user_id)`를 참조하도록 복합 FK를 추가한다. Google 계정의 `(provider, provider_subject)` 전체 유일성은 Notion ERD대로 유지한다. 로그인 조회 Repository는 `unlinked_at IS NULL` 행만 반환한다.
- 결정 이유: 서로 다른 사용자와 기기를 묶은 Token Family를 DB에서 막고, 연결 해제 이력이 로그인 대상으로 조회되지 않게 한다. Google 계정 해제·재연결 API는 MVP의 현재 범위에 없으므로 이 Issue에서 활성 행만 유일하게 만드는 정책 변경은 하지 않는다.
- 후속 확인: Google 계정 해제·재연결 API를 도입할 때 기존 identity 재활성화·계정 이전·이력 보존 정책을 별도 Issue에서 확정한다.
- 관련 Issue: [#32](https://github.com/What-a-move/FocusOn/issues/32).

## 결정 017 - Frontend 온보딩·Extension 연결 계약 수용

- 결정일: 2026-10-24
- 상태: 확정 (사용자 공유·최종 정정, 관련 Notion·Frontend 코드 대조)
- 결정 내용: 동의 응답은 `currentVersion`과 `consents[{consentType,isGranted,consentVersion,grantedAt,withdrawnAt}]`를 사용하고 현재 문서 버전을 그대로 저장 요청에 보낸다. 닉네임은 저장 시 409로 중복을 판단한다. Extension 연결은 토큰 3개 필드와 `deviceId`, 공개 `deviceType: EXTENSION`을 반환하며 내부 `CHROME_EXTENSION`은 유지한다. 코드 오입력 1~2회는 400 `LINK_006_CODE_MISMATCH`와 숫자 `remainingAttempts`, 3번째는 410이다. 400 입력 오류의 자동 재전송은 금지하고 `retryable: false`로 정리한다.
- 권한·범위: 알림은 Desktop 필수 확인이지만 readiness API·DB에 새 알림 필드를 추가하지 않는다. MVP는 제외 도메인만 저장한다. 3초 polling은 기본 20회/분이며 다른 인증 요청·재시도와 60회/분을 공유한다.
- 적용 범위: 계약과 구현 계획에 반영한다. 실제 pairing·동의 HTTP API는 아직 구현 전이며, 로그인 Issue와 팀원 Issue #38의 담당 범위를 혼합하지 않는다.
- 남은 계약 경계: 틀린 코드의 대상 record를 식별할 시도 문맥과 세션 시작에서의 알림 준비 신호는 구현 전 명확히 한다. 상세는 `docs/NOTION_SYNC_AUDIT.md`.

## 결정 018 - 개입 v1·시간대·리포트 형식

- 결정일: 2026-10-24
- 상태: 확정 (사용자 공유·최종 정정, 최신 화면 분석 5.2·5.3 및 리포트 3.3·5.3 대조)
- 개입: `docs/API_CONTRACT.md`의 `v1` 연속/반복 OR 표를 따른다. 이전 120초 기준과 UNCERTAIN 30초 보류 규칙은 새 정책에서 사용하지 않는다. `초과`는 엄격한 `>`이며 UNCERTAIN은 연속 구간을 끊는다. 숫자는 서버가 관리하고 `interventionPolicyVersion`은 세션 생성 때 `v1`로 고정한다.
- 알림: 실제 전송부터 세션·유형별 5분 cooldown을 적용한다. `확인했어` 뒤 5분은 Client UI의 재집중 상태이며 서버 상태나 AI 판정을 바꾸지 않는다.
- 시간: 서버 UTC 시각과 Desktop monotonic 누적값의 서버 검증을 함께 사용한다. 세션 시작의 기기 IANA `timeZone`을 snapshot으로 고정하고 잘못된 값·누락은 `Asia/Seoul`로 처리한다. IP로 추정하지 않는다. `study_date`는 최초부터 NOT NULL이며 시작일 귀속을 바꾸지 않는다. 출시 전 세션 모델의 백필은 하지 않는다.
- 리포트: 학습 정리 `keyConcepts`는 `name`, `briefExplanation`, `sessionEvidence` 객체 최대 5개이고 서로 다른 근거 2개 미만이면 `INSUFFICIENT_DATA`다. 일간 `sessions[]`는 `sessionId`, `goalTextSnapshot`, `startedAt`, `endedAt`, `accumulatedActiveMs`를 사용한다.
- 근거와 제한: Notion AI 분석 계약 7장에는 이전 규칙이 남아 있고 일간 API에는 배열 내부 필드가 생략돼 있다. 이번 사용자 확정 기준을 로컬에 반영하되 Notion이나 미구현 정책을 구현 완료로 표시하지 않는다. 순환 window의 구간 포함 시각 기준도 구현 전 확정한다.

## 결정 019 - 목표 확인·MVP 세션 생성 최신 계약

- 결정일: 2026-10-25
- 상태: 확정 계약 반영 (사용자 공유 및 현재 Notion API 대조)
- 목표 확인: 첫 요청은 previousAnswers 빈 배열·대화 ID 생략, 응답은 서버 대화 ID 필수. 이후 같은 ID·질문 답을 보내며 서버는 소유권·유효성을 확인한다. AI 일시 실패 재시도는 Backend가 1초 → 3초 최대 2회 처리하고 질문 수·턴을 중복 확정하지 않는다.
- 세션 생성: 5~300분의 1분 단위 targetDurationMs를 필수로 받고 null을 거절한다. 이전 무기한 세션 유지 결정을 현재 MVP에 적용하지 않는다. sessionOptions는 개입 강도·중복 없는 알림 채널·카메라 사용값이고 breakSuggestionEnabled는 제외한다.
- 권한: startReadiness에는 screenAnalysisReady만 받는다. 알림은 Desktop의 요청 전 확인 책임이며 서버는 NOTIFICATION_PERMISSION을 반환하지 않는다. 결정 017의 알림 신호 미정 부분은 이 결정으로 대체한다.
- 이전 기록 정정: 결정 018의 일간 배열 항목 누락은 현재 Notion에서 해결됐다. 목표 시간 null 허용이 남은 ERD·세션 정책은 문서 동기화 대상이다.
- 로그인 연동: 만료 JWT와 위조 JWT의 구분은 구현 예정 인증 필터의 필수 조건이다. Access JWT 내부 서비스·인증 저장 모델은 HTTP 로그인 완료를 뜻하지 않는다. family 만료 연장 방식은 후속 refresh 구현 전 검토 항목이며 무기한 유지로 확정하지 않는다.
- 영향: `docs/API_CONTRACT.md`, `PROJECT_CONTEXT.md`, `NOTION_SYNC_AUDIT.md`, Backend 개발 규칙·로그인 PLAN. 코드·SQL·Notion 변경 없음.

## 결정 020 - 로그인 요청 인증 구현 경계

- 결정일: 2026-10-25
- 상태: 구현 반영 (Issue #49, dev 병합 전)
- 내용: Google 외부 통신은 DB 잠금 밖에서 수행한다. 계정 최초 생성 경쟁은 DB unique와 별도 transaction 재시도로 처리하고 기기 한도·family 교체는 사용자 잠금 안에서 처리한다.
- 요청 인증은 JWT와 DB 사용자·기기·family 소유·활성·만료를 함께 검사한다. 만료 예외는 서명·필수 클레임을 통과한 경우에만 분리한다.
- 한도: 단일 서버의 유한 메모리 fixed window를 사용하고 익명·인증 공간을 분리한다. PR #51 리뷰 보강으로 IP별 300회/10분 보호 상한을 먼저 검사한 뒤 기존 IP+installationId별 5회/10분을 검사한다. 공유 NAT를 고려한 내부 남용 방어이며 다중 IP 공격 전체를 차단하는 장치는 아니다. 포화는 429로 거절한다. 배포 proxy를 구성하기 전에는 forwarded header를 신뢰하지 않는다.
- 개인정보: Google Desktop secret은 서버 로컬 환경에만 설정한다. DTO 문자열과 로그·오류에 인증 원문을 노출하지 않는다.
- 저장 모델: V1·V2는 수정하지 않고 기존 provider+subject UNIQUE를 JPA metadata에도 명시한다.
- 후속: refresh·logout·family 만료 연장·기기 관리·pairing과 실제 Google 계정 왕복은 이번 구현 결과와 구분한다.

## 결정 021 - FocusOn 로그인 수명주기 완성

- 결정일: 2026-10-26 / Issue #59, 사용자 PLAN 승인.
- refresh 성공 시 token·family의 expiresAt을 현재부터 30일로 같이 연장한다. 최초 로그인 기준 고정 30일이 아니며, 30일 동안 유효 갱신이 없으면 재로그인한다.
- ROTATED·REVOKED token 재사용 시 해당 family만 폐기한다. transaction에서 폐기를 commit한 뒤 오류 응답을 반환해 rollback으로 무효화되지 않게 한다.
- 잠금은 사용자→family 순서이며 같은 token 동시 갱신은 1회 성공 뒤 reuse 폐기로 처리한다. Client single-flight 유지, 재전송 grace는 도입하지 않는다.
- 현재 Desktop logout은 연결 Extension까지 폐기하지만 다른 Desktop은 유지한다. 기기 상태를 LOGGED_OUT/REVOKED로 바꿔 재인증·기기 슬롯에 반영한다.
- refresh 공개 IP 보호 300회/10분은 별도 유한 공간, 확인된 token 소유 user/device는 일반 60회/분 한도를 공유한다. proxy 신뢰 경계·단일 서버 메모리 한계는 기존 환경 문서를 따른다.
- TokenFamilyGuard로 요청 인증과 refresh의 부모 Desktop 활성 family·수명·소유 검사를 통일한다.
- Notion 원문은 이번 작업에서 수정하지 않았으며, 새 30일 연장·한도 세부값은 최신 사용자 승인 결정이다. 정본 문서 동기화 시 이 결정과 일치시킨다.
- #58 pairing·기기 관리·unlink 및 실제 Google 실계정 성공 QA는 별도로 추적한다.


## 결정 027 - 개발용 Swagger 접근과 PKCE 테스트 도구

별도 swagger 프로필 활성화 방식은 결정029로 변경됐다. 아래는 최초 결정 이력이다.

- 결정일: 2026-10-27 / Issue #79 범위·구현 사용자 승인.
- 기본 local·docker는 OpenAPI·Swagger UI를 끈다. 개발자가 `local,swagger` 프로필로 명시적으로 켜면 서버를 IPv4 loopback에 바인딩하고 문서 GET 경로만 별도 체인에서 허용한다. 제품 API의 Bearer·DB 인증은 기존 체인을 유지한다.
- OpenAPI 전역 HTTP Bearer는 FocusOn Access JWT를 받는다. exchange·refresh는 명시적 빈 security 목록으로 표시하며 Google OAuth 원클릭 기능으로 오인하지 않게 한다. 인증 영구 저장·외부 validator·기본 Petstore 문서는 사용하지 않는다.
- Python 표준 라이브러리 로컬 도구로 Desktop Client ID·PKCE S256·state·임시 loopback을 사용한다. callback을 검증한 뒤 미사용 code를 담은 0600 JSON 파일만 만든다. Google token endpoint 호출·Client Secret 출력·임의 FocusOn 토큰 발급을 하지 않는다.
- `common/openapi` 패키지는 인증 비즈니스 로직과 문서 전용 보안·OpenAPI 모델의 책임을 분리하기 위해 추가한다. 공개 API·DB·토큰 수명·Frontend 변경은 없다.
- 실계정 Google 성공·Desktop UI 검증은 오프라인/합성 QA와 구분한다. PR 생성·merge·Issue 종료는 별도 승인한다.
- 사용법: `SWAGGER_TESTING.md`; 계획·리뷰·QA는 `features/swagger-testing-*`를 따른다.


## 결정 028 - 개발용 .env 자동 로딩

- 결정일: 2026-10-27 / 사용자 명시 요청, Issue #79 추가 범위.
- local 프로필의 `spring.config.import`로 `.env`를 Properties 형식으로 읽는다. `server/`에서 실행하면 `./.env`, 저장소 루트면 `./server/.env`를 사용하며 두 파일이 있으면 후자가 우선한다. OS 환경변수·JVM 옵션·실행 인자는 파일보다 우선한다.
- `optional:`은 파일이 없어도 IDE/OS 환경변수로 실행할 수 있게 하기 위한 것이다. DB password·JWT 등 기존 필수 설정 검증을 없애지 않는다. `.env`는 Git 및 jar에 포함하지 않는다.
- `.env.example`의 단순 KEY=VALUE 형식을 공유한다. 값 바깥 따옴표·export·shell 구문을 지원한다고 표현하지 않는다. Spring 내부 설정 소스로 읽으므로 별도 Python 프로세스의 shell 환경으로 export되지 않는다.
- local DB 포트는 `POSTGRES_PORT` → `POSTGRES_HOST_PORT` → 5432 순서로 선택한다. docker 프로필은 기존 Compose 환경변수 전달 방식을 유지한다.
- 이 결정 당시 Swagger 활성화 방식은 결정027을 유지했다. 이후 사용자가 local 통합을 승인해 현재는 결정029를 따른다.


## 결정 029 - local에서 Swagger 자동 활성화

- 결정일: 2026-10-27 / 사용자 명시 승인, Issue #79 보완.
- Swagger 속성을 application-local.properties에 통합하고 application-swagger.properties를 삭제한다. Java 문서 설정의 Profile도 local로 변경한다. 기본 local은 `.env`를 읽고 loopback에 바인딩하며 UI·OpenAPI를 자동으로 연다. DB가 켜져 있으면 bootRun만으로 개발한다.
- 공통 설정의 springdoc false를 유지해 docker/test 실행에서는 Swagger를 열지 않는다. Docker 자체가 운영 전용이라는 의미가 아니라 현재 팀이 정한 실행 구성이다.
- GET 문서 전용 체인·제품 API 인증·공개 exchange/refresh 예외·Bearer UI·PKCE 도구·환경변수 우선순위는 유지한다.
- 검증: local 문서+인증 통합, docker 비공개, 명시적 disable, 실제 추가 인자·source 없는 bootRun. PR·merge·Issue 종료는 별도 승인한다.


## 결정 030 - Extension 연결·입력 잠금·취소·재연결

- 결정일: 2026-10-28 / Issue #58. 사용자 세 정책 답변 및 Notion 정본 반영 승인.
- 오입력은 installationId 해시로 귀속한다. 형식 정상·존재하지 않는 코드1~2회는400 LINK006와 remainingAttempts2/1, 3회는410 LINK004와180초 입력 잠금이다. 잠금 중 올바른 코드도 거절하며 다른 Desktop 코드는 폐기하지 않는다. 성공/잠금 만료 시 reset한다. 2026-10-28 사용자 추가 결정으로 미완료1~2회는 마지막 실패 후24시간이 지나면 초기화·정리한다. 새 실패 시 기준을 갱신한다.
- 정상 화면 닫기·종료는 DELETE /api/v1/pairing-codes/{pairingCodeId}로 즉시 취소한다. 없는 ID·타 Desktop 소유·terminal은204 no-op, 기소비 코드 취소는 token에 영향이 없다. 통지 불가는 발급 후300초 만료다.
- 같은 계정 재연결은 기존 Extension deviceId 재사용·이전 family/refresh 폐기 후 새 Desktop·독립 family 발급. 다른 계정 활성 설치는409 LINK007·코드 미소비로 처리한다.
- V5 신규 코드/설치 실패 테이블 및 소유권 FK·활성 설치 partial UNIQUE. 코드 원문은 별도 고정 HMAC 키로만 해시 저장한다. terminal 코드30일 보관, EXPIRED의 terminal_at은 expires_at이다.
- 설치 잠금→사용자 잠금으로 claim 직렬화. 기존 auth는 사용자→family를 유지하며 설치 행을 역으로 잠그지 않는다. cleanup은 코드/설치별 transaction을 분리한다.
- API3개와 Notion API/정책/오류/ERD 반영·독립 리뷰·QA를 완료했다. PR·병합·이슈 종료는 별도 승인 대상이다.
- #38 온보딩·닉네임 unique와 Frontend는 담당자 범위로 유지한다. 루트 docs/API_CONTRACT.md의 과거 코드별 폐기 설명은 이 승인 결정과 최신 Notion 정본으로 대체한다.

## 결정 031 - 연결 요청 제한 저장 공간 격리

- 2026-10-28, PR #92 리뷰 반영: 인증 API·익명 IP와 설치 한도 저장 공간을 분리하고 설치 기록을 IP별로 최대 32개씩 둔다. 형식 오류도 기존 IP+installationId 10회/10분에 포함한다. IP 유효 설치 기록이 가득 차면 새 설치에 429와 가장 이른 만료까지의 Retry-After를 반환한다.
- 트레이드오프: 공유 NAT에서 33번째 서로 다른 설치가 정상 사용자여도 대기할 수 있다. 설치 IP 그룹 10,000개, 그룹당 32개로 유한하며 다수의 서로 다른 IP로 전체 IP 공간을 채우는 공격까지 완전히 막지는 못한다. 단일 서버 메모리이므로 다중 인스턴스 일관성은 보장하지 않는다. 운영 전 공유 저장소·게이트웨이·실제 트래픽에 따른 한도 검토가 필요하다.

## 2026-11-10 #163 종료 API를 최신 dev에 통합

- heartbeat(#178)가 RUNNING 저장 누적값을 갱신하므로 본문 없는 종료도 기술적으로 가능해졌다. 그래도 마지막 heartbeat(최대 10초 전) 이후 구간을 잃지 않도록 2026-11-05 사용자 승인대로 최종 누적값 본문 필수를 유지한다. 본문 계약 완화는 사용자 결정 사항이라 임의로 바꾸지 않는다. 단, Desktop 반영 전까지 종료는 400이다.
- 서버가 이미 끝낸 `ABANDONED` 세션에 종료가 오면 `409 SESSION_ABANDONED`(details currentStatus·endReason)로 응답한다. 기존 `SESSION_STATE_INVALID`와 달리 Desktop이 서버 자동 종료로 인식해 최신 세션을 조회할 수 있다(heartbeat·local-events와 일관). Notion Error Code 정책 8장의 SESSION_ABANDONED 규칙을 종료 명령까지 적용한 것이며 정본에는 아직 명령별 적용 범위가 적혀 있지 않다. pause·resume·extend는 기존 `SESSION_STATE_INVALID`를 유지한다(범위 밖).
- 정상 종료는 `learning_summaries` 행을 만들지 않는다. 학습 정리 생성은 #29 범위다.

## 결정: 종료 시 최종 누적값 검증 (2026-11-05, #163 P1 수정)

- 사용자 승인으로 POST sessions/{id}/end는 필수 accumulatedActiveMs 정수 본문을 받는다. 본문 없음 계약은 폐기한다.
- RUNNING은 현재 실행 구간 시작 기준값·서버 경과시간·기존30초 허용오차와 저장 누적값을 검증한다. pause와 같은 함수를 사용한다. 멈춘 상태는 저장 누적값과 일치해야 한다.
- 최종 시간·ENDED·endedAt·USER_ACTION·24시간 멱등 응답을 한 트랜잭션에 저장한다. 재시도는 같은 본문·키·버전을 유지한다.
- 요청 누락이나 검증 실패는400이며 terminal 전이하지 않는다. 기존 Desktop 코드 변경은 담당자에게 전달한다.

## 결정: 확장 접근·동시 연결 정책 (#151, 2026-11-08)

- 사용자 제공 확정 정책과 개발 승인으로 CORS 허용 origin을 환경변수로 관리한다. local 고정 개발 ID 외에는 기본 전체 불허이며 API 인증은 유지한다.
- 같은 계정의 다른 설치 연결은 이전 ACTIVE 확장 device/family/refresh를 폐기하고 family 사유를 REPLACED로 남긴다. DB partial unique로1개를 보장하고 같은 설치 deviceId 재사용은 유지한다.
- V11의 기존 여러 연결은 실제 인증 가능 여부를 먼저 판정한 뒤 같은 그룹에서 ACTIVE family 생성시각(없으면 device 생성시각), id 순으로1개를 유지한다. 삭제 없이 상태를 변경하되 기존 로그인이 끊기는 영향이 있다. QA 검증만 수행했고 개발 DB에는 적용하지 않았다.

## 결정: 화면 분석 요청·결과 저장 (#171, 2026-11-08)

- 사용자 담당6번의 POST analysis-runs 한 개로 범위를 제한한다. Frontend·AI·session 명령 코드를 수정하지 않는다.
- 공개 입력은 기존 UUID v4/clientRunId·contentSource·observedAt·sequence·guardStatus·metadata·일회성 text다. 서버 목표 snapshot/정책/기기 소유권/동의를 별도 검증한다.
- ERD 기본 컬럼에 관측 기기 device_id, 결과 analysis_status/reason_code/prompt_version을 내부 저장 컬럼으로 추가해 보호 상태와 버전·출처를 보존한다. 원문/제목/URL/AI 전문/traceId는 DB에 저장하지 않는다. 새로운 analysis_runs만 V14으로 만들고 기존 테이블/migration은 바꾸지 않는다.
- 사용자 잠금을 잡는 예약/완료 transaction을 AI 호출과 분리한다. source 무관 관측 순서(observedAt,id)로 최신을 조회하고 각 AI 결과는 자기 이력만 변경한다. 완료 시 실행 구간은 lastResumedAt으로 확인한다. heartbeat로 version만 증가한 것을 실행 중단으로 오인하지 않는다.
- 중복 clientRunId는 기존409 IDEMPOTENCY_CONFLICT다. 한도는 소유 세션+기기8회/분이고 중복도 포함한다. 기기 일반60회/분 한도와 함께 적용한다. 단일 서버 메모리 한도의 한계는 기존과 같다.
- AI URL/서비스 키 미설정, timeout, schema 불일치, 수신확인만 반환 모두200 UNCERTAIN/ANALYSIS_UNAVAILABLE다. 2026-11-03 Notion 베타 예외는 promptVersion의 -uncalibrated+confidence null에만 적용한다.
- 내부 goalVersion=1은 불변인 세션 목표 snapshot의 revision이다. navigationId=analysis-{serverRunId}는 서버 관측 correlation이며 실제 브라우저 navigation을 검증했다는 뜻이 아니다. stateVersion=세션version+1, extractorVersion=public-text-v1은 서버 adapter의 계약 revision이다. 공개 요청에 없는 OCR 품질·앱/브라우저 원시 상태를 만들어내지 않는다.
- AI 본문 stall 재현으로 HTTP request timeout만으로 부족함을 확인했다. 전체 response future5초 + 미완료 요청 cancel + 응답8KB 제한을 사용한다. 상세는 analysis-runs-ERROR.md다.

## 보완: 분석의 시각 기준과 웹 콘텐츠 host (#171/PR172)

- guard 없는 TAB_META와 CHROME_DOM 본문은 host 확인 전 AI로 보내지 않는다. 기존 공개 필드는 유지한다.
- observedAt은 기기 원본, receivedAt은 서버 수신 시각이다. 기기 observedAt을 서버 세션 시작/재개/현재 시각과 직접 비교하지 않는다. 관측 순서는 같은 기기의 observedAt끼리 비교하고 세션 수명·학습 시간은 서버 시각을 사용한다.
- AI 호출 중 실행 구간이 바뀌었는지는 서버 lastResumedAt snapshot과 현재 서버 lastResumedAt을 비교한다. 기기/서버 시계 차이를 임의의30초/몇 분 허용 오차로 감추지 않는다. API에 구간 식별자나 시계 동기화 정보를 새로 만들지 않았다. 한계는 PLAN의 시각 기준을 따른다.

## 확정: 기기 전체 관측 번호·구형 안전 전환 (#171/PR172)

- 2026-11-08 사용자: 문서에 근거해 판단·반영하도록 위임. source별 sequence만으로 clock 보정을 해결할 수 없으므로 선택 observationSequence를 추가한다. 같은 session+device의 source 전체에서 관측 생성 때 원자적 증가·영속화, 최대JS 안전 정수다.
- 번호 우선·번호 중복409·작은 번호 이력·번호 없는 downgrade 제외를 강제한다. 구형의 명백한 source 과거 sequence는 현재 후보에서 제외하고, 시계 역행/지연으로 순서 불명일 때는 AI 보류·기존 보호 상태 유지다. 번호 모드 또는 새 세션으로 복구한다.
- 기존 observedAt은 원본으로 보존하고 새 번호를 clock으로 추정하지 않는다. 순서 불명 fallback의 접수 ID는 실제 관측 순서를 복원한 값이 아니라 안전 상태를 유지하기 위한 내부 순서다.
- V15 컬럼 observation_sequence/current_eligible/ordering_untrusted와 번호 unique·CHECK·index를 추가한다. 기존 V14 history는 바꾸지 않는다. 현재 조회는 findCurrent를 사용하며 원본 observedAt 정렬만으로 현재를 판단하지 않는다.
- AI 내부 schema·공개 응답·정책v1 임계값은 유지한다. 실제 클라이언트 counter는 Frontend 인계 대상이며 코드 수정은 하지 않는다. API Request·AI2.2·ERD·카탈로그에 정본을 먼저 반영했다.

## 분석 재리뷰의 방어 기준 (2026-11-09)

- 입력 observedAt을 서버 시각과 비교하는 정책은 되살리지 않는다. DB 저장 범위 밖 값만400으로 거절한다.
- DOM에서 본문이 없어도 제목은 개인정보일 수 있으므로 metadata가 있으면 host/제외 검사를 필수로 한다.
- 기본OSIV=false는 유지하고 분석 준비/완료의 독립 transaction 및 캐시 초기화로 설정 변경에도 완료 검증을 보장한다.
- 구형 counter 유실을 이유로 낮은 번호를 최신으로 승격하지 않는다. 기존 Frontend 지속 counter·전역 번호 복구/새 세션 계약을 유지한다. 새로운 복구 API/추정 규칙은 이번 리뷰 수정으로 만들지 않는다.

### 0.6 변경 검증·정본 동기화 결과

- 전체 build/Checkstyle 성공: 234개, 실패0·오류0·생략10. numeric 일반/베타 양쪽의 0.599 보류, 0.6·0.6001·0.65·0.749 통과 및 null 예외를 검증했다.
- 별도 컨텍스트 리뷰: 추가 actionable finding 없음. 이번 변경은 숫자 정규화만이며 SQL 변경이 없어 PostgreSQL QA는 재실행하지 않았다(기존 #182 PG87개 결과와 구분).
- Notion AI 분석 계약 4.4/7 numeric 기준 및 null 예외의 기준 참조를 동기화했다. API POST 페이지에는 별도 0.75 기준 문구가 없어 수정하지 않았다. Notion의 관측 순서·rolling/30초 만료 등 다른 미동기화 항목은 이번 작업으로 해결됐다고 보지 않는다.
- AI PR #190 head252b513의 0.75는 AI 담당 수정 대기다. 실제 AI/학교 Ollama/포키 QA·PR 생성·병합·이슈 종료는 미수행이다.

## #201 세션 결과 요약 조회 기준 (2026-11-09)

사용자 위임에 따라 결과 요약은 Desktop 본인의 ENDED/ABANDONED만 제공하며 진행 상태는 기존 SESSION_STATE_INVALID409로 처리한다. 정확한 집계 근거 없는 선택 통계는 생략하고 실제 연장 이력만 집계한다. 기존 상세 조회와 역할을 구분하며 알 수 없는 값을0으로 반환하지 않기 위한 기준이다. Notion 최신 원문은 접근 불가이고 로컬 확정 필드 및 Desktop 파서를 대조했다. 이슈 댓글로 공유한다.

## #206 공개2API의 처리 기준 (2026-11-09)

사용자 요청으로 로컬이벤트와 학습정리조회만 묶는다. 요청에 최종누적값이 없어 서버확정값을 유지하며 RUNNING만 자동정지한다. 같은이벤트는 occurredAt을 유지한 코드/시각해시로 재전송을 구분한다. 재개후같은이벤트로 재정지하지 않되 실행세대없는 새지연신호 구분의한계는 남는다. 학습정리행없음404, 저장된5상태200이며 자동생성은 #29 선행범위다. 기준/이유를 #206 댓글에 공유했다.


## 2026-11-10 #208 일간·달력 조회 정책 승인

- 사용자 승인으로 Desktop 전용(연결 Extension403), 월 전체 날짜 오름차순/빈날짜0, 일간 startedAt DESC/id DESC를 적용한다.
- Notion 두 페이지는404라 최신 정본 대조를 못했다. 사용자가 로컬 확정 계약·Desktop 파서 기준 구현을 승인했다. 동기화 완료나 최신 정본 확인 완료로 기록하지 않는다.
- 기존 고정 studyDate·ENDED/ABANDONED 집계·하루60000ms 활동일 기준·goalTextSnapshot 필드는 유지한다. API는 세션 상태를 변경하지 않는다. V21은 기존 세션을 변경하지 않는 조회 인덱스다.

## 2026-11-30 #487 딴짓 시작 시각과 조회 시점 평가

- FE 요청에 따라 딴짓 구간 시작을 분석 완료 시각에서 `observedAt`으로 바꾼다. 분석 시간과 기기 머무름 시간도 그 화면을 본 시간이기 때문이다. 실행 구간 시작·이미 센 구간·서버 시각 범위로 맞춘다.
- 기기 시각을 서버 시각과 비교하는 범위는 딴짓 시작 시각 보정이다. 같은 시간을 관련·무관 양쪽에 합산하지 않는다. v2 연속 기준은 적극 30초·보통 60초·약하게 180초에 도달한 시점부터 적용한다.
- `GET /interventions`는 저장 상태가 지금 실행·목표·전경·최신 판정과 맞을 때만 후보를 만든다. 구간 초기화와 만료는 기존처럼 heartbeat·분석 경로가 맡는다. 평가 실패는 조회를 막지 않는다.

## #683 운영 EC2 배포와 CI의 커밋 일치

- `Deploy EC2`는 동일 워크플로에서 Backend·PostgreSQL과 AI 검증을 기다린다. 해당 작업에 성공한 `main` SHA만 운영 EC2에 전달한다.
- `main`의 자동 배포와 수동 배포에 같은 조건을 적용한다. `dev` 대상 검증은 기존 CI를 사용한다.
