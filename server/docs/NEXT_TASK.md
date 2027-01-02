# Backend 다음 작업

## Issue #698 개입 정책 v3 연동 QA

- Desktop과 Extension에서 Chrome 창 제목 변경, 전경·보호 전환, 숏폼 탐색을 검증한다. 같은 `traceId`의 확정 판정과 실제 표시 receipt를 함께 본다.
- 기본값은 v3다(2027-01-02). 운영 환경변수에 `FOCUSON_INTERVENTION_POLICY_VERSION=v2`가 남아 있지 않은지 확인하고, 배포 뒤 새 세션의 `interventionPolicyVersion`이 `v3`인지 본다. v2 복구는 env를 `v2`로 두고 Backend 컨테이너를 재생성한다. 새 세션이 변경된 값을 사용한다.

## v0.1.2 Backend 정합성·실배포 안정화 (2026-12-20)

1. #684가 `dev`에 들어간 뒤 #674(`dev → main`)의 필수 승인과 CI를 확인한다. 운영 EC2는 `main`에서만 배포한다.
2. EC2 `server/.env`의 `FOCUSON_ENGLISH_GOALS_100_ENABLED`(코드 기본값은 이제 `true`, `.env`에 `false`가 남아 있으면 지운다)와 `focuson-ai` systemd의 `--http h11`을 확인한다.
3. `FOCUSON_MINIMUM_APP_VERSION`은 비워 둔 채 배포하고, Desktop 426 처리 핫픽스 배포 뒤 팀이 정한 값을 넣는다.
4. 별도 Issue로 논의할 것:
   - 재동의 정책(`consentVersion` 강제 여부·오류 코드).
   - 목표가 참조 중인 목표 질문 세션(FK)의 24h 이후 정리(목표 참조 null 처리 마이그레이션 필요).
   - 세션 정리 사유 분리(`DEVICE_REVOKED`·`ACCOUNT_DELETED`, 현재 `HEARTBEAT_TIMEOUT`).
   - `GET /observation-context`·`GET /interventions`의 사용자·세션 `FOR UPDATE` 제거와 60/min 조회 버킷 분리(쓰기 경로와 잠금 순서를 공유해 이번엔 유지).
   - `learning_sessions.updated_at` 부재로 24h 기준을 마지막 활동 시각으로 계산한다. 정확한 기준이 필요하면 컬럼 추가.
   - `GET /sessions` 목록의 세션별 `session_goals` 조회(최대 100회)를 일괄 조회로 바꾸기.
   - DB 백업 35일 만료가 배포 성공 시에만 돈다. 배포와 별개로 도는 EC2 cron·systemd timer 정리가 필요하다(PR #682 리뷰).
   - 영어 100자 목표 기본 허용 전, 실행 중인 AI 버전이 긴 목표를 받는지 배포 절차에서 확인하기(PR #682 리뷰).

## Issue #671 동의 문서 배포 검증

- #672를 포함한 `dev` Backend 배포와 Desktop v0.1.1 게시를 확인했다. 배포 환경에서 인증된 `GET /api/v1/users/me/consents`가 `currentVersion: 2026-12-19`를 반환하는지 확인한다.

## #604 분석 완료 로그

- 적용 이후 분석 요청의 `traceId`로 `ai.call.ok/fail`과 `store.write.ok`를 대조한다.

## Issue #596 목표 문구 길이 정렬

- V44는 배포됐고 #682가 `FOCUSON_ENGLISH_GOALS_100_ENABLED` 코드 기본값을 `true`로 바꿨다. EC2의 실제 값을 확인하고, 영어 41~100자 목표의 생성·세션 시작·화면 분석을 Desktop과 실제 AI에서 확인한다.

## Issue #545 Desktop 시안용 응답 필드 (2026-12-07)

- 배포 뒤 FE에 알린다. 앱이 세 필드를 읽는 변경은 FE 범위다. 문서 오너: Notion API 명세에 필드 반영.

## Issue #479 동의 버전 (2026-12-06)

- Desktop #524와 같은 날 배포한다. 기존 사용자의 재동의 요구(서버 온보딩 판정 또는 앱 실행 시 비교)는 팀 결정 뒤 별도 이슈로 진행한다. TypeSafe·Anthropic 보관 일수 확인은 문서 담당이 처리방침에 반영한다.

## Issue #528 배포용 전환 (2026-12-06)

- 배포 뒤 EC2에서 `demo_login_tickets` 삭제(V43)와 사용자 IP 구분을 확인한다. 시연 계정(userId 5)과 기록 삭제, 동의 버전 변경(#479)은 따로 진행한다.

## Issue #478 할 일 종류별 집중률 (2026-11-30)

- 배포 후 Desktop 누적 패턴에서 종류별 막대를 확인한다. 분류가 어색한 할 일은 단어 규칙에 더한다. 문서 오너: Notion 패턴 응답 반영.

## Issue #477 목표 도달 뒤 대기 구간 (2026-11-30)

- Desktop: `projectTimeline`에서 `waitingIntervals`를 일시정지처럼 제외한다. 배포 뒤 연장한 회차로 리포트 합계와 흐름 위치를 확인한다.
- 다음 마이그레이션은 V42부터.

## Issue #495 요청 한도 상향 (2026-11-30)

- 배포 후 설정 연속 저장과 탭 전환에서 429가 없는지 접속 로그로 확인한다. 문서 오너: Notion 요청 한도 표 반영.

## Issue #487 포키 알림 시간 (2026-11-30)

- 배포 뒤 FE #486 빌드로 실계정에서 적극 모드 알림 시간을 잰다. 문서 오너: Notion 알림 명세에 시간 기준 반영.

## Issue #437 연결 코드 남은 초 (2026-11-30)

- Desktop: 요청 시작 시점의 단조 시계 + `expiresInSeconds`로 만료 표시(응답 지연만큼 보수적). 문서 오너: Notion 연결 코드 발급 응답에 필드 추가.

## Issue #420 누적 패턴 API (2026-11-29)

- Desktop #409와 실계정 QA. 할 일 종류 분류(`goalTypes`)와 `reminder`는 기준이 정해지면 별도 Issue로 진행한다.
- 문서 오너: Notion API 명세에 patterns 응답 반영.

## Issue #421 관측 맥락 Chrome 보호 상태 (2026-11-29)

- (해결) Chrome 내부 페이지·사이트 권한 없음은 Extension이 `PRIVACY_BLOCKED`로 보낸다(#470·#476). 서버 값 추가는 필요 없다.
- Desktop #399: 실제 Chrome 전경에서 말풍선 표시·제거 QA.

## Issue #419 리포트 보조 필드 (2026-11-29)

- Desktop #401·#411: `contentSource`로 브라우저/다른 앱 구분, 일간 분석 안 됨 시간, 노트 목록 "외 N개" 표시 확인.
- #424 머지 뒤 이 PR을 `dev`로 다시 맞춘다.

## Issue #418 회차 요약 포키 반응 이력 (2026-11-29)

- Desktop: #450의 30초 이하 기준으로 `returnedPromptly` 집계가 표시되는지 확인한다. 문서 오너는 Notion 리포트·API 명세에 적용 기준을 반영한다.
- #423(#417) 머지 뒤 이 PR을 `dev`로 다시 맞춘다.

## Issue #417 회차 요약 판정별 시간·흐름 (2026-11-29)

- Desktop #401·#403·#407: 실제 회차로 판정별 시간 합과 흐름 구간을 확인한다.
- 문서 오너: Notion 세션 요약 명세에 `activityTimeline`·`goalFocusTimes` 추가.
- Desktop은 `EXCLUDED`를 타임라인 파서와 범례에 추가하고 분석 안 됨의 잔여 시간에서 `excludedDurationMs`를 뺀다. 배포 전에 기존 타임라인과 새 값의 호환을 확인한다.

## Issue #416 학습 정리 AI 계약 맞춤 (2026-11-29)

- 팀 결정에 맞춰 학습 근거에는 `concept`만 보낸다. AI #414의 선택 `observation` 지원이 배포된 환경부터 이 변경을 적용한다.
- 테스트 서버에서 서로 다른 유효 근거 0~1개는 `INSUFFICIENT_DATA`, 2개 이상으로 생성에 성공하면 `READY`인지 확인한다.

## Issue #449 학습 정리 제출 전 필수 동의

- #439의 개념 전용 요청과 통합한 뒤 실제 AI 배포 경로에서 생성과 철회 동작을 검증한다.

## Issue #389 세션 데이터 1년 보관 정리 (2026-11-28)

- 배포 뒤 첫 실행 로그에 `session-retention` 실패가 없는지 확인한다.
- (#430에서 해결) 로컬 PostgreSQL `TokenLifecycleApiTests` 실패는 테스트 fixture 문제였다.
- 다음 마이그레이션은 V40부터.

## Issue #383 학습 메신저 보호와 이탈 집계

- Desktop·Extension 담당자는 메신저 화면을 로컬에서 먼저 차단하고 `guardStatus: MESSENGER`, `metadata.messengerId`와 기존 관측 번호·전경 참조만 전송하도록 연결한다. shared-types에는 해당 요청만 추가한다.
- 테스트 배포에서 두 앱의 메신저 관측에 원문·제목이 실리지 않는지, 선택값에 따라 집계가 달라지는지 확인한다. [기획서](features/learning-messenger-analysis-PLAN.md).

## 2026-11-28 #384 학습 근거 저장의 동의 확인

- #384 뒤 종료 후 30초 근거 수용과 철회 전 근거·노트 처리는 팀 합의에 맞춘다. 생성 전 동의 재확인은 학습 정리 담당과 연결한다.

## Issue #381 딴짓 종류 (2026-11-28)

- Desktop: 세션 리포트 "딴짓 종류 비율"을 `offTaskCategory`로 계산하고, 동의 상세 v1.1 "딴짓 종류 저장" 문장을 반영한다.
- 학습 메신저 시간의 판정은 #383에서 연결한다.
- 다음 마이그레이션은 V38부터.

## Issue #379 학습 정리 근거 저장 (2026-11-28)

- 실연동 QA: Desktop·Extension 분석 → 근거 저장 → 세션 종료 → 학습 정리 READY까지 같은 traceId로 확인(AI `reviewEvidence` 배포 필요).
- 팀 확정: 종료 뒤 완료된 분석의 노트 전용 30초 경로 여부, 동의 철회 시 저장된 근거 삭제 범위.

## Issue #374 리포트 진행 요약 (2026-11-27)

- Desktop: 홈·메뉴바·위젯에서 `GET /reports/progress`를 쓰고, 진행 중 세션 시간은 화면에서 더한다.
- 문서 오너: `dailyTotals` 항목 형식(`{date, totalActiveMs}`) 확인.
- 다음 마이그레이션은 V37부터.

## Issue #373 집중 설정 새 필드 (2026-11-27)

- Desktop: 설정·온보딩에서 새 필드를 보내고, 회고 표시는 `retrospectiveEnabled`를 따른다.
- 다음 마이그레이션은 V36부터.

## #364 화면 분석의 학습 정리 근거 수신

- 로컬 Backend에 AI 주소·키 설정은 있으나 해당 주소의 `/health`와 `/openapi.json`에서 HTTP 응답을 받지 못했다. AI 서비스에 접근할 수 있는 배포 호스트에서 빌드 버전과 준비 상태를 확인한 뒤 Desktop·Extension 분석을 같은 traceId로 연결해 점검한다.
- 저장 담당 인계. 팀이 동의 문구 버전·철회 처리·저장 마감을 확정한 뒤 완료 트랜잭션에서 검증한 근거만 저장에 연결한다. 종료 직전 접수한 분석은 종료 후 30초 이내 검증·저장 가능한 노트 전용 경로를 설계한다. 저장과 생성 직전에 동의를 재확인한다. [기획서](features/analysis-review-evidence-PLAN.md).

## Issue #318 세션 끝 회고 (2026-11-26)

- Desktop: 세션 끝 화면에서 `PUT /sessions/{id}/retrospective`를 쓴다. 개인정보 안내 문구를 먼저 넣는다.
- 머지 순서: #317(V33) 뒤. 다음 마이그레이션은 V35부터.

## Issue #317 세션 일시정지 구간 (2026-11-26)

- Desktop: 집중 리포트 가로축 계산에 `GET /sessions/{id}/pauses`를 쓴다(열린 마지막 구간은 종료 시각까지로 본다).
- 후속: 세션 데이터 보관 기간(1년) 정리 작업. 다음 마이그레이션은 V34부터.

## Issue #320 세션 중 할 일 교체 (2026-11-25)

- Desktop: 할 일이 3개일 때 교체할 할 일을 골라 `replaceGoalId`와 함께 보낸다. 409 `SESSION_VERSION_CONFLICT`면 활성 세션을 다시 읽는다.
- 문서 오너: Notion API 명세의 세션 할 일 추가 항목에 `replaceGoalId` 반영.

## Issue #314 목표 범위 수정·다시 만들기 (2026-11-24)

- Desktop: 범위 항목 빼기·추가는 PATCH `goalProfile`, 「다시 만들기」는 `POST /goals/{id}/profile`. 503·504면 기존 범위를 그대로 보여 준다.
- 후속 후보: Goal AI 요청 전체 마감(본문 지연 포함) 보강.

## #342 v2 이탈 비율 알림

- Notion 정본의 분모·발동 비율·최소 유효 관측 시간과 기존 v2 세션 적용 시점을 확인한다. 확인 전 서버 설정은 기본값 0으로 둔다.
- 운영 기준 확정 뒤 `server/.env`에서 두 값을 설정한다. Compose가 Backend 컨테이너에 전달한다.
- 실앱에서는 기준에 도달하는 사례, 15초 미만 전환, 발송 receipt 이후 cooldown을 확인한다. [검증 결과](features/off-task-ratio-REPORT.md).

## #347 할 일 변경 후 개입 근거 검증

- 백엔드 변경을 검증한 뒤 승인받아 dev 대상 PR을 제출한다. 실제 앱에서 할 일 추가·교체 후 알림 표시와 receipt 연결을 별도로 확인한다.

## #350 재분석 직전 FAR 시간 보존

- #350의 실제 앱 검증에서는 Desktop 재분석이 반복돼도 확정 FAR 10분에 세션당 한 번 제안하는지 확인한다. Chrome에서 같은 제목의 페이지로 이동하는 시점을 정확히 반영하려면 Extension의 전환 신호 연동이 필요하다.

## #354 Extension 응답 추적 ID

- 실제 Chrome Extension에서 `response.headers.get("X-Trace-Id")`로 받은 값과 서버 로그를 대조한다.

## DR-030 목표 프로필·세션 할 일 연동 (2026-11-24)

- 배포 시 기존·확장 요청을 지원하는 AI를 먼저 올린 뒤 Backend V30~V32를 적용한다.
- 실제 macOS에서 여러 할 일로 시작해 메타데이터 보충 수집, 할 일 매칭, 포키 제안에서 목표 추가까지 확인한다.

## Issue #313 할 일 목록 (2026-11-23)

- 문서 오너: `GET /goals` 응답 형식(`items`·`nextCursor`, 최신순) 확인.
- Desktop: 할 일 목록 화면에서 `GET /goals?todoStatus=OPEN`과 PATCH `todoStatus`를 쓴다.
- 머지 순서: #319(V28) 뒤. 다음 마이그레이션은 V30부터.

## Issue #319 화면 판정 matchStatus (2026-11-23)

- AI: 내부 판정 응답에 `matchStatus`를 넣어 배포한다. 배포 전에는 서버가 null로 둔다.
- 문서 오너: ERD 8.1의 `match_status`는 V26이 아니라 V28로 적는다.
- 후속: `GOAL_ADD_PROMPT`(RELATED + FAR 10분)·할 일별 시간(MATCHED만)은 할 일 여러 개 판정 Issue에서 진행한다.
- 다음 마이그레이션은 V29부터.

## Issue #301 휴식 제안 생성 (2026-11-21)

- 문서 오너: Notion API 명세 개입 항목에 `breakEvidence` 반영, 설계서 8.1 "이탈 1회" 정의 확인.
- Desktop: 휴식 제안 문구에 `breakEvidence`(최근 N분 동안 M회)를 쓴다.
- 다음 마이그레이션은 V28부터.

## Issue #300 NOT_OFF_TASK (2026-11-21)

- Notion API 명세 acknowledgements에 `NOT_OFF_TASK` 반영 완료(재설계 1차 정리, DR-024~030).
- Desktop: 포키 알림에 「이것도 공부야」 버튼을 달고 `action: NOT_OFF_TASK`를 보낸다.
- 다음 마이그레이션은 V27부터.

## #311 화면 분석 기록 보관 기간 정리 (2026-11-23)

- 로컬 구현과 독립 리뷰를 완료했다. PR 제출 후 기존 PostgreSQL CI의 `AnalysisApiTests`에서 보관 경계와 개입 참조 정리 결과를 확인한다.

## Issue #299 삭제 계정 학습 기록 정리 (2026-11-21)

- 후속 Issue 후보: 기기·token family·Refresh Token·연결 코드의 폐기·만료 후 30일 정리(DATA_PRIVACY).
- 사용자·세션을 참조하는 새 테이블을 만들 때 `DeletedAccountPurge.DELETES`에도 추가한다.

## Issue #298 목표 세분화 저장 (2026-11-21)

- 머지 순서: #296 → #297(V24) → #298(V25).
- 다음: API 계약에 판정 요청 `goalProfile` 추가가 합의되면 `AnalysisAiClient`가 세션의 `session_goals` 사본(세분화)을 함께 보낸다(판정 AI 항목별 비교와 같이 진행).
- 팀 결정 대기: 사용자 노출 여부, 직접 입력 목표의 세분화 생성 여부, 다중 목표(할 일 최대 3개) 세션 시작 API 계약.

## Issue #297 개입 근거 판정 id (2026-11-21)

- 머지 순서: #296 → #297. 다음 마이그레이션은 V25부터.
- 후속 #300: API 계약에 NOT_OFF_TASK가 반영되면 이 id로 오판 신고를 연결한다.

## Issue #296 판단 보류 구간 멈춤 (2026-11-21)

- 문서 오너: Notion API 계약의 개입 정책 설명에 v2(판단 보류는 구간을 멈춤)를 반영한다.
- 실제 왕복(Desktop→서버→AI→알림)에서 보류가 섞인 딴짓 시나리오를 기준선에 넣어 확인한다.

## #309 토큰 패밀리 보관 기간 정리 (2026-11-23)

- 보관 기간 정리를 로컬에 구현했다. PR 후 PostgreSQL CI에서 경계·회전 체인 삭제·최근 재사용 이력 보존 결과를 확인한다.
- 분석 이력의 보관 기간 정리는 #297의 개입 근거 참조와 삭제 정책을 함께 검토한다.

## Issue #290 계정 삭제 API (2026-11-19)

- Desktop: 설정의 계정 삭제 버튼에서 확인 후 호출하고, 204면 token을 지우고 로그인 화면으로 보낸다.
- Backend 후속: 삭제 계정의 학습 기록 30일 이내 삭제·익명화 작업(새 Issue). 문서 오너: Notion API 명세서에 계정 삭제 행 추가.
- 테스트 후속: `TokenLifecycleApiTests`의 Extension 도우미가 한 사용자에 Extension 2개를 만들어 PostgreSQL의 단일 활성 Extension 제약에 걸린다(H2·CI 영향 없음).

## Issue #289 학습 노트 목록 API (2026-11-19)

- Desktop: 사이드바 학습 노트에서 호출하고 `nextCursor`를 그대로 `cursor`로 보낸다. 목록에는 `nextStartPrompt`가 없으니 회차 상세에서 단건 조회를 쓴다.
- 실제 READY 데이터는 #288(정리 생성) 이후에 생긴다.

## Issue #288 학습 정리 생성 파이프라인 (2026-11-19)

- AI 담당: `POST /internal/v1/learning-summaries` 구현. 서버 제안 형식은 파이프라인 기획서에 있다. 분석 응답 형식은 AI PR #362에 병합됐다.
- Backend 저장 담당: 동의와 마감 계약 확정 뒤 `learning_review_evidences`를 연결하고 실제 READY까지 확인한다.
- Desktop: 종료 직후 learning-summary가 404 대신 QUEUED→GENERATING→최종 상태로 온다. 5초 간격 조회 후 최종 상태에서 멈춘다.

## #182 분석 요청 추적 연동

- Desktop에서 보낸 `X-Trace-Id`를 Backend가 AI 분석 호출로 전달한다. 실제 앱과 AI 서버가 연결되면 같은 ID로 모듈별 로그를 이어서 검증한다.
- AI 담당 인계. Backend의 `ai.call.start`까지 사용한 `X-Trace-Id`가 AI 호출 헤더로 전달된다. AI 분석 라우트에서 같은 헤더를 읽어 정본 규칙에 따른 수신·응답 로그에 넣어야 양쪽 로그에서 같은 호출을 찾을 수 있다. 모델 입력·응답 전문과 인증 헤더는 기록 대상에서 제외한다.

## Issue #274 기기 해제 API (2026-11-18)

- Desktop: 로그인된 Desktop의 기기 관리 화면에서 호출한다. 다른 기기를 해제했으면 `GET /devices`를 다시 부르고, 404면 목록을 다시 조회한다.
- Desktop: 자기 자신을 해제했으면 `GET /devices`를 부르지 않는다(Bearer가 이미 무효). 저장된 token을 지우고 바로 로그인 화면으로 보낸다.
- Desktop: 3대 한도(`AUTH_DEVICE_LIMIT_EXCEEDED`)에 걸린 새 설치는 로그인 전이라 이 API를 부를 수 없다. 이미 로그인된 다른 Desktop에서 해제한 뒤 새 설치에서 다시 로그인하도록 안내한다.
- Desktop: `401 AUTH_ACCESS_TOKEN_EXPIRED`면 `POST /auth/refresh` 뒤 한 번 재시도하고, `AUTH_RELOGIN_REQUIRED`면 재로그인한다.
- 해제된 Desktop에서 진행 중이던 세션은 바로 끝나지 않고 heartbeat 중단 180초 뒤 `ABANDONED`가 된다. 즉시 종료가 필요하면 별도 Issue로 다룬다.
- 실제 Desktop 화면 연동 QA는 아직이다.

## Issue #272 세션 분석 이력 조회

- `feat/272-server-analysis-history`에서 백엔드 조회를 구현했다. Notion 정본과 예외 처리는 [기획서](features/analysis-history-PLAN.md)를 참고한다.
- Desktop 사용 시 호출과 표시를 검증한다. 원격 검사와 병합 상태는 연결된 [Issue #272](https://github.com/What-a-move/FocusOn/issues/272)에서 확인한다.

## Issue #265 목표 다듬기 AI 호출 인증 헤더 (2026-11-16)

- AI팀: 목표 다듬기 AI(`/internal/v1/goals/clarify`)에 같은 `FOCUSON_AI_API_KEY` 키 검사를 켜야 한다. 서버 배포와 같은 시점에 맞춘다.
- 실제 AI 서비스로 키 포함 호출 확인은 후속이다(현재는 로컬 stub으로만 전송 형식을 확인함).

## Issue #261 heartbeat 응답 version (2026-11-13)

- Desktop: 응답의 `version`을 바로 쓰고 PR #260의 `GET /sessions/{id}` 재조회 임시 처리를 제거한다.
- 문서 오너: Notion API 명세서 DB의 heartbeat 응답에 `version`을 추가한다.

## Issue #250 활성 세션 조회 서버 시각 필드 (2026-11-13)

- Extension: `RUNNING`일 때 `accumulatedActiveMs + (serverNow - accumulatedAt)`부터 센다. `accumulatedAt`이 null이면 증가시키지 않는다.
- 문서 오너: Notion API 명세서 DB의 `GET /api/v1/sessions/active` 응답에 두 필드를 추가한다.

## Issue #233 compose에 목표 AI 주소 전달 (2026-11-13)

- 다음: 실제 AI 서비스로 `/goals/clarify`를 확인한다(컨테이너→호스트 stub 연결은 확인했다. docker에서는 `http://host.docker.internal:8000`을 쓴다. compose의 `extra_hosts`가 호스트 게이트웨이에 연결하며 `127.0.0.1`은 컨테이너 자신이다).
- AI 담당: TypeSafe 키 401(인증 실패) 해결. 해결 전까지 앱은 "입력한 그대로 시작"으로 넘어간다.

## Issue #208 일간·달력 리포트 재개 (2026-11-10)

- 최신 dev b3d680d(#207/V20)에서 feat/208-daily-calendar-reports를 생성했다. 사용자 승인 기준 Desktop 전용·월 전체 날짜/0채움·일간 시작시각/ID 내림차순으로 두 GET을 구현했다. Notion 두 정본은404이며 로컬 계약/소비자 파서 기준 진행을 별도로 승인받았다.
- 고정 studyDate·ENDED/ABANDONED·검증 누적시간·목표 스냅샷을 재사용한다. 새 AI 호출이나 세션 명령 변경은 없다. V21은 사용자/학습일 조회 인덱스만 추가한다.
- 상세는 features/daily-calendar-reports-PLAN.md 및 QA/REPORT를 따른다. 전체 build/Checkstyle 검증 및 PostgreSQL 업그레이드 보존 결과는 해당 문서에 기록한다.
- 다음: 별도 컨텍스트 리뷰, 실제 Desktop QA와 Notion 접근 복구 후 정본 대조. 이 대화는 sub-agent 사용 금지 조건이 있어 별도 에이전트 리뷰를 수행하지 않았다. PR 생성·병합·이슈 종료는 별도 승인이다. 사용자 IDE 변경과 기존 stash·5432·8080은 보존했다.


## 이전 기록: #163 세션 종료 — dev 병합 전 검증 (2026-11-10)

- 로컬에서 dev 통합·충돌 해소·종료 API 보강·테스트(H2 329개, 격리 PostgreSQL 194개 실패0)를 마쳤다. push·Draft 해제·머지는 사용자 승인 뒤 진행한다.
- 남은 일: (1) Frontend가 `end()`에 `accumulatedActiveMs` 본문을 보내도록 반영(`session-end-frontend-handoff.md`) (2) push 뒤 원격 CI·독립 리뷰 (3) 실제 Desktop 종료 QA(현재 Desktop 테스트 불가) (4) 종료 후 summary·일간/달력(#208)·학습 정리(#29) 연결 확인.

## 이전 기록: #163 세션 종료 P1 수정 (2026-11-05)

- P1 수정으로 최종 누적값 필수 본문·구간 검증·원자 저장을 구현했다. H2 전체151/실패0/skip4, 분리 PostgreSQL24/실패0.
- PR #164 Draft에 P1 수정 반영. 최종값 본문 계약의 Frontend 반영, 원격 CI·재리뷰·실제 Desktop QA를 확인한다. 병합은 사용자 승인에 따른다.
- 후속 우선순위: heartbeat 및 상세 조회→local-events→분석·알림→summary·리포트. 종료 최종값 유실은 필수 본문으로 해결했으며 생존·진행 상태 동기화에는 heartbeat가 필요하다.
- #151 CORS·확장 1개 정책은 팀원 범위로 중복 구현하지 않는다. #116 로깅은 PR #162 병합·이슈 종료 완료다.

## 이전 작업 — PR #207 코드리뷰 피드백 반영 (2026-11-10, 병합 완료)

- 로컬 변경은 커밋까지만 했다. push와 PR 댓글·리뷰 resolve는 사용자 승인 뒤 진행한다.
- 다음: push 뒤 원격 CI(PostgreSQL job 포함)와 CodeRabbit/Codex 재리뷰 결과를 확인한다. 로컬 통과를 원격 결과로 취급하지 않는다.
- Notion 공통 Error Code 정책에 `SESSION_LOCAL_EVENT_LIMIT_EXCEEDED`(409, retryable=false)를 먼저 추가해야 한다. 정본 수정은 PM 확인이 필요하다.
- Desktop·Extension 담당: 한도 오류를 재시도하지 말고, 재시도 시 최초 `occurredAt`을 유지한다. Extension 사이트 권한 유실은 `REQUIRED_PERMISSION` 안내를 쓴다. 실제 권한 철회 QA는 미완료다.
- 개발 DB 5432·8080·`.idea`·로컬 `.gitignore` 변경은 보존한다.

## 이전 작업 — PR #205 코드리뷰 피드백 반영 (2026-11-09, 병합 완료)

- PR은 이미 생성·push했다. 생성 승인을 다시 요청하지 않는다. PR205 병합은 사용자 승인을 받았다. 추가2건 보완/독립 리뷰/로컬282개·격리PG155개 검증을 마쳤고 최종 원격CI 후 병합한다. Issue #182 종료는 별도다.
- 기준7ab8f6e의 Backend CI2개는 SUCCESS이고 CodeRabbit 리뷰가 완료돼 actionable9건·테스트 제안1건을 받았다. 후속 보완 로컬 검증은 전체279개 실패0·생략14 및 격리PG152개 전부 통과다. 최종 수정분 자동 재리뷰가 완료됐다는 뜻은 아니다.
- 코드 보완: context 범위 policyCurrent, ordinary pending 후보 보존/표시 동결, 동의 철회 즉시 구간 종료, cooldown 후보 표시 차단·관측 receivedAt 검증, heartbeat connection cleanup 이후 평가. 관련 회귀·독립 리뷰·최종 build/격리PG를 통과했다. 다음은 같은 PR에 push하고 최종 커밋의 원격CI/자동 재리뷰 상태 확인이다.
- 문서 보완: AI0.6은 #190으로 dev 병합 완료. context/receipt 서버 구현과 Notion 동기화도 완료다. 남은 것은 Desktop/Extension/shared-types 소비자 연결·실표시 QA이며 실제 AI 연결은 사용자 지시로 보류했다.
- summary GET은 #201/PR #202에서 이미 구현됐으므로 중복 개발하지 않는다. 리포트 분석/개입 집계·학습 정리 등 후속은 기존 이슈/담당부터 확인한다.
- 검증 후 같은 PR에 push하고 실제 결과/미확인 범위를 기록한다. 개발5432/8080·IDE staged/Claude outputs/stash는 보존한다.

## 아래는 과거 진행 기록 — 현재 작업 지시로 재개하지 않음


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


## 학교 모델 연결 확인 후 진행 (2026-11-09)

- 학교 모델 IP 100.116.183.94를 받았으나 HTTPS443/HTTP11434 연결 시간 초과, 현재 경로 en0. 사용자가 11434 포트를 확인했으며 Tailscale 연결 확인 중이다. 학교 모델/실제 AI 성공으로 기록하지 않는다.
- AI PR #190 최신 d703397의 candidate 기준은 0.6이다. 아래 0.75 인계 필요 문장은 이전 head 당시 기록이다. Backend AI 주소/키와 실제 실행 AI 서비스는 추가 확인이 필요하다.
- 합성 검사 도구/명시 실행 Java live 검사 준비. loopback14개 통과, Backend build·Checkstyle 239개 실패0·생략12(실제 AI2개 포함). 상세는 features/analysis-ai-live-qa.md.
- 새 공개 계약 검토안: features/intervention-policy-integration-contract.md. 전경 context/receipt·lease·수신 기준 cooldown은 승인 전이며 구현하지 않았다. 기존 production 생성 보류는 유지한다.


## 최신 confidence 기준 변경 (2026-11-09)

- 사용자 최신 승인으로 0.75 → 0.6. 서버 numeric confidence/경계 회귀 변경·전체 build/Checkstyle 통과(234개 실패0·생략10). 이전 0.75 결정은 대체됐다.
- 공통 API 문서·Backend 규칙·Notion AI 분석 계약 4.4/7을 0.6으로 동기화했다. AI PR #190은 아직 0.75여서 AI 담당 수정 필요. 정확한 수정안은 features/intervention-policy-handoff.md. 아직 외부 담당자에게 전송하지 않음.
- 기존 null 베타 예외·metadata 비누적·보호·실제 앱 연동 보류는 그대로다.


## 시연 준비 변경 확인 (2026-11-09)

- 최신 원격 dev 4e212de: Desktop 시연 모드 추가(#191/#193). #182 실제 QA는 FOCUSON_DEMO=1을 끈 일반 실행으로 한다. demo는 interventions GET을 가로채며 일부 종료/리포트를 합성한다.
- AI #154 구현 PR #190 OPEN, 아직 dev의 정식 경로는 RECEIVED. 로컬 server/.env AI 주소/키 비어 있음. 실제 AI 왕복 미검증.
- #164 OPEN/Draft/CONFLICTING. 팀원 rebase/QA/승인 필요, 직접 수정하지 않음. 자세한 인계는 features/intervention-policy-handoff.md.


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


## 최신 우선 작업 (2026-11-09 KST)

1. PR #172는 dev `fc340ff`에 병합 완료다. #171은 종료 승인 대기 OPEN이므로 재구현·재PR하지 않는다. 아래 병합 전 기록은 당시 이력이다.
2. `features/intervention-policy-PLAN.md`의 1차 화면 OFF_TASK Policy Engine + 개입 조회/확인 API 2개를 검토한다. 기존 Server Policy/개입 Issue·PR은 발견하지 못했으며 새 Issue 생성 승인을 먼저 받는다. 아직 새 Branch·구현은 없다.
3. 기기 간 현재 화면 선택·서버 기준 구간 시간·rolling 구간 포함·실제 표시/cooldown·ack 수명 경계를 정본과 함께 확정하고 최종 구현 승인을 받는다. 기존 heartbeat #167은 최소 정책 연결만 검토한다.
4. #154 실제 AI 판정, Frontend 영속 observationSequence·표시/ack 흐름은 담당자 인계와 실제 연동 QA로 확인한다. 다른 영역 코드를 직접 수정하지 않는다.
5. BREAK_SUGGESTION·카메라 개입, 분석 이력·local-events, summary/달력/일간, 학습 정리·cleanup은 후속 단위로 나누며 담당·기존 Issue를 각각 다시 확인한다. #163/PR164·#168 등 세션 명령은 팀원 범위를 유지한다.

## Issue #168 세션 연장 후속

- 최신 dev `8a5933f`와 충돌을 해결하고 연장 migration을 V16으로 조정했다. 기존 개발 DB 복제본에서 V15 상태를 재현한 뒤 V16 적용 및 주요 데이터 보존을 확인했다.
- 실제 Google 로그인과 연장 HTTP 및 PostgreSQL 동시 요청을 확인했다. 접근 가능한 Notion API 원본 대조와 Swagger UI·Desktop 통합 검증은 남았다.
- 상세 구현과 검증은 `features/session-extend-REPORT.md`를 따른다.

## 현재 작업: #171 분석 요청·결과 저장

- feat/171-analysis-runs에서 구현·격리 정적 리뷰와 QA를 수행했다. 최신 검증 수치·한계는 features/analysis-runs-QA.md, REPORT.md를 따른다. PR #172 생성·초기 CI2개 성공 후 리뷰 지적을 수정했다. 수정 커밋의 CI·재리뷰를 확인하며 병합·이슈 종료는 별도 승인 대상이다.
- AI #154가 dev에 반영되면 정식 내부 경로의 판정·서비스 키·같은 traceId·실제 Desktop/Extension 입력으로 통합 QA한다. 현재 수신 확인 응답은 UNCERTAIN/ANALYSIS_UNAVAILABLE로 처리된다.
- 다음 사용자 담당6번은 Policy Engine·개입 생성/조회·확인, 이후7번 summary/일간/달력이다. heartbeat에서 판정할 수 있도록 팀원 #167과 호출 경계를 맞춘다. metadata UNRELATED 시간 제외와 기기별 source 무관 findCurrent 조회를 재사용한다.
- #151의 PR170은 병합·CI 성공이나 실제 Chrome QA는 남았다. #163 Draft PR164와 #167~#169 세션 상태 명령은 다른 담당 범위다. 실제 테스트 없이 완료로 닫지 않는다.

- 관측 순서 계약: 사용자 위임으로 선택 observationSequence·V15·구형 판정 보류/보호 유지를 구현했다. 현재 조회는 findCurrent만 사용한다. Frontend가 전용 인계에 따라 전역 counter를 추가한 뒤 실제 앱에서 시계 역행/재시작/혼합 요청을 QA한다. 실제 AI 연결·최신 원격CI/재리뷰도 별도 확인한다.

## Google 로그인 시간 오차 (#177)

`fix/177-google-login-clock-skew`에 #167이 병합된 최신 dev를 통합하고 실계정 로그인·인증 사용자 조회를 확인했다. PR 후 원격 CI와 리뷰를 확인한다. 이전 401과 시각 오차의 인과관계는 미확정이다.

## Issue #167 이어서 확인 (2026-11-08)

- PR #178 리뷰 수정 커밋을 푸시하고 재리뷰·원격 CI를 확인한다. 시계 역행과 이전에 처리되지 않은 지연 신호는 순번 없이 완전히 구분할 수 없다.
- 최신 dev 통합 후 격리 PostgreSQL의 V1~V13 적용과 Heartbeat 테스트를 검증했다. 사용자 개발 DB의 이전 Heartbeat V11 이력은 백업·복제 검증 후 데이터 보존 방식으로 해결했다. 다른 DB는 별도로 확인해야 한다. 상세는 `features/session-heartbeat-REPORT.md`.

## 직전 작업: #151

- PR #170의 migration 잠금·POST preflight 지적과 외부 P2(만료된 최신 확장 보존)를 수정했다. 인증 가능 연결 우선 순위를 적용하고 실제 Flyway 업그레이드 회귀9종을 CI에 추가했다. V11 NOT VALID→V12 별도 검증, H2 전체137개 실패0/skip4. 최신 커밋의 원격 CI·재리뷰와 실제 Chrome QA를 확인한다. 병합·이슈 종료는 별도 승인한다.
- 실제 Chrome 권한 철회→서버 요청 전송→local-events 자동 멈춤은 팀원 5번 담당과 연동해 확인한다. CORS 허용만으로 host 권한 문제가 모두 해결됐다고 판단하지 않는다.
- 기존 다중 확장 정리 V11의 영향과 배포 CORS_ALLOWED_ORIGINS를 확인한다. 사용자 개발 DB에 즉시 적용하지 않는다.
- 이후 사용자 담당 6번 분석 요청·결과 저장/개입→7번 리포트 순서다. 세션 시작·heartbeat·종료 등 5번은 팀원 범위다.
- #86은 최신 dev 구현 확인 후 닫혔고 실제 앱 QA는 후속이다. #163은 Draft PR164에 보존한다.

## 과거 작업 기록 (2026-10-28, 현재 작업 아님)

- 2026-11-03 Issue #132: Swagger와 격리 PostgreSQL 동시 출발·기존 세션 데이터의 V10 적용 전후 보존 및 Backend 빌드·Checkstyle을 확인했다. Heartbeat 연계는 후속 작업이다. 상세는 `features/session-pause-resume-REPORT.md`를 따른다.

- 2026-11-02 Issue #97: 목표 수정·삭제 구현, 사용자 Swagger 테스트 및 PostgreSQL 동시 출발·실제 잠금 대기 테스트를 수행했다. Notion 정본의 PATCH 응답·재삭제 정책 대조가 남았다. 상세는 `features/goal-update-delete-REPORT.md`를 따른다.
- Issue #97 리뷰 대응의 사용자 Swagger 확인 및 PostgreSQL 잠금 회피 테스트를 완료했다. PR 리뷰에서 변경사항을 확인한다.
- 2026-11-01 Issue #100: 사용자 Swagger 확인과 Backend 빌드·Checkstyle, PostgreSQL 닉네임 동시성 테스트 및 V9 적용·소유권 제약 검증을 수행했다. 실제 Desktop·Extension 통합과 카메라 OS 권한 경계는 별도 확인한다. 세션 종료·Heartbeat는 후속 범위다. 상세는 `features/session-start-active-REPORT.md`를 따른다.
- 2026-10-28 Issue #87: 목표 생성·상세 조회를 구현 중이다. 사용자가 Swagger 테스트, Notion 경로·메서드 일치 및 `goals` 테이블 생성을 확인했다. AI 명확화 세션 검증은 해당 기능이 준비된 뒤 연동해야 한다. 기존 닉네임 동시성 테스트 실패와 수동 테스트의 세부 결과를 확인한다. 상세는 `features/goal-create-read-REPORT.md`를 따른다.

- #58 연결과 #86 Extension 연결 해제·기기 조회는 PR #91에 제출돼 리뷰 중이다. #85 온보딩 준비 상태 PR #92는 #91에 의존한다. 두 PR 모두 dev 미병합이다.
- Issue #83: PostgreSQL 동시 시작 테스트와 local 서버의 실계정 인증 HTTP QA를 수행했다. PR 전 최신 dev의 migration 번호를 대조한다. 개발 DB와 격리 테스트 DB에 V4 적용은 확인했다. 사용자 `UserEntity` 미커밋 변경은 별도로 보존한다.
- Issue #38의 사용자 설정 PR #82가 dev에 병합됐다. 관련 CodeRabbit 지적을 다룬 PR #84가 dev에 병합됐다.
- 검증: 최신 dev 통합 후 build/Checkstyle·H2 JUnit87·PostgreSQL 연결16/사용자 설정7·V1~V5 통과. 이전 기준 HTTP33·DB제약6. 실제 Frontend UI 통합은 미완료다.
- PR 생성·병합·이슈 종료는 승인 없이 실행하지 않는다.

## 과거 작업 순서 (현재 작업 아님)

1. PR #91·#92의 리뷰와 CI를 확인하고 지적을 수정한다. #91을 먼저 처리하며 병합·이슈 종료는 별도 승인을 받는다.
2. Frontend 담당에게 extension-pairing-frontend-handoff.md를 전달하고 실제 앱 연결 QA. 이 AI가 Frontend 파일을 수정하지 않는다.
3. #86 기기 조회·Extension unlink와 선행 #58 연결 코드를 PR #91에서 검토한다. 기기 선택 폐기 및 Frontend 화면은 별도 범위다. #85 readiness PR은 #91에 의존한다.
4. #79는 PR81 병합·실제 Google QA 완료 상태이며 종료는 승인 후 진행한다.

아래는 과거 작업 이력이다. 미완료 문구를 현재 지시로 재개하지 않는다.

## 이전 작업 기록

- Issue #59: refresh·회전·재사용 감지·Desktop logout 구현·QA 완료, PR #60 생성 및 CodeRabbit 전체 리뷰 actionable comment 0건.
- Branch: `feat/#59-auth-lifecycle`; dev 직접 push 금지.
- 선행 #49 / PR #51은 dev 병합·이슈 종료 완료.
- 계획: `features/auth-lifecycle-PLAN.md`, 검증: QA·code-review·REPORT·ERROR.

## 과거 이어갈 순서 (현재 순서 아님)

1. #59 주석 보완 커밋의 원격 CI 결과를 확인하고 병합 여부를 검토한다. merge·이슈 종료는 별도 사용자 승인.
2. Google 실계정 OAuth 성공은 본인 인증 응답이 필요하다. 실제 서버/Keychain으로 합성 로그인 세션의 복구·회전·logout은 검증했으나 실계정 성공으로 표현하지 않는다.
3. Desktop 전체 빌드의 로컬 Swift compiler/SDK 불일치 해결은 Frontend 환경 작업으로 구분한다. 인증 TS·서비스 테스트와 Keychain은 검증됐다.
4. #58 pairing 기획 검토를 재개한다. 코드 오입력 시도 대상·화면 닫기 즉시 취소·재연결 경계를 임의로 정하지 않는다.
5. 기기 조회·선택 폐기, Extension unlink를 별도 API 작업으로 진행한다. #38 사용자·온보딩·목표 구현을 중복하지 않는다.
6. 이후 목표·세션·분석·리포트 API는 관련 최신 정본과 2026-10-26 화면 분석 공유 계약을 먼저 대조한다.

## 구현 유지 기준

- refresh 요청은 body token만으로 인증하며 Bearer를 요구하지 않는다.
- 성공마다 새 Refresh Token과 family 만료를 30일 연장한다. single-flight·strict reuse 정책이며 같은 token의 재전송 grace는 없다.
- 로그인·refresh·logout의 DB 변경 잠금 순서는 사용자→family다. 신규 인증 변경도 이 순서와 폐기 commit 경계를 확인한다.
- 기존 V1/V2를 수정하지 않고 새 schema는 후속 migration으로 분리한다.

## PR 검증 결과 (아래 이전 항목은 당시 이력)

PR #60 생성, Backend CI #45 성공, CodeRabbit dd93475 전체 리뷰 actionable comment 0건. 주석 경고 보완 후 CI를 다시 확인한다. 병합·Issue #59 종료는 사용자 별도 승인이 필요하다.

## 로그인 최종 QA 갱신 (2026-10-26)

- PR #60에 최신 dev 통합과 Desktop logout 만료 재시도 수정, 독립 재검토·Backend/PG/Desktop/Extension/HTTP QA 결과를 반영했다.
- 세부 결과는 auth-lifecycle-QA.md가 현재 기준이다. 임시 VFS 전체 빌드 성공과 기본 Swift 설치 복구, 합성 인증과 실제 Google 계정 성공을 구분한다.
- Mac 잠금 해제·실계정 인증, 관리자 인증 후 개발 도구 복구를 확인한다. PR의 최신 CI·CodeRabbit 결과 확인 뒤 병합·Issue 종료는 별도 승인받는다.

## CodeRabbit 재리뷰 수정 완료 (2026-10-26)

- 유효 Access Token으로 logout을 먼저 시도하고, 실제 만료에서만 refresh·한 번 재시도한다.
- POST refresh IP 한도는 본문 바인딩 전 Filter에서 한 번 집계한다. 잘못된 JSON·길이초과도 301번째에429, 정상 형식은300회까지처리·301번째429다.
- 잔여20초·refresh503·logout204 조건20회에서 성공0→20회, 불필요한refresh20→0회. Backend58·Desktop96·PostgreSQL28·실제HTTP/Keychain33건 회귀와 독립 리뷰를 통과했다. 수치는 통제된 기능 검증이며 운영성공률이 아니다.
- 최신 dev d03c2d2 통합·문서 충돌 해소, 로그인 결정026/공유타입결정025 분리. PR #60의 push·CI·리뷰 스레드 결과를 확인하며 merge·Issue종료는 별도 승인받는다.

- #58 → #86 → #85 의존 변경의 PR·병합은 승인 절차 후 순서대로 처리한다. 기기 목록 응답의 data.devices 래퍼를 Frontend와 확인하고, Frontend의 연결 취소·오류·연결 해제 UI 반영 후 실제 Desktop·Extension QA를 진행한다.

- PR172 CodeRabbit9d131e9 재리뷰 후 host·범위·fresh snapshot·테스트 보강을 push하고 원격CI를 확인한다. 기본OSIV=false는 유지한다. Counter 유실 복구는 전용 Frontend 인계대로 적용하고 실앱에서 확인해야 한다. 병합/이슈 종료는 별도 승인이다.

## Issue #195 세션 조회 (2026-11-09)

- feat/195-session-queries에서 상세·목록 조회를 구현했다. 실계정 HTTP와 PostgreSQL 검증 결과는 features/session-queries-REPORT.md를 따른다. Notion 원문 상세 대조와 앱 통합은 미완료다.

## Issue #201 세션 결과 요약 (2026-11-09)

- feat/201-session-summary에서 종료 세션 요약과 실제 연장 통계를 구현했다. 실계정HTTP200·PostgreSQL27개 결과는 features/session-summary-REPORT.md를 따른다. 다음 리포트 범위는 일간/달력이며 학습 정리는 별도다. Notion 원문·실제Desktop QA는 미완료다.

## Issue #206 로컬 이벤트·학습 정리 조회 (2026-11-09)

- feat/206-session-events-learning: 권한유실2종 저장/자동정지/재전송 중복제거와 저장된학습정리5상태 조회를 구현했다. 실계정HTTP·PG34개·V19보존 검증은 features/session-events-learning-REPORT.md를 따른다. 생성자/AI/근거수집은 기존#29 선행작업이며 전체자동정리완료가 아니다. 실제앱/Notion원문 대조는 남았다.

## Issue #683 EC2 main 배포 검증

- 배포 워크플로가 테스트한 `main` SHA와 EC2에서 배포한 SHA가 같고, 이후 외부 헬스 체크가 통과하는지 확인한다. 운영 EC2의 자동·수동 배포는 `main`에서 실행한다.
