# Backend 작업 컨텍스트

## 동의 문서 버전 2027-01-02 · 개입 정책 v3 기본값

- Desktop 동의 문서의 화면 글자·카메라 문구를 실제 동작에 맞추고 현재 버전을 `2027-01-02`로 올린다. 이전 버전의 저장 동의는 유효하다. DB 변경 없음.
- 새 세션의 개입 정책 기본값은 v3다. 환경변수에 `v2`가 적혀 있으면 그 값이 우선한다.

## Issue #698 개입 정책 v3

- 새 세션의 버전은 `FOCUSON_INTERVENTION_POLICY_VERSION`에서 읽어 고정한다. 기본은 v3다(2027-01-02부터). v3는 짧은 전경 전환이나 공부 복귀 전후의 확정 이탈을 합산한다. 보호·제외·미관찰과 동의 철회는 현재 구간을 끊는다.

## v0.1.2 Backend 정합성·실배포 안정화 (2026-12-20)

- 1번 목표 교체 후 화면 분석이 `goals[0]` 기준으로 AI에 가서 `422 GOAL_CONTEXT_MISMATCH`가 사라진다. `GET /sessions/{id}`(와 목록 항목)에 `goals`·`goalVersion`을 더했다.
- 기기 해제·계정 삭제 시 활성 세션을 `ABANDONED`로 끝낸다. 비-RUNNING 세션은 24시간 방치 시 정리한다. 실행 기기가 비활성이면 같은 사용자의 다른 Desktop이 종료할 수 있다. 계정 삭제는 복습 근거를 즉시 지운다.
- `AnalysisAiClient` HTTP/1.1 고정, 목표 AI 호출당 18초 deadline·재시도 1회, 질문 답변 500자, IP 레이트 리밋 600/10분·IP당 설치 128개.
- `426 APP_UPDATE_REQUIRED` 필터(`FOCUSON_MINIMUM_APP_VERSION`, 빈 값이면 꺼짐). 영어 목표 100자 기본값 `true`.
- 계정 파기 시 기기 이름을 `삭제된 기기`로 바꾸고, `ExpiredRecordCleanup`이 만료된 멱등 기록·목표 질문 세션을 10분마다 지운다. DB 백업은 35일 경과 삭제.
- EC2 자동 배포는 `main` push만, 헬스 체크는 `/actuator/health/readiness`, `stop_grace_period` 45초. DB 마이그레이션 없음.

## Issue #671 동의 문서 버전 2026-12-19

- Desktop 동의 문서에 국외 이전 시기·방법·보관을 넣어 현재 버전을 `2026-12-19`로 올린다. 이전 버전의 저장 동의는 유효하다. DB 변경 없음.

## Issue #651 동의 문서 버전 2026-12-18

- 외부 AI 제공자 표기 변경(OpenAI 추가)에 맞춰 현재 버전을 `2026-12-18`로 올린다. 이전 버전의 저장 동의는 유효하다. DB 변경 없음.

## Issue #624 동의 문서 버전 2026-12-17

- Desktop #618의 PostHog(미국) 사용 통계 전송 고지에 맞춰 현재 버전을 `2026-12-17`로 올린다. 이전 버전의 저장 동의는 계속 유효하다. DB 변경 없음.

## #604 분석 완료 로그

- 기존 `store.write.ok`에 최종 분석 상태, 판정 변경 분기, 비교한 경우 동의 스탬프 일치 여부를 기록한다.

## Issue #596 목표 문구 길이 정렬

- 신규 입력은 한글·혼합 2~40자, 영어 전용 2~100자를 적용한다. V44는 목표·명확성 대화·두 종류의 세션 목표 사본을 100자로 확장한다. 기존 목표 읽기와 오류 코드는 유지한다. 영어 전용 100자는 AI #585 배포 확인 후 서버 설정을 켜면 적용된다.

## Issue #545 Desktop 시안용 응답 필드 (2026-12-07)

- 할 일 응답 `createdAt`, 회차 요약 `privacyBlockedDurationMs`, 누적 패턴 `firstOffTaskHistogram`을 더했다. DB 변경 없음.

## Issue #479 동의 버전 (2026-12-06)

- `CURRENT_CONSENT_VERSION`을 `2026-12-05`로 올렸다. 새 동의는 새 버전만 받고 옛 버전 동의는 그대로 유효하다. DB 변경 없음.

## Issue #528 배포용 전환 (2026-12-06)

- 시연 로그인·티켓·스크립트를 지우고 V43으로 테이블을 지웠다. `server.forward-headers-strategy=native`로 사용자별 IP 한도가 동작한다. 집중 시작·연장 최대 시간은 12시간이다.

## Issue #478 할 일 종류별 집중률 (2026-11-30)

- 누적 패턴의 `goalTypes`를 첫 번째 할 일의 단어 규칙 분류로 채운다. DB·응답 필드 이름 변경 없음.

## Issue #477 목표 도달 뒤 대기 구간 (2026-11-30)

- 확인 대기 상태에서 연장·종료할 때 `session_target_waits`(V41)에 구간을 저장한다. 판정 집계·흐름·패턴에서 빼고 회차 요약에 `waitingIntervals`로 준다. Desktop 시간순 표시는 FE 작업이 남았다.

## Issue #495 요청 한도 상향 (2026-11-30)

- 일반 인증 API 분당 180회, 분석 요청 분당 40회, 토큰 갱신은 별도 60회. 429·`Retry-After` 형식은 그대로다. DB 변경 없음.

## Issue #487 포키 알림 시간 (2026-11-30)

- 딴짓 시간을 분석 요청의 `observedAt`부터 세고 연속 시간 기준에 도달하면 후보를 만든다. runner Desktop의 `GET /interventions`도 경과 시간을 평가해 다음 heartbeat를 기다리지 않는다. DB·응답 형식 변경 없음.

## Issue #437 연결 코드 남은 초 (2026-11-30)

- `POST /pairing-codes` 응답에 `expiresInSeconds`를 더했다. 서버·Mac 시계 차이로 코드가 바로 사라지던 문제를 Desktop이 받은 시각 기준으로 계산해 피한다. DB 변경 없음.

## Issue #430 TokenLifecycleApiTests PostgreSQL 실패 (2026-11-29)

- 테스트가 사용자당 활성 Extension 하나(V11) 제약을 어겨서 PostgreSQL에서만 실패했다. 현재 기기 Extension 폐기와 다른 기기 Extension 유지를 별도 테스트로 나누고, CI PostgreSQL 작업이 이 클래스 전체를 돌게 했다. 운영 코드 변경 없음.

## Issue #420 누적 패턴 API (2026-11-29)

- `GET /api/v1/reports/patterns?days=7|30&timeZone=…`를 추가했다. 회차 요약과 같은 판정 투영으로 요일·시간대 관련/판정 시간과 첫 이탈 표본을 집계한다. 할 일 종류(`goalTypes`)는 분류가 없어 빈 배열이다. DB 변경 없음.

## Issue #421 관측 맥락 Chrome 보호 상태 (2026-11-29)

- `GET .../observation-context`에 `chromeGuard`를 붙였다. 유효한 Extension 전경의 현재 관측으로 CLEAR·EXCLUDED_SITE·PRIVACY_BLOCKED를 정하고 lease 남은 시간을 준다. DB 변경 없음.

## Issue #419 리포트 보조 필드 (2026-11-29)

- 분석 이력에 `contentSource`, 일간 리포트에 판정별 시간 3종, 학습 노트 목록에 `goalCount`를 추가했다. 회차 요약과 일간은 `SessionActivityReader`로 같은 기준을 쓰고, 미등록 메신저 보호 시간을 이탈로 센다.

## Issue #418 회차 요약 포키 반응 이력 (2026-11-29)

- 종료 요약에 `interventionHistory`를 붙였다. 첫 SENT 확인 알림만, 복귀는 같은 실행 구간의 첫 RELATED 시각으로 연결한다. `returnedPromptly`는 #450에서 첫 SENT 확인부터 복귀까지 30초 이하이면 true, 초과이면 false다. 복귀 미확인은 null이다.

## Issue #417 회차 요약 판정별 시간·흐름 (2026-11-29)

- 종료 요약에 관련·무관·판단 보류·제외 시간, `activityTimeline`, `goalFocusTimes`를 붙였다. 저장된 분석 기록을 순수 계산(`SessionActivityProjection`)으로 펼친다. DB 변경 없음.

## Issue #416 학습 정리 AI 계약 맞춤 (2026-11-29)

- AI PR #414 형식으로 요청 `{sessionId, goalSnapshot, recordConsent, reviewEvidence[{concept, observation}]}`, 응답 `{status, summary{...}}`을 맞췄다. AI `INSUFFICIENT_DATA`는 같은 상태로, 422는 재시도 없이 FAILED로 끝낸다.
- 팀 결정에 따른 후속 변경은 `reviewEvidence` 항목별로 `concept`만 보낸다. AI #414 배포가 서버 변경 적용의 선행 조건이다.

## Issue #415 동의 철회 시 학습 근거 즉시 삭제 (2026-11-29)

- 필수 동의(약관·개인정보·화면 분석) 철회와 같은 transaction에서 그 사용자의 학습 정리 근거를 모두 지운다. 이미 만든 학습 정리는 세션 보관 기준을 따른다.
- Worker는 AI 요청 제출 직전에 같은 사용자 잠금 아래 필수 동의와 시도 번호를 다시 확인한다. 이미 제출한 요청의 응답은 철회 후 정리로 저장하지 않는다.

## Issue #389 세션 데이터 1년 보관 정리 (2026-11-28)

- 종료 후 1년이 지난 세션과 하위 기록(개입·분석·학습 정리·회고·일시정지 등)을 1시간마다 지운다. 목표·동의·설정은 남긴다(V39 Index). 계획: `features/session-retention-PLAN.md`.

## Issue #383 학습 메신저 보호와 이탈 집계 (2026-11-28)

- `MESSENGER` 보호 입력을 받아 AI 호출 없이 공개 `PRIVACY_BLOCKED / SKIPPED`를 유지한다. 분석 행의 `messenger_scope`에는 선택 여부만 남긴다(V38).
- 학습용 관측은 현재 이탈을 끊고, 미등록 관측은 검증된 전경 정책에서 시간만 센다. [기획서](features/learning-messenger-analysis-PLAN.md).

## 2026-11-28 #384 학습 근거 저장의 동의 확인

- #384는 접수와 완료 시 같은 필수 동의 기록을 확인해 철회 이전 분석이 재동의 후 학습 근거로 저장되는 것을 막는다.

## Issue #381 딴짓 종류 (2026-11-28)

- UNRELATED 판정에 도메인·앱 목록 규칙으로 `offTaskCategory`를 붙여 저장·반환한다(V37). 계획: `features/off-task-category-PLAN.md`.

## Issue #379 학습 정리 근거 저장 (2026-11-28)

- 화면 분석 완료 재검증을 통과한 개념 근거를 `learning_review_evidences`에 저장해 학습 정리 Worker가 실제 입력을 받는다. 같은 개념은 세션당 1건, 종료 후 90일에 정리한다. 계획: `features/learning-evidence-store-PLAN.md`.

## Issue #374 리포트 진행 요약 (2026-11-27)

- 세션 시작 때 하루 목표를 고정하고(V36), 달력에 하루 목표 달성과 `GET /reports/progress`(오늘·주·연속 기록)를 추가했다. 계획: `features/report-progress-PLAN.md`.

## Issue #373 집중 설정 새 필드 (2026-11-27)

- 집중 설정에 학습 메신저·미리 알림·하루/주간 목표·회고 표시를 추가했다(V35). 계획: `features/focus-settings-redesign-PLAN.md`.

## #364 화면 분석의 학습 정리 근거 수신

- AI PR #362의 `reviewEvidence`를 분석 완료의 내부 판정에서 받는다. 본문이 있는 DOM·OCR의 확정 `RELATED + MATCHED`에서 유효한 개념 1건만 유지하며 세션·목표·보호 검증으로 판정이 바뀌면 함께 버린다. [기획 및 문서 대조](features/analysis-review-evidence-PLAN.md).
- 근거는 공개 API 응답·이력·로그에 포함하지 않는다. 학습 정리용 저장과 Worker 연결은 팀의 동의 정책 확정 뒤 별도로 진행한다.

## Issue #318 세션 끝 회고 (2026-11-26)

- 끝난 세션의 한 줄 회고를 `session_retrospectives`(V34)에 세션당 하나 저장한다. 메모는 100자·민감정보 검사, 로그 금지. 계획: `features/session-retrospective-PLAN.md`.

## Issue #317 세션 일시정지 구간 (2026-11-26)

- 일시정지·자동 일시정지·재개를 `session_pauses`(V33)에 기록하고 `GET /sessions/{id}/pauses`로 돌려준다. 계획: `features/session-pauses-PLAN.md`.

## Issue #320 세션 중 할 일 교체 (2026-11-25)

- `POST /sessions/{id}/goals`에 `replaceGoalId`를 더해 같은 자리를 덮어쓴다. 활성 세션 수정 잠금은 할 일 사본 기준으로 바꿔 교체로 빠진 할 일이 풀린다. 계획: `features/session-goal-replace-PLAN.md`.

## Issue #314 목표 범위 수정·다시 만들기 (2026-11-24)

- PATCH `goalProfile`(통째 덮어쓰기)과 `POST /goals/{id}/profile`(저장된 문구로 AI 범위 다시 만들기)을 추가했다. 계획: `features/goal-profile-edit-PLAN.md`.

## #342 v2 이탈 비율 알림

- 최근 10분 이탈 비율을 기존 `OFF_TASK` 생성 경로에 연결했다. 운영 수치가 확정되기 전에는 기본 비활성이다.
- Docker Compose에서 두 비율 설정을 Backend 컨테이너 환경으로 전달한다.
- 정책과 서버 설정은 [기획서](features/off-task-ratio-PLAN.md)의 범위를 따른다. [GitHub 이슈 #342](https://github.com/What-a-move/FocusOn/issues/342).

## #347 할 일 변경 후 개입 근거 검증

- 이전 목표 버전 판정은 heartbeat와 완료 경로에서 개입을 만들 수 없다. 첫 새 관측부터 연속·반복·비율 시간을 따로 집계한다. [GitHub #347](https://github.com/What-a-move/FocusOn/issues/347)

## #350 재분석 직전 FAR 시간 보존

- #350은 같은 목표·Desktop 전경에서 새 분석 직전까지 확정 RELATED/FAR 시간을 보존한다. 전경 교체 시 체크포인트를 닫는다.

## #354 Extension 응답 추적 ID

- 허용된 Chrome Extension origin에 `X-Trace-Id` 응답을 노출한다. [이슈 #354](https://github.com/What-a-move/FocusOn/issues/354).

## DR-030 목표 프로필·세션 할 일 연동 (2026-11-24)

- 목표 다듬기 응답에 검증한 프로필을 공개하고, 목표 생성은 사용자 수정본·기존 초안·내부 확장 순으로 사용한다. 프로필 확장 실패에도 목표는 저장한다.
- 세션은 목표 1~3개의 문구·프로필을 사본으로 고정한다. 목표 추가 때 목표 버전만 올라가며, 분석 응답에는 검증된 매칭 ID와 요청 시점의 목표 버전을 남긴다(V30).
- v2에서 현재 전경의 본문 판정 RELATED+FAR가 10분 쌓였을 때만 세션당 한 번 포키에 할 일 추가를 제안한다(V31). 근거 부족과 분석 대기 중에는 합산을 멈춘다.
- [기획서](features/session-goal-profile-PLAN.md) · [결과](features/session-goal-profile-REPORT.md)

## Issue #313 할 일 목록 (2026-11-23)

- `GET /goals`(상태 필터·cursor)와 `todoStatus`(OPEN/DONE, V29)를 추가했다. 상태만 바꾸는 PATCH는 활성 세션 중에도 허용한다. 계획: `features/goal-todo-list-PLAN.md`.

## Issue #319 화면 판정 matchStatus (2026-11-23)

- AI의 `matchStatus`(MATCHED/FAR/NOT_ENOUGH)를 확정 RELATED일 때만 `analysis_runs.match_status`에 저장하고 분석 응답·이력에 싣는다(V28). 계획: `features/match-status-PLAN.md`.
- 재설계 목표·세션 작업은 Issue #313~#318·#320으로 나눴다.

## Issue #301 휴식 제안 생성 (2026-11-21)

- 반복 이탈(5분 이내 간격 3회)이면 서버가 `BREAK_SUGGESTION`을 만들고 `breakEvidence`를 내려 준다(V27). 계획: `features/break-suggestion-PLAN.md`.

## Issue #300 NOT_OFF_TASK (2026-11-21)

- 개입 반응에 `NOT_OFF_TASK`를 추가했다(V26). 근거 판정은 #297의 `analysis_run_id`다. 계획: `features/not-off-task-PLAN.md`.

## #311 화면 분석 기록 보관 기간 정리 (2026-11-23)

- 종료·자동 종료 후 90일이 지난 분석 실행을 기본 5분마다 최대 500건씩 정리한다. 사용자 → 세션 잠금에서 기한을 재확인하고 개입의 근거 참조를 해제한 뒤 분석 행을 삭제한다.
- 개입과 전송 기록, 세션은 보존한다. 범위와 동작은 [기획서](features/analysis-run-retention-PLAN.md)에 기록한다.
- 기한이 지난 이력의 조회는 배치가 삭제하기 전에도 빈 배열을 반환한다. 조회와 정리에 동일한 서버 시각 기준을 적용한다.

## Issue #299 삭제 계정 학습 기록 정리 (2026-11-21)

- `DeletedAccountPurge`가 1시간마다 삭제 후 24시간 지난 계정의 학습 기록을 지운다. 동의 이력·계정 행은 남긴다. 계획: `features/deleted-account-purge-PLAN.md`.

## Issue #298 목표 세분화 저장 (2026-11-21)

- V25로 `goals.profile_json`과 세션 목표 목록 `session_goals`(최대 3개, 지금은 1개)를 추가했다. CLEAR 목표의 세분화를 저장하고 세션 시작 때 고정한다. 판정 AI 전달은 아직이다. 계획: `features/goal-profile-PLAN.md`.

## Issue #297 개입 근거 판정 id (2026-11-21)

- V24로 `intervention_events.analysis_run_id`를 추가했다. 알림을 만든 무관 판정 id만 남긴다. #296 위에 쌓은 브랜치다. 계획: `features/intervention-run-link-PLAN.md`.

## Issue #296 판단 보류 구간 멈춤 (2026-11-21)

- 새 세션은 개입 정책 `v2`로 시작한다. 판단 보류·분석 장애는 딴짓 구간을 끊지 않고 멈춘다. 계획: `features/uncertain-pause-PLAN.md`.

## #309 토큰 패밀리 보관 기간 정리 (2026-11-23)

- 만료·폐기 중 먼저 확정된 시각부터 30일이 지난 패밀리와 갱신 토큰 회전 이력을 주기적으로 정리한다. 사용자 → 패밀리 잠금에서 기한을 확인하고 부모 참조 해제와 삭제를 한 트랜잭션으로 처리한다.
- 실행당 후보는 최대 100건이다. [보관 기간 정리 설계](features/token-family-retention-PLAN.md)와 [인증 QA](features/auth-lifecycle-QA.md)에 범위와 검증을 기록한다.

## Issue #290 계정 삭제 API (2026-11-19)

- `DELETE /api/v1/users/me`를 구현했다. 삭제 표시·닉네임 해제·Google 연결 익명화·모든 기기 폐기를 한 transaction에서 한다. 학습 기록 삭제·익명화(30일)는 후속이다. 계획: `features/account-delete-PLAN.md`.

## Issue #289 학습 노트 목록 API (2026-11-19)

- `GET /api/v1/learning-summaries`를 구현했다. READY만 `endedAt DESC, id DESC`, 커서는 `종료시각(epoch 마이크로초)_세션ID` 불투명 문자열이다. 정리 생성 파이프라인(#288) 전까지 실제 데이터는 비어 있다.

## Issue #288 학습 정리 생성 파이프라인 (2026-11-19)

- 세션 종료 시 `learning_summaries`를 QUEUED로 만들고 `LearningSummaryWorker`가 입력 마감(30초) 뒤 점유해 INSUFFICIENT_DATA·READY·FAILED로 진행한다. V23에서 작업 컬럼과 `learning_review_evidences`를 추가했다.
- AI 응답은 #362에서 추가됐다. 제품 분석 결과를 근거 테이블에 쓰는 경로는 아직 없다. Worker의 근거 부족·생성 성공 동작은 합성 데이터로 확인했다. [파이프라인 기획](features/learning-summary-pipeline-PLAN.md).

## #182 분석 요청 추적 보완 (2026-11-18)

- 기존 #116의 `requestId`·`traceId` 분리, JSON 로그, 단일 HTTP 필터를 기준으로 서버 로깅을 보완했다. 입력 검증 실패 분류와 전경·전송 경로 마스킹을 보강하고 AI 결과는 정규화된 판정·신뢰도·사유 및 수신 상태코드만 기록한다.
- 테스트용 루프백 AI가 `RELATED / 0.9`를 반환하는 공개 HTTP 요청으로 같은 traceId의 수신·게이트·AI 호출·저장·응답을 검증했다. 상세는 [QA](features/server-tracing-QA.md)와 [코드 리뷰](features/intervention-policy-code-review.md)에 있다.
- PR #276 리뷰를 반영했다. `store.write.ok`는 저장 트랜잭션에서 확정한 판정을 기록하며, 연결 해제 경로의 타입 검사 실패는 `expectedType=long`을 기록한다. #272에서 추가한 분석 이력 검증을 유지했다.
- 최신 `dev`의 노트 목록 경로가 요청 추적에 남도록 보강했다. 커서 비노출은 실제 HTTP 회귀로 확인했다.

## Issue #274 기기 해제 API (2026-11-18)

- `DELETE /api/v1/devices/{deviceId}`를 구현했다. 폐기 로직은 `TokenLifecycleService.revokeDevice`에 두고 로그아웃과 같은 사용자 → family 잠금 순서를 따른다.
- Desktop 해제 시 연결 코드 취소와 연결 Extension 폐기를 같은 transaction에서 한다. 마이그레이션은 없다(`DEVICE_REVOKED`는 기존 CHECK에 포함).
- 계획: `features/device-revoke-PLAN.md`.

## Issue #272 세션 분석 이력 조회 (2026-11-18)

- Desktop이 `GET /api/v1/sessions/{sessionId}/analysis-runs`로 본인 세션의 저장된 분석 결과를 조회한다. 관측 시각과 저장 ID 오름차순으로 정렬하고 각 결과의 정책 버전을 반환한다.
- 기존 분석 결과 DTO와 세션 이력 인덱스를 적용했다. 구현과 검증 범위는 [기능 결과](features/analysis-history-REPORT.md)에 기록한다.

## Issue #265 목표 다듬기 AI 호출 인증 헤더 (2026-11-16)

- `GoalAiClient`가 `AnalysisAiClient`와 같은 서버 전용 키(`FOCUSON_AI_API_KEY`)로 `Authorization: Bearer`를 붙여 호출한다. 키가 비어 있으면 요청을 보내지 않고 `UNAVAILABLE`(재시도 불가)로 안전하게 실패한다.
- AI팀의 키 검사 활성화와 같이 배포해야 한다. 한쪽만 배포되면 목표 명확화가 401로 막힌다.

## Issue #261 heartbeat 응답 version (2026-11-13)

- `POST /sessions/{id}/heartbeats` 응답 `data`에 `version`을 추가했다. 목표 도달로 `AWAITING_END_CONFIRMATION`이 되면 증가한 값을 돌려주므로 Desktop은 재조회 없이 끝내기·연장에 쓸 수 있다.

## Issue #250 활성 세션 조회 서버 시각 필드 (2026-11-13)

- `ActiveResponse`에 `accumulatedAt`·`serverNow`를 추가했다. 기준은 `last_heartbeat_at`과 `last_resumed_at` 중 늦은 값이며 RUNNING이 아니면 `accumulatedAt`은 null이다. 근거는 DECISION_RECORD 참고.
- 검증: `SessionApiTests` 등 관련 71개 실패 0(PostgreSQL 전용 4개 생략), Checkstyle 통과. 실제 Extension 팝업 표시는 확인하지 않았다.

## Issue #233 compose에 목표 AI 주소 전달 (2026-11-13)

- `docker-compose.yml`의 backend 환경 변수에 `FOCUSON_GOAL_AI_BASE_URL`을 추가했다. 그동안 `.env`에 적어도 컨테이너로 전달되지 않아 목표 명확화 AI 호출이 주소 없이 실행됐다.
- 검증: `docker compose config`로 값이 있으면 그대로, 없으면 빈 문자열이 나오는 것을 확인했다. 격리 compose 프로젝트(별도 DB·포트)로 backend를 띄우고 호스트의 stub AI(18000)를 `http://host.docker.internal:18000`으로 지정해 `POST /api/v1/goals/clarify`가 200을 반환하고 stub에 `/internal/v1/goals/clarify` 요청이 도달하는 것을 확인했다. 실제 AI(TypeSafe)와는 연결하지 않았다.
- 리뷰 반영: `GoalAiClient`의 허용 호스트에 `host.docker.internal`을 추가하고 compose에 `extra_hosts: host.docker.internal:host-gateway`를 넣었다. 허용 호스트를 고정 이름으로 제한하는 것은 SSRF 방지 목적이다.
- 별도 문제: AI의 TypeSafe 키가 401이라 `/goals/clarify`가 503을 반환한다. AI 담당 영역이며 이 Issue 범위가 아니다.

## Issue #208 일간·달력 리포트 재개 (2026-11-10)

- 최신 dev b3d680d(#207/V20)에서 feat/208-daily-calendar-reports를 생성했다. 사용자 승인 기준 Desktop 전용·월 전체 날짜/0채움·일간 시작시각/ID 내림차순으로 두 GET을 구현했다. Notion 두 정본은404이며 로컬 계약/소비자 파서 기준 진행을 별도로 승인받았다.
- 고정 studyDate·ENDED/ABANDONED·검증 누적시간·목표 스냅샷을 재사용한다. 새 AI 호출이나 세션 명령 변경은 없다. V21은 사용자/학습일 조회 인덱스만 추가한다.
- 상세는 features/daily-calendar-reports-PLAN.md 및 QA/REPORT를 따른다. 전체 build/Checkstyle 검증 및 PostgreSQL 업그레이드 보존 결과는 해당 문서에 기록한다.
- 다음: 별도 컨텍스트 리뷰, 실제 Desktop QA와 Notion 접근 복구 후 정본 대조. 이 대화는 sub-agent 사용 금지 조건이 있어 별도 에이전트 리뷰를 수행하지 않았다. PR 생성·병합·이슈 종료는 별도 승인이다. 사용자 IDE 변경과 기존 stash·5432·8080은 보존했다.


## #163 세션 종료 API — 최신 dev 통합 (2026-11-10)

- 브랜치 `feat/163-session-end`에 origin/dev(100커밋 차이)를 병합해 충돌 6개(SessionController·SessionDtos·SessionCommandService import/DTO, DECISION_RECORD·NEXT_TASK·CONTEXT 문서)를 양쪽 보존으로 해소했다. 새 migration은 없다.
- 개발: `ABANDONED` 세션 종료는 `409 SESSION_ABANDONED`(heartbeat·local-events와 일관), heartbeat가 저장한 누적값 위에서 종료하는 회귀와 ABANDONED 회귀를 추가했다. 원격 PostgreSQL job에 `*SessionEndTests`를 추가했다.
- 검증(로컬): 전체 build·Checkstyle 329개 실패0·오류0·생략16(PostgreSQL 전용). 격리 PostgreSQL 17(Flyway+validate, 55433) 관련 194개 실패0·생략0.
- 미완료: Desktop `end()`가 아직 본문 없이 호출해 연동 전에는 400이다(Frontend 담당 반영 필요). 원격 CI·독립 리뷰·실제 Desktop QA는 미확인이다. push·Draft 해제·머지는 하지 않았다.

## 최신 작업 (2026-11-05)

- #116 로깅 PR #162가 CI 통과 후 사용자 승인으로 dev에 병합됐고 이슈는 종료했다. 최종 CodeRabbit 재리뷰는 skipping이었다.
- #163 세션 종료 API P1 수정·H2151개·분리 PostgreSQL24개 검증 완료. 브랜치 `feat/163-session-end`, 상세 `features/session-end-REPORT.md`. PR #164는 Draft이며 Frontend 계약 반영·실제 앱 QA는 남아 있다.
- P1 수정으로 종료 시 최종 누적값을 필수로 받아 원자 검증·저장한다. 기존 본문 없는 Desktop은 계약 반영이 필요하다. Heartbeat·summary·실제 앱 QA는 후속이다.


## 진행 중: 서버 요청 추적 (#116)

## PR #207 리뷰 보완 — 로컬 검증 완료 (2026-11-10)

- 브랜치 `feat/206-session-events-learning`. CodeRabbit 3건(이벤트 저장 상한 256, 180초 기한 선확정, 공백뿐인 READY 거절)과 Codex P2(Extension 권한 유실의 pauseReason)를 반영했다. 테스트 제안 2건(READY 본문 단언, 개념 5개 허용·6개 거절 경계)도 추가했다. 새 migration은 V20 하나이며 V19는 수정하지 않았다.
- CodeRabbit 2차 리뷰(7fc987d)의 "저장된 재전송은 만료 뒤에도 200" 지적을 반영했다. 만료 선확정은 새 이벤트에만 적용한다. Docstring Coverage 경고는 반영하지 않았다(아래 PR 댓글 참고).
- 전체 build·Checkstyle 305개 실패0·오류0·생략16(PostgreSQL 전용). 같은 CI 설정(Flyway enabled + Hibernate validate)의 격리 PostgreSQL 17(55432)에서 관련 178개 실패0·생략0. 원격 CI 목록에 `*LearningSummaryMigrationTests`를 추가했다.
- 새 오류 코드 `SESSION_LOCAL_EVENT_LIMIT_EXCEEDED`는 Notion 공통 Error Code 정책에 아직 없다. 로컬 `docs/API_CONTRACT.md`에만 기록했다. 최종 push의 원격 CI·봇 재리뷰 결과와 실제 Desktop/Extension 권한 철회 QA는 미확인이다.

## 병합 승인 후 추가2건 최종 보완 (2026-11-09)

- 사용자가 PR205 병합을 승인했다. 병합 전3664598 자동 재리뷰에서 추가2건을 확인해 보완했다. Issue182 종료 승인은 별도이며 실행하지 않는다.
- 철회/보호로 없어진 pending을 늦은 완료가 재구성하지 않는다. 필수 동의3종의 prepare→철회→재동의→옛complete 차단 및 fresh 관측 허용 회귀를 추가했다.
- 이미 반환된 GET과 늦은 SENT 경쟁은 서버 재조회만으로 제거되지 않는다. 소비자 단일 coordinator·journal/outbox barrier·GET 응답 세대 폐기 규칙을 인계문/연결 설계에 명시했다. 소비자 구현·OS exactly-once를 완료/보장했다고 주장하지 않는다.
- 독립 재검토 추가 지적 없음. 전체 build·Checkstyle282개 실패0·오류0·생략14, 격리 PostgreSQL Flyway+validate155개 실패0·생략0. 실행 근거는 server/build/ai-integration-qa/pr205-premerge-{build,pg}.log 및 요약 JSON이다.
- 최종 수정분 원격 CI를 확인한 뒤 병합한다. 새 endpoint/사용자 정책/마이그레이션은 추가하지 않았다. 실제 AI/소비자/포키 QA는 별도다.


## PR205 피드백9건 보완 — 로컬 검증 완료 (2026-11-09)

- CodeRabbit7ab8f6e 리뷰의 actionable9건과 동의 철회 테스트 제안을 대조·반영했다. 처리표: features/intervention-policy-review-response.md. 현재 기준 PR은 생성·push 완료 상태이며 생성 승인을 다시 요청하지 않는다.
- 보호 관측의 context 범위 현재성, 재분석 후보 보존/표시 동결, 동의 철회 즉시 중단, cooldown 표시/receivedAt 경계, heartbeat connection cleanup 이후 평가를 보완했다. 공개 계약/정책 변경이나 새 migration은 없다.
- 전체 build·Checkstyle279개 실패0·오류0·생략14. 같은 CI 설정(Flyway+validate)의 격리 PostgreSQL152개 실패0·생략0. 단일 connection pool·필수 동의3종 철회/재동의·선택 카메라 비간섭·늦은 SENT·cooldown 지연 완료 등을 포함한다.
- 구현 대화 없는 새 에이전트의 독립 리뷰에서 추가 actionable finding 없음. 최종 수정분 원격 CI/자동 재리뷰 결과는 별도 확인한다. 기존7ab의 봇 체크 SUCCESS를 새 수정분 승인으로 쓰지 않는다.


## PR205 원격 시각 정밀도 보완·CI 범위 확장 (2026-11-09)

- cb2d530 원격 전체 검사에서 동시 ack 응답과 lease 종료 시각 assertion2건이 실패했다. ack 최초 시각을 PostgreSQL MICROS 정밀도로 고정하고 lease fixture 입력도 MICROS로 고정했다. 최초 사용자 결정·만료·cooldown 계약은 유지한다.
- 기존 원격 PostgreSQL job에 intervention 전체·heartbeat cleanup·SessionApiTests를 포함했다. job 이름/권한/DB 설정은 유지한다. 별도 읽기 리뷰에서 추가 actionable finding 없음.
- 보완 후 전체 build·Checkstyle270개 실패0·오류0·생략14. CI와 같은 Flyway enabled+Hibernate validate 설정 및 확장한 정확한 테스트 목록에서 PostgreSQL143개 실패0·생략0. 이전133개는 확장 전 범위다.
- 실행 근거: server/build/ai-integration-qa/pr205-precision-{build,pg-validate}.log 및 요약 JSON. 이 결과는 로컬이며 최종 push의 원격 CI/봇 리뷰 결과는 PR #205에서 따로 확인한다.


## PR #205 생성 및 최신 dev 충돌 해소 (2026-11-09)

- 사용자 승인으로 d5e8b2e를 push하고 [PR #205](https://github.com/What-a-move/FocusOn/pull/205)를 dev 대상으로 생성했다. 병합·Issue 종료는 승인받지 않았으며 실행하지 않는다.
- 생성 직후 dev ba58e5c(#202 세션 요약·#204 Desktop 시연 수정)가 추가돼 DECISION_RECORD 문서 충돌을 양쪽 기록 보존으로 해소했다. 통합 커밋 ef37f37이며 새 migration 충돌/자체 코드 변경은 없다.
- 최신 통합 후 전체 build·Checkstyle270개 실패0·오류0·생략14, 격리 PostgreSQL 관련133개 실패0·생략0. 실행 근거: server/build/ai-integration-qa/pr205-devba58e5c-{build,pg}.log 및 요약 JSON. 이전267/131은 당시 dev0ca256e 기준 이력이다.
- summary GET은 팀원 #201/PR #202에서 이미 추가됐다. 현재 저장된 종료 시간/연장 이력만 반환하며 분석·개입 선택 통계는 아직 집계하지 않는다. 다음 작업에서 중복 개발하지 않는다.
- PR 갱신 후 원격 CI/CodeRabbit을 확인한다. 로컬 성공을 원격 CI/봇 리뷰 완료로 취급하지 않는다. 실제 Desktop/Extension 소비자 연결·포키 실표시·AI 실연결 QA는 여전히 미완료다.


## #182 실제 알림 서버 연결 — 최신 상태 (2026-11-09)

- `feat/182-server-intervention-policy`: 구현792d36f, 최신 dev0ca256e 통합c767669. 기존 개입 조회/ack에 context PUT/GET·receipt POST와 분석/heartbeat 선택 필드를 연결했다. V16 세션 연장/V17 개입/V18 연결이며 배포된 migration은 수정하지 않았다.
- 사용자 승인: #182 범위 확장, 전경 lease30초, 최초 SENT 수신부터 서버 cooldown5분, UNKNOWN/유실 생성 보류, Notion/계약 동기화. 확인했어 이후5분 UI 상태는 유지한다. 원문·토큰 비저장 및 기존 관측/보호 계약은 유지한다.
- Notion 새 API3행과 기존 분석/heartbeat/개입 조회·화면 분석 추가 정책을 반영했다. docs/API_CONTRACT.md·PROJECT_CONTEXT.md도 동기화했다. 아래 '미합의/빈 adapter'는 확장 전 이력이다.
- 전체 build·Checkstyle267개 실패0·생략14, 격리 PostgreSQL131개 실패0·생략0. 실제 임의 포트 HTTP와 독립 리뷰 포함. 기존 CORS preflight1회404는 단독/전체 재실행에서 재현되지 않았으며 원인 미확정으로 QA에 기록했다.
- 다음: PR 초안 검토·생성 승인 → 원격 CI/리뷰. Desktop/Extension/shared-types 담당의 context·표시 직전 보호·receipt 영속 재시도 연결 후 일반 모드 포키 실표시 QA. AI/학교 모델 실연결은 사용자 지시로 보류. 서버 구현 완료와 실제 앱 알림 완료를 구분한다.
- 상세: features/intervention-policy-integration-contract.md, -handoff.md, -QA.md, -code-review.md, -REPORT.md. 외부 담당자에게 메시지는 전송하지 않았다. PR 생성·병합·Issue 종료는 각각 별도 승인이다.

## 아래는 이전 진행 이력 — 위 최신 상태 우선


## 실제 알림 작업 재개 (2026-11-09)

- 사용자 지시로 AI 실연결 QA는 보류하고 실제 알림용 서버 연결 작업을 우선한다. 새 공개 계약/정책/범위 확장 검토안을 제시했으며 구체 승인 응답은 대기다. Frontend 코드는 직접 수정하지 않는다.
- 원격 dev 255085a: AI #190 및 세션 연장 #194 병합. 기존 체크리스트의 미병합 문구는 과거 기록이다. 실제 AI 네트워크/모델/앱 QA 완료를 뜻하지 않는다.
- dev의 V16 세션 연장과 충돌한 미배포 개입 migration을 V17로 조정한다. V16 데이터에서의 보존 회귀로 기준을 갱신한다. 이전 V15→V16/PG87 결과는 당시 번호로 실행한 이력이다.


## 실제 AI 연결 검사 준비 (2026-11-09)

- 학교 모델 IP 100.116.183.94를 받았으나 HTTPS443/HTTP11434 연결 시간 초과, 현재 경로 en0. 사용자가 11434 포트를 확인했으며 Tailscale 연결 확인 중이다. 학교 모델/실제 AI 성공으로 기록하지 않는다.
- AI PR #190 최신 d703397의 candidate 기준은 0.6이다. 아래 0.75 인계 필요 문장은 이전 head 당시 기록이다. Backend AI 주소/키와 실제 실행 AI 서비스는 추가 확인이 필요하다.
- 합성 검사 도구/명시 실행 Java live 검사 준비. loopback14개 통과, Backend build·Checkstyle 239개 실패0·생략12(실제 AI2개 포함). 상세는 features/analysis-ai-live-qa.md.
- 새 공개 계약 검토안: features/intervention-policy-integration-contract.md. 전경 context/receipt·lease·수신 기준 cooldown은 승인 전이며 구현하지 않았다. 기존 production 생성 보류는 유지한다.


## #182 서버 검증 결과 (2026-11-09)

- `feat/182-server-intervention-policy`: 내부 코어/영속화/V16/개입 GET·ack/최소 연결 구현. 전체 build·Checkstyle 통과(226개 실패0·생략10), 격리 PG87개 전부 통과. 임의 포트 실제 HTTP 검증 포함.
- 격리 리뷰 P1 순서 불명 관측의 정책 전이 누락 보완·재검토 완료. PG pending_slot NULL CHECK 보강 검증.
- 남은 필수 연결: P1/P2 전경 context·관측 소속·유효성, P3/P4 전송 receipt, P5 세션 담당 경계, P6 #154, P7 전체 앱 QA. 기본 production 생성 보류.
- Notion 문단 원문 복구 확인, 신규 rolling/30초 정책 정본 반영은 미완료. 정본 상세 404/actedAt nullable도 대조 필요. PR/CI/병합/Issue 종료 미수행.
- QA/리뷰/결과: `features/intervention-policy-{QA,code-review,REPORT}.md`.


## #182 내부 구현 진행 (2026-11-09)

- 작업 브랜치 `feat/182-server-intervention-policy`, 최신 dev `5462afd` 기반. 기존 staged IDE 파일·stash 보존.
- 사용자 지적 반영: 재분석 PENDING은 확정 UNCERTAIN과 분리해 같은 episode/누적을 유지하고 대기 시간/생성만 동결한다.
- 사용자 추가 승인: rolling 창 내부 clipping·열린 구간 1회, 미전송 PENDING TTL 30초. Notion은 원문 복구만 승인받아 복구했고 신규 정책 반영은 미완료다.
- 코어/typed JSONB 상태·개입 이벤트/V16/기존 조회·ack API/최소 분석·heartbeat 연결 구현, 검증 중. 전체 완료 아님.
- 전경/관측 소속 adapter 기본값은 없음. 전송 receipt 수신도 미구현. 합성 테스트와 production 앱 알림은 구분한다.
- 실제 통합 P1~P7은 Issue #182·PLAN·handoff에서 추적한다. Frontend/shared-types/AI 직접 수정 없음.


## Issue #182 상세 기획 검토 (2026-11-09 KST)

- 사용자 승인으로 [#182](https://github.com/What-a-move/FocusOn/issues/182) 생성 완료. 단계 0~3 완료, 계약 승인·기획 최종 승인·구현 승인은 대기다. 브랜치·구현·PR은 아직 없다.
- `features/intervention-policy-PLAN.md`에 내부 저장/서버 시간 구간/잠금/멱등 ack/outbox 설계와 미정 사용자 동작 권고안을 작성했다.
- 확인했어 이후 5분은 확정된 Desktop UI 상태다. 미정은 서버 실제 전송 확인 계약이며 GET/생성을 전송으로 간주하지 않는다.
- 기기 선택은 Desktop 전경 context 위임을 권고한다. 기존 기기별 counter/시각 비교나 임의 보호 TTL로 최신 화면을 추정하지 않는다.
- 추가 승인 대상: 전경 context 계약, 별도 delivery receipt와 수신 기준 cooldown, rolling 창 경계, 미전송 PENDING 만료. `features/intervention-policy-handoff.md`는 미전송 인계 초안이다.
- #154 미완료와 무관하게 Policy/API·합성 테스트는 진행 가능하다. 실제 AI→포키 QA는 별도다.


## 최신 원격 확인·다음 범위 검토 (2026-11-09 KST)

- fetch한 origin/dev는 `fc340ffe578ff36762ebb027a8c09c545acf89e1`. PR #172 MERGED, head `e77438e`, 원격 Backend CI 두 job SUCCESS를 GitHub에서 재확인했다. CodeRabbit NEUTRAL은 한도에 따른 SKIPPING이며 최종 수정분 봇 재검토 완료가 아니다.
- #171 체크리스트 0~11은 완료이며 별도 종료 승인이 없어 OPEN이다. 아래 PR172 미병합 문장은 과거 기록이다.
- 사용자 담당은 ① 기반 ② 인증·기기 ⑥ 분석·개입 ⑦ 리포트·학습 정리다. 사용자·목표·세션 상태 명령은 팀원 범위이며 Frontend/shared-types/AI는 읽기·인계만 한다.
- 다음 Policy Engine/개입 기존 Issue·PR은 전체 목록 검색에서 발견하지 못했다. `features/intervention-policy-PLAN.md`는 Issue 등록·기획 검토 승인을 위한 초안이며 구현 승인이 아니다. 실제 표시/cooldown·기기 간 현재 화면 선택 등 미정 경계를 확정 계약으로 취급하지 않는다.
- #154는 OPEN이며 dev AI 정식 경로가 아직 RECEIVED를 반환함을 코드로 확인했다. 실제 AI/앱 통합 완료와 Server 구현 완료를 구분한다.
- 현 checkout만 사용하고 IDE·Claude outputs·기존 stash를 보존한다. 새 worktree·FocusOn-swagger는 사용하지 않는다.

## 현재 작업: #171 분석 요청·결과 저장 (2026-11-08)

- feat/171-analysis-runs는 최신 dev 91cd524에서 분기했다. POST /sessions/{id}/analysis-runs의 공개 요청·응답, runner/연결 Extension 권한, 보호 상태, 결과 저장과 AI 내부 adapter를 구현했다. 계획·검증은 features/analysis-runs-*를 따른다.
- 기기별 source 무관 observationSequence 우선 조회와 metadata UNRELATED의 유효 UNCERTAIN 변환을 제공한다. 개입·heartbeat Policy Engine·리포트는 아직 구현하지 않았다. 세션 명령은 팀원 #167~#169 범위다.
- AI 정본(2026-11-03)은 정식 /internal/v1/analysis-runs의 판정 반환·서비스 Bearer와 베타 uncalibrated 예외를 명시한다. 현재 dev AI 코드는 수신 확인만 반환하므로 서버는 안전 fallback하며, 실제 판정 통합은 #154 이후 확인한다.
- 기본 Backend build/Checkstyle·테스트200개(실패0/오류0/생략9)를 통과했다. PostgreSQL 결과는 features/analysis-runs-QA.md를 따른다. PR #172 리뷰의 host 누락 검증·테스트 보강을 반영했다. merge·이슈 종료는 승인 후 진행한다.
- 실제 개발 DB/8080/Frontend/AI는 수정하지 않았다. 관측 순서 정본은 사용자 위임에 따라 Notion에도 반영했다.

- PR172 후속 P2: TAB_META host 검증과 기기·서버 시각 직접 비교를 보완했다. 고정±60초 시작/재개 회귀를 추가했으며, 실행 도중 기기 시계 보정은 선택 observationSequence·구형 판정 보류/보호 유지로 보완했다. 최신 dev24db7de 통합 후 로컬 PG80개 통과, 실제 Frontend counter는 analysis-observation-order-handoff.md에 인계했다.

## Google 로그인 시간 오차 (#177)

Google ID 토큰 발급 시각에 30초 오차를 허용한다. 최신 dev 통합 후 실제 Google 로그인 교환 201과 인증 사용자 조회 200을 격리 DB에서 확인했다. 이전 401의 정확한 원인은 미확정이며 상세는 `features/google-login-clock-skew-REPORT.md`를 따른다.

## 진행 중: Issue #167 Heartbeat (2026-11-08)

- PR #178 리뷰에 따라 자동 정리 잠금·실패 격리와 시계 역행 복구를 구현했다. 전체 build·Checkstyle과 격리 PostgreSQL 테스트를 확인했으며 지연 신호 구분의 한계는 `features/session-heartbeat-REPORT.md`를 따른다.
- 실계정 HTTP와 PostgreSQL 동시성 검증을 수행했다. 상세 및 미검증 사항은 `features/session-heartbeat-REPORT.md`를 따른다.

## 직전 작업: #151

- 사용자 담당 범위는 1기반·2인증/기기·6분석/개입·7리포트다. 기존 #151을 재사용하고 feat/151-extension-access에서 CORS·활성 확장1개를 구현했다.
- 최초 H2 전체135개·분리PG30개를 통과했고, PR170 리뷰 수정 후 H2 전체137개 중 실패0·생략4. 최신 PG 결과는 features/extension-access-QA.md를 따른다. 실제 HTTP preflight200·미인증 실제 요청401 및 V11 기존 데이터 보존·unique 거절 검증 완료. 상세는 features/extension-access-REPORT.md를 따른다.
- PR #170을 제출했고 CodeRabbit의 migration 잠금 지적과 POST preflight 개선을 반영했다. 최신 커밋 CI·재리뷰·실제 Chrome 권한 철회 QA는 남아 있다. 사용자 개발 DB·8080 서버에는 적용하지 않았다.
- #163 세션 종료는 담당 범위 밖의 기존 작업으로 별도 브랜치와 Draft PR164에 보존한다. #116은 PR162 병합·이슈 종료 완료다.

- 외부 P2 지적으로 V11을 실제 인증 가능 연결 우선 순위로 수정했다. ExtensionMigrationTests의 V10→V12 회귀9종을 CI에 추가하고 관련 PostgreSQL41개 모두 통과했다.

## 이전 작업: 서버 요청 추적 (#116, 당시 기록)

`feat/#116-server-tracing`에서 traceId·JSON 요청 로그를 구현하고 로컬 QA를 수행했다. 범위와 한계는 `features/server-tracing-PLAN.md`, `server-tracing-QA.md`, `server-tracing-REPORT.md`를 확인한다. 독립 리뷰·PR은 아직 완료하지 않았다. 사용자의 기존 문서 수정은 작업 시작 전 Git stash에 보존했다.

## 최신 작업 인계 (2026-11-01)

이전 작업 상태 기록은 오래됐을 수 있다. Issue #112의 수정과 검증 범위, 로깅·가짜 판정기 후속 작업과 사용자 선호는 [NEXT_CHAT_HANDOFF.md](NEXT_CHAT_HANDOFF.md)를 먼저 확인한다. 주요 장애와 재현 결과는 [TROUBLESHOOTING.md](TROUBLESHOOTING.md)에 정리했다. 시작 전 실제 Git·이슈 상태를 다시 확인한다.

## 담당 영역

- Spring Boot REST API
- 인증, 사용자, 기기 연결, 목표, 세션, 분석 이벤트, 리포트
- Desktop·Extension·AI 연동
- PostgreSQL 스키마와 Flyway migration

## 현재 작업 (2026-10-28)

- 2026-11-09 Issue #168: 세션 연장과 이력·멱등성 처리를 구현했고 최신 dev 통합 후 migration을 V16으로 조정했다. 복제 DB에서 기존 데이터 보존, 실제 Google 로그인 및 연장 HTTP, PostgreSQL 동시성 테스트를 확인했다. Swagger UI·Desktop 통합과 Notion 원본 대조는 남았다. 상세는 `features/session-extend-REPORT.md`를 따른다.

- 2026-11-03 Issue #132: 세션 일시정지·재개를 구현했다. Swagger·PostgreSQL 동시 출발 및 전체 빌드·Checkstyle을 확인했다. 격리 DB에서 V9 세션 3건의 Flyway V10 적용 전후 기존 데이터 보존을 확인했다. Heartbeat 연계는 후속 작업이다. 상세는 `features/session-pause-resume-REPORT.md`를 따른다.

- 2026-11-02 Issue #97: `feat/97-goal-update-delete`에서 목표 수정·soft delete와 활성 세션 참조 차단을 구현했다. 사용자 Swagger 테스트 확인 후 PostgreSQL 동시 출발과 실제 잠금 대기 테스트가 각각 2개씩 통과했다. Backend 빌드·Checkstyle도 통과했으며 Notion 세부 계약 대조는 남았다. 상세는 `features/goal-update-delete-REPORT.md`를 따른다.
- Issue #97 리뷰 대응: 잘못된 목표 문구는 사용자 행 잠금을 피하도록 개선했다. 사용자 Swagger 확인과 PostgreSQL 잠금 회피·오류 우선순위 테스트 및 전체 빌드·Checkstyle이 통과했다.
- 2026-11-01 Issue #100: `feat/100-session-start-active`에 세션 시작·활성 조회, V8 세션·멱등성 저장과 V9 소유권 제약을 구현했다. 사용자 Swagger 확인, H2 빌드·Checkstyle, 별도 PostgreSQL 닉네임 동시성 테스트와 Flyway V1~V9 적용을 확인했다. 실제 Desktop·Extension 통합은 별도다. 상세는 `features/session-start-active-REPORT.md`를 따른다.
- 2026-10-28 Issue #87: `feat/87-goal-create-read`에서 수동 목표 저장·본인 상세 조회를 구현 중이다. AI 명확화 이력 검증은 선행 기능이 없어 미완료이며, 상세 검증 현황은 `features/goal-create-read-REPORT.md`를 따른다.

- Issue #58, feat/#58-extension-pairing, 최초 기준 origin/dev b293bf1에서 구현하고 최신 dev 6c93515를 통합했다. server/만 수정했고 PR은 아직 생성하지 않았다.
- Issue #83: 닉네임 유일 제약 오류 변환, 동의·집중 설정 저장 잠금, 고정 닉네임 테스트를 수정했다. 사용자 결정으로 최신 동의 출처를 저장한다. PostgreSQL 동시 시작 테스트는 통과했지만 닉네임 사전 검사 두 건이 겹쳤는지는 확인하지 못했다. 상세는 `features/user-configuration-review-REPORT.md`를 따른다.
- Issue #38 사용자 설정 API: 도메인 반복 교체 충돌과 닉네임 문자 검증을 수정하고 계정 격리 테스트를 보강했다. 실행 중인 PostgreSQL에서 Flyway V1~V3 성공 기록과 Docker 서버 8개 API의 무인증 401을 확인했다. 최신 로컬 변경의 실계정 HTTP 재검증과 Notion 오류·권한 상세 대조가 남아 있다. 상세는 `features/user-configuration-REPORT.md`를 따른다.
- 코드 발급·공개 Extension 연결·코드 취소, 설치별3회 실패/3분 잠금·재연결·소유권 제약을 구현했다.
- Notion API·인증 정책·공통 오류·ERD에 사용자 승인 계약 반영. 결정030 및 extension-pairing-PLAN.md가 현재 기준이다.
- 최신 dev 통합 후 build/Checkstyle·H2 JUnit87·PostgreSQL 연결16/사용자 설정7·V1~V5 통과. PostgreSQL 닉네임 동시 사전 검사의 정확한 겹침은 미계측이다. 실제 Frontend UI 통합은 별도다.
- 전달 사항은 features/extension-pairing-frontend-handoff.md. 닉네임·프로필은 팀원 작업이며 #86에 연결 해제·기기 조회가 구현됐다. readiness는 후속 #85 브랜치에서 구현됐다.
- 선행 Swagger PR #81은 dev b293bf1에 병합됐고 실제 Google Swagger exchange→me→refresh→logout→401도 완료했다. Issue #79 종료는 별도 사용자 승인 전이다.
- #59/PR #60도 이미 병합·종료됐다. 아래의 병합 전/실계정 미완료 문구는 당시 이력이며 현재 상태를 뜻하지 않는다.

## 현재 상태

### 완료

- Spring Boot 4.1.1 / Java 25 / Gradle 기본 프로젝트
- PostgreSQL 17과 Backend를 함께 실행하는 Docker Compose 구성
- local·docker 프로필과 환경 변수 예제
- Flyway migration 위치와 작성 규칙
- 2026-10-12 정본 엔드포인트 42개를 로컬 목록과 대조했다. 현재 세부 계약의 누락·충돌은 `docs/NOTION_SYNC_AUDIT.md`에서 추적하며, 전체 명세가 최종 확정됐다는 의미는 아니다.
- 로컬 API 계약과 Backend 불변 규칙 최신화
- 분석 제외 도메인, 세션별 개입 정책 버전, 집중 달력, 학습 정리 저장 계약 반영
- Issue #25: 15분 Access JWT 발급·서명/클레임 검증 서비스와 환경 변수 설정
- Issue #27: Backend PR용 GitHub Actions CI와 AI 리뷰 가이드

### 최근 구현

- Issue #30: 공통 API 성공·오류 응답, requestId, Controller 예외 처리 구현 ([PR #31](https://github.com/What-a-move/FocusOn/pull/31))
- Issue #32: 인증 5개 테이블의 Flyway V1·소유 관계 보강 V2와 Entity·Repository를 구현했다. PostgreSQL 17.11에서 migration 적용·Hibernate 스키마 검증·소유권 FK를 확인했고, 빌드·QA·CodeRabbit 리뷰를 마쳤다. [PR #35](https://github.com/What-a-move/FocusOn/pull/35)는 2026-10-22 `dev`에 병합됐고 Issue #32도 종료됐다.
- 2026-10-24 Frontend 공유·최종 정정에 맞춰 동의·Extension 연결·개입 v1·시간대·리포트 계약을 로컬 문서에 반영했다. 현재 미구현 API의 완료를 뜻하지 않는다. Notion 내 이전 AI 정책과 일간 배열 항목 누락, pairing 실패 시도 문맥 등 남은 검토는 `docs/NOTION_SYNC_AUDIT.md`에 기록했다.

### 인증 구현 현황 (아래 항목은 당시 이력)

- Issue #49 / PR #51은 2026-10-26 dev에 병합·종료됐다. Google 교환·auth/me·요청 인증·초기 토큰 발급·azp 검증을 포함한다.
- Issue #59는 `feat/#59-auth-lifecycle`에서 refresh·rotation·reuse 감지·Desktop logout을 구현했다. 아직 dev 병합 전이다.
- refresh 성공 때 새 token과 family 만료를 현재부터 30일로 함께 연장한다(사용자 확정). 사용자→family 잠금과 transaction 결과 분리로 재사용 폐기를 commit한 뒤 401을 반환한다.
- logout은 현재 Desktop과 직접 연결된 같은 사용자 Extension만 폐기하고 다른 Desktop은 유지한다. Extension 자체 unlink는 #58 후속 API 단위 작업이다.
- RequestAuthenticationService와 refresh는 TokenFamilyGuard의 동일 소유권·활성/만료·연결 Desktop 로그인 검사를 사용한다.
- #59 QA: 전체 55개 Backend 테스트·build·Checkstyle, PostgreSQL 25개 테스트와 V1/V2·validate, 실제 HTTP/Keychain 연동 23건, 기존 Desktop 인증 테스트 22개 통과. Google 실계정 성공 및 전체 Desktop 앱 빌드는 아래 제한과 QA 문서를 따른다.
- 관련 문서: `features/auth-lifecycle-{PLAN,REPORT,QA,code-review,ERROR}.md`.

### 다음 구현 범위

- #59 PR·CI·CodeRabbit 검토 후 병합과 종료 승인을 받는다.
- #58 Extension pairing은 기획 대기이며 코드 오입력 시도 문맥·취소 경계를 정본에서 해결한 뒤 구현한다.
- 기기 목록·선택 폐기, unlink는 별도 1~2개 API 단위 작업이다. #38 사용자·설정·목표 API는 타 담당 범위를 유지한다.

### 당시 미구현 기록 (현재 #86 상태는 상단 참고)

- 사용자·목표·세션 등 나머지 도메인 HTTP API. 인증 Entity·Repository와 #49 로그인 요청 인증은 구현돼 있다.
- 기기 관리·Extension 연결 API. refresh·logout 수명주기는 #59 브랜치에 구현됐으며 dev 병합 전이다.
- 목표·세션·분석·리포트 API
- 보관 기간 cleanup worker와 학습 정리 worker
- AI 서비스 연동
- 운영 배포 구성

## 기술 기준

- Java 25, Spring Boot 4.1.1, Gradle
- PostgreSQL 17, Flyway
- REST `/api/v1`
- Database와 애플리케이션 시각 기준 UTC

## 필수 조건

- Notion `FocusOn API 명세서`를 엔드포인트 계약의 원본으로 사용한다.
- 공통 오류와 세션 상태는 Notion 하위 정책을 따른다.
- Controller, Service, Repository 책임을 분리한다.
- 요청 DTO와 응답 DTO를 분리한다.
- 원본 화면·카메라 영상과 인증 정보를 저장·로그하지 않는다.
- 계약 변경은 Notion을 먼저 갱신하고 소비자 및 로컬 문서를 같은 작업에서 맞춘다.

## 참고

- `docs/API_CONTRACT.md`
- `docs/DATA_PRIVACY.md`
- `server/docs/DEVELOPMENT_RULES.md`
- `server/docs/DECISION_RECORD.md`
- `server/docs/rules/migration-convention.md`

## 로그인 최종 연동 재검증 (2026-10-26)

- 최신 dev 905c06c를 통합한 PR #60에서 Desktop logout 만료 401 오처리 P2를 수정했다. 실제 서버 오류 뒤 refresh와 logout을 한 번 재시도하며 성공/명시적 재로그인에서만 로컬 token을 정리한다.
- Backend 55개·PostgreSQL 25개·Desktop 전체 Electron 89개·Extension 22개 테스트 통과. 실제 Google 잘못된 code 거절과 HTTP/Keychain 만료 경쟁까지 33건 통과. 독립 재검토에서 기존 P2 해결·추가 P1/P2 없음.
- Desktop full build는 오래된 중복 SwiftBridging modulemap을 숨긴 임시 VFS QA 환경에서 통과했고 Extension full build도 통과했다. 시스템 파일이나 빌드 스크립트를 수정하지 않았다. 기본 Swift 환경의 관리자 복구와 Mac 잠금 해제 후 실제 UI·Google 계정 성공은 남아 있다.
- #59 병합·종료는 사용자 별도 승인 대기. 세부 실행 증거는 features/auth-lifecycle-QA.md를 따른다.

## CodeRabbit 재리뷰 수정 완료 (2026-10-26)

- 유효 Access Token으로 logout을 먼저 시도하고, 실제 만료에서만 refresh·한 번 재시도한다.
- POST refresh IP 한도는 본문 바인딩 전 Filter에서 한 번 집계한다. 잘못된 JSON·길이초과도 301번째에429, 정상 형식은300회까지처리·301번째429다.
- 잔여20초·refresh503·logout204 조건20회에서 성공0→20회, 불필요한refresh20→0회. Backend58·Desktop96·PostgreSQL28·실제HTTP/Keychain33건 회귀와 독립 리뷰를 통과했다. 수치는 통제된 기능 검증이며 운영성공률이 아니다.
- 최신 dev d03c2d2 통합·문서 충돌 해소, 로그인 결정026/공유타입결정025 분리. PR #60의 push·CI·리뷰 스레드 결과를 확인하며 merge·Issue종료는 별도 승인받는다.

- 2026-10-28 진행 중: #58 위에 #86 Extension 연결 해제와 #85 온보딩 준비 상태를 순차 브랜치로 개발했다. 두 기능은 dev 미병합이며 실제 앱 통합 QA와 기기 목록 기반 복구 경로 검증이 남았다. #85는 Desktop별 화면 권한/제외 단계 marker와 연결·필수 동의로 상태를 계산한다.

- PR172의 9d131e9 CodeRabbit 재리뷰 actionable5건 중4건과 테스트 제안4건을 보완했다. 구형 counter 유실은 전역 번호/새 세션 복구 계약을 유지한다. OSIV를 켠 실제HTTP 경합 회귀와 PostgreSQL 경계2종·거절4종을 검증했다. 최신 QA·리뷰 문서를 따른다.

## Issue #195 세션 조회 (2026-11-09)

- feat/195-session-queries에서 상세·목록 조회를 구현했다. 실계정 HTTP와 PostgreSQL 검증 결과는 features/session-queries-REPORT.md를 따른다. Notion 원문 상세 대조와 앱 통합은 미완료다.

## Issue #201 세션 결과 요약 (2026-11-09)

- feat/201-session-summary에서 종료 세션 요약과 실제 연장 통계를 구현했다. 실계정HTTP200·PostgreSQL27개 결과는 features/session-summary-REPORT.md를 따른다. 다음 리포트 범위는 일간/달력이며 학습 정리는 별도다. Notion 원문·실제Desktop QA는 미완료다.

## Issue #206 로컬 이벤트·학습 정리 조회 (2026-11-09)

- feat/206-session-events-learning: 권한유실2종 저장/자동정지/재전송 중복제거와 저장된학습정리5상태 조회를 구현했다. 실계정HTTP·PG34개·V19보존 검증은 features/session-events-learning-REPORT.md를 따른다. 생성자/AI/근거수집은 기존#29 선행작업이며 전체자동정리완료가 아니다. 실제앱/Notion원문 대조는 남았다.

## Issue #683 EC2 배포

- `main` 배포는 동일 SHA의 Backend·PostgreSQL 및 AI 테스트를 통과해야 SSH 단계로 진행한다. 전용 Git 참조에서 현재 main을 확인하고, 검사 이후 브랜치가 전진했다면 이 실행에서 배포하지 않는다.
