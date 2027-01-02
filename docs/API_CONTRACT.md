# FocusOn API 계약

이 문서는 Desktop, Extension, Server, AI가 구현 중 빠르게 확인할 공통 계약 요약이다. 엔드포인트별 Request, Response, 권한, 예외의 최종 원본은 Notion **FocusOn API 명세서** 데이터베이스다.

## 빠르게 찾기

| 확인할 내용 | 위치 |
| --- | --- |
| 응답·ID·날짜·헤더 | 공통 형식 / 요청 헤더 |
| Google 로그인·Extension 연결 | 엔드포인트 목록 → 인증·기기 연결 |
| 온보딩·동의 | 엔드포인트 목록 → 사용자·설정 |
| Heartbeat·자동 종료 | 세션 규칙 |
| 개입 v1·cooldown | 분석 결과 규칙 |
| 일간 리포트·학습 정리 | 학습 정리와 리포트 |
| 정본 간 충돌·구현 전 확인 | [문서 대조 기록](NOTION_SYNC_AUDIT.md) |

이 문서의 계약 설명은 구현 완료를 뜻하지 않는다. 실제 구현 상태는 각 영역의 `CONTEXT.md`에서 확인한다.

## 문서 우선순위

1. Notion `FocusOn API 명세서`: 엔드포인트별 최종 계약
2. Notion `공통 정책 · 기술 계약`의 `공통 Error Code`, `세션 상태 정책`: 공통 오류와 상태 전이
3. 이 문서: 로컬 개발용 요약

서로 다르면 해당 항목의 최신 확정 결정을 함께 확인한다. 현재 화면 개입은 사용자 확정과 최신 화면 분석 5.2의 `v1`을 적용하며, 이전 값이 남은 AI 분석 계약 4.4·7장의 차이는 대조 기록에서 추적한다. 폐기된 예전 Notion `API 명세` 페이지는 기준으로 사용하지 않는다.

## 공통 형식

- Base path: `/api/v1`
- 필드 이름: lower camel case
- DB 리소스 ID: BIGINT를 10진 문자열로 직렬화한다. UUID인 `clientRunId`·멱등 키와 구분하며 모든 ID에 UUID 검증을 적용하지 않는다.
- 날짜와 시각: UTC ISO 8601 문자열
- `timeZone`은 세션 생성 때 전달해 날짜를 고정한다. 일간 조회는 `date=YYYY-MM-DD`, 달력 조회는 `month=YYYY-MM`을 사용하고 `timeZone` query로 과거 기록을 재배정하지 않는다.

성공 응답은 엔드포인트 명세의 스키마를 `data`에 담는다.

```json
{
  "data": {}
}
```

`204 No Content`는 본문을 반환하지 않는다.

실패 응답은 별도 래퍼 없이 다음 형식을 사용한다.

```json
{
  "code": "SESSION_VERSION_CONFLICT",
  "message": "세션 상태가 변경되었습니다.",
  "retryable": false,
  "retryAfterSeconds": null,
  "requestId": "req_01...",
  "details": {}
}
```

클라이언트는 `code`로 분기하고 `message` 문구에 의존하지 않는다. 토큰, 연결 코드, 원본 화면·카메라 데이터 등 민감 값은 응답의 `details`와 로그에 넣지 않는다.

## 요청 헤더

| 헤더 | 적용 |
| --- | --- |
| `Authorization: Bearer {accessToken}` | Notion 명세에서 인증이 필요한 API |
| `X-Device-Id: {deviceId}` | 해당 Notion endpoint의 필수 헤더에 기재된 요청 |
| `Idempotency-Key: {key}` | 세션 생성·일시정지·재개·연장·종료 |
| `If-Match-Version: {version}` | 기존 세션의 일시정지·재개·연장·종료 |
| `X-Trace-Id: {uuid}` | 모든 API 요청. 클라이언트가 요청마다 UUID v4로 만들고, `analysis-runs`는 `clientRunId`와 같은 값을 쓴다 |
| `X-FocusOn-App-Version: x.y.z` | Desktop의 모든 서버 요청(제안, #653). 서버는 헤더가 없거나 형식이 틀리면 막지 않고, 설정한 최소 버전보다 낮으면 `426 APP_UPDATE_REQUIRED`로 거절한다. 규칙은 `docs/APP_VERSION_CHECK.md` |

`X-Trace-Id`는 모듈 간 로그를 잇는 용도로만 쓴다. Server는 형식이 맞으면(UUID 형태, 64자 이하) 그대로, 없거나 틀리면 새로 만들어 로그의 `traceId`로 남기고 응답 헤더 `X-Trace-Id`로 돌려준다. Server가 만드는 `requestId`는 그대로 유지하며, `traceId`를 인증·권한·중복 판단·DB 키에 쓰지 않는다. 세부 규칙은 Notion [모듈 연동 로깅 규칙](https://app.notion.com/p/4070b6e5e64c8156abc9d1bff00aef88)을 따른다.

Heartbeat에는 `Authorization`, `X-Device-Id`, `X-Trace-Id`(Desktop은 여기에 `X-FocusOn-App-Version`도 붙인다)만 사용한다. `Idempotency-Key`와 `If-Match-Version`을 보내지 않는다.

`POST /api/v1/auth/refresh`는 `Authorization` 헤더 대신 JSON body의 `refreshToken`으로 인증한다. 각 endpoint의 실제 필수 헤더는 Notion API DB 항목을 따른다. 성공 응답의 `data`에는 새 `accessToken`, 새 `refreshToken`, UTC ISO 8601 `accessTokenExpiresAt`을 담는다. 클라이언트는 single-flight로 1회 호출한 뒤 원 요청을 1회만 재시도한다.

## 엔드포인트 목록

### 인증·기기 연결

```text
POST   /api/v1/auth/google/exchange
POST   /api/v1/auth/refresh
POST   /api/v1/auth/logout
GET    /api/v1/auth/me
GET    /api/v1/devices
DELETE /api/v1/devices/{deviceId}
POST   /api/v1/pairing-codes
DELETE /api/v1/pairing-codes/{pairingCodeId}
POST   /api/v1/extension-pairings
DELETE /api/v1/extension-pairings/{extensionDeviceId}
```

`POST /api/v1/pairing-codes`(Desktop) 201 응답은 `{ pairingCodeId, codeDisplay, expiresAt, maxAttempts, expiresInSeconds }`다. `expiresInSeconds`(#437)는 서버 시각 기준 남은 초(발급 시 300)다. Desktop은 Mac 시계와 서버 시계가 달라도 **요청을 보낸 시점의 단조 시계(monotonic) + expiresInSeconds**로 만료를 계산한다. 응답 지연만큼 서버보다 먼저 만료로 보이므로 만료된 코드를 유효로 표시하지 않는다. `expiresAt`은 유지한다.

`DELETE /api/v1/pairing-codes/{pairingCodeId}`(Desktop)는 현재 Desktop이 발급한 ACTIVE 연결 코드를 취소하고 204 빈 본문이다. 이미 소비·만료·취소된 코드나 없는 ID도 204로 처리하며, 소비된 코드의 Extension token은 폐기하지 않는다.

`POST /api/v1/extension-pairings`에서 해당 Extension 설치가 이미 **다른 사용자** 계정에 활성 연결돼 있으면 `409 LINK_007_INSTALLATION_ALREADY_LINKED`("기존 Extension 연결을 먼저 해제해 주세요.", retryable false)다. 코드는 소비하지 않는다. 기존 계정에서 연결을 해제한 뒤 다시 시도한다.

`POST /api/v1/auth/google/exchange` 요청에는 `authorizationCode`, `codeVerifier`, `state`, `redirectUri`, `device`를 포함한다. `redirectUri`는 Desktop Main이 Google 인증 요청에 사용한 `http://127.0.0.1:<임시 포트>` 주소 그대로다. Main이 callback의 `state` 일치를 먼저 확인한다. Backend는 `redirectUri`의 scheme·host·port·경로를 엄격히 검증한 뒤 서버 설정의 Desktop Google Client ID, code, verifier, 동일한 `redirectUri`로 Google token endpoint에 요청하고 Google ID token을 검증한다. Backend가 사전에 `state`를 저장하지 않았다면 요청에 포함된 값만으로 일치 여부를 검증했다고 간주하지 않는다. [Notion API 정본](https://app.notion.com/p/00f3391cae454614bf51bffbe995f0dc)

### 기기 해제 (2026-11-18, #274)

- `DELETE /devices/{deviceId}`는 활성 Desktop Bearer로 호출하고 204 빈 본문이다. 본인 소유 ACTIVE 기기만 폐기한다(기기 `REVOKED`, family 사유 `DEVICE_REVOKED`, 활성 Refresh Token 폐기).
- Desktop을 해제하면 발급 중인 연결 코드를 취소하고 연결된 Extension도 같은 transaction에서 폐기한다. 자기 자신을 해제할 수도 있으며 결과는 로그아웃과 같다.
- 없는 기기·남의 기기·이미 해제된 기기·잘못된 ID는 404 `DEVICE_NOT_FOUND`, Extension(ID 형식과 무관)·무인증 호출은 401 `AUTH_RELOGIN_REQUIRED`, 만료된 Access Token은 401 `AUTH_ACCESS_TOKEN_EXPIRED`(refresh 뒤 한 번 재시도)다.
- 다른 기기를 해제했으면 `GET /devices`를 다시 부르고 404여도 목록을 다시 조회한다. 자기 자신을 해제했으면 목록을 부르지 않고 token을 지운 뒤 로그인 화면으로 간다.
- 해제한 기기가 실행 중이던 활성 세션(`RUNNING`·`PAUSED`·`AUTO_PAUSED`·`AWAITING_END_CONFIRMATION`)은 같은 transaction에서 `ABANDONED`(`endReason: HEARTBEAT_TIMEOUT`, `endedAt`=해제 시각)로 끝낸다(v0.1.2). 다른 기기의 세션은 그대로다.
- 3대 한도(`AUTH_DEVICE_LIMIT_EXCEEDED`)에 걸린 새 설치는 로그인 전이라 이 API를 부를 수 없다. 이미 로그인된 다른 Desktop에서 해제한 뒤 다시 로그인한다.

### 계정 삭제 (2026-11-19, #290 — 서버 제안, 문서 오너 확인 필요)

- `DELETE /users/me`는 활성 Desktop Bearer로 호출하고 204 빈 본문이다. 모든 기기 로그인이 즉시 끝나고 닉네임이 해제된다.
- 같은 Google 계정으로 다시 로그인하면 새 계정으로 시작한다(이전 기록과 연결하지 않음).
- Extension·무인증·이미 삭제된 계정 호출은 401 `AUTH_RELOGIN_REQUIRED`다. Desktop은 성공 후 저장 token을 지우고 로그인 화면으로 보낸다.
- 삭제 시 사용자의 모든 활성 세션을 즉시 `ABANDONED`로 끝내고 `learning_review_evidences`(복습 근거)는 바로 지운다(v0.1.2).
- 학습 기록은 삭제 24시간 뒤 서버 주기 작업이 지운다(#299, 30일 이내 기준). 동의 이력은 3년 보관한다.

### FocusOn 로그인 유지·로그아웃 (2026-10-26 사용자 승인)

- `POST /auth/refresh`는 Bearer 없이 `{refreshToken}`으로 인증하고 `200 data.{accessToken,refreshToken,accessTokenExpiresAt}`을 반환한다.
- 갱신 성공마다 기존 token은 즉시 ROTATED이고 새 token·family의 만료는 현재부터 30일로 연장한다. 앱을 계속 사용해 유효 갱신이 이어지면 유지되며, 30일간 갱신하지 않으면 재로그인이 필요하다.
- 누락·빈 값·미확인·만료는 401 AUTH_RELOGIN_REQUIRED, ROTATED/REVOKED 재사용은 401 AUTH_TOKEN_REUSE_DETECTED와 해당 family 폐기다. 폐기는 오류 응답 전에 commit한다.
- 공개 refresh IP 보호는 300회/10분, 유효 token의 userId+deviceId는 일반 인증 한도와 따로 60회/분(#495)이다. 공개/인증 한도 공간은 분리한다.
- `POST /auth/logout`은 현재 활성 Desktop Bearer를 사용하고 204 빈 본문이다. 해당 Desktop과 연결 Extension을 폐기하며 다른 Desktop은 유지한다. Extension의 직접 logout은 허용하지 않고 unlink 계약을 사용한다.
- 사용자→family 순서의 잠금으로 rotation·logout·재로그인을 직렬화한다. Client single-flight와 원 요청 1회 재시도를 유지하며 token 재전송 grace는 없다.
- #59 구현·QA 기록은 `server/docs/features/auth-lifecycle-*`를 따른다. 30일 연장·한도 세부값은 사용자가 승인한 최신 결정이며 이번 작업에서 Notion 원문은 수정하지 않았다.

### Extension 연결 응답과 실패 횟수

`POST /api/v1/extension-pairings`는 성공 시 `201`과 다음 구조를 반환한다. Desktop과 독립된 token family를 발급하고, `device.deviceId`는 연결 해제 경로의 `extensionDeviceId`로 사용한다. `accessTokenExpiresAt`은 UTC ISO 8601 문자열이다.

```json
{
  "data": {
    "accessToken": "extension-access-token",
    "refreshToken": "extension-refresh-token",
    "accessTokenExpiresAt": "2026-10-24T12:00:00Z",
    "device": { "deviceId": "2", "deviceType": "EXTENSION" }
  }
}
```

이 연결 응답의 공개 `deviceType`은 `EXTENSION`이고, 기존 DB·Java 내부 기기 종류는 `CHROME_EXTENSION`이다. 응답 변환 계층에서 매핑하며 V1 migration이나 내부 enum을 바꾸지 않는다.

형식은 맞지만 코드가 틀린 1~2번째 실패는 `400 LINK_006_CODE_MISMATCH`와 숫자 `details.remainingAttempts`를 반환한다. 세 번째 실패는 `410 LINK_004_ATTEMPTS_EXCEEDED`이며 해당 시도에 연결된 코드를 폐기한다. 형식 오류는 `400 LINK_001_INVALID_FORMAT`이다.

```json
{
  "code": "LINK_006_CODE_MISMATCH",
  "message": "코드가 맞지 않아요. 다시 확인해 주세요.",
  "retryable": false,
  "retryAfterSeconds": null,
  "requestId": "req_example",
  "details": { "remainingAttempts": 2 }
}
```

공유된 초안에는 `retryable: true`도 있었지만, 마지막 입력 오류 예시와 공통 400 정책에 맞춰 자동 재전송은 하지 않는다(`false`). 사용자가 코드를 수정해 직접 다시 제출하는 것은 허용한다. 현재 `pairingCode`·`installationId` 요청만으로 틀린 코드가 어떤 Desktop 코드에 대한 시도인지 식별하는 계약은 아직 부족하며, 구현 전 [대조 기록](NOTION_SYNC_AUDIT.md)의 연결 시도 문맥 항목을 해결해야 한다.

### 사용자·설정

```text
GET /api/v1/users/me
GET /api/v1/users/me/onboarding-readiness
PUT /api/v1/users/me/profile
PUT /api/v1/users/me/onboarding-readiness
GET /api/v1/users/me/consents
PUT /api/v1/users/me/consents/{consentType}
GET /api/v1/users/me/focus-settings
PUT /api/v1/users/me/focus-settings
GET /api/v1/users/me/analysis-excluded-domains
PUT /api/v1/users/me/analysis-excluded-domains
```

집중 설정(`GET`·`PUT /api/v1/users/me/focus-settings`)에는 재설계 1차 필드(2026-11-27 #373) `learningMessengers`(DISCORD·SLACK·KAKAOTALK·TEAMS·OTHER, 중복 없음, 기본 `[]`), `preDistractionReminderEnabled`(기본 true), `dailyTargetMs`(10~600분·분 단위, 기본 3600000), `weeklyTargetMs`(60~4200분·분 단위 또는 `null`=미설정), `retrospectiveEnabled`(기본 true)가 있다. PUT에서 모두 선택이며 요청에 없으면 저장값(없으면 기본값)을 유지한다. `weeklyTargetMs: null`을 명시하면 주간 목표를 지운다. 범위 밖·분 단위가 아닌 값·허용 밖 메신저·중복은 400 `VALIDATION_ERROR`다. 새 필드는 세션 snapshot에 복사하지 않는다.

`GET /api/v1/users/me`의 `onboardingStatus`는 닉네임, Extension 연결, 필수 권한·동의, 분석 제외 사이트 설정 단계를 기준으로 `INCOMPLETE` 또는 `COMPLETED`를 반환한다. 목표·시간·개입 설정은 온보딩 상태에 포함하지 않으며, 온보딩 완료 뒤 Desktop 대시보드의 `오늘 학습` 흐름에서 설정한다.

앱을 다시 열었을 때 이어갈 온보딩 단계는 `GET /api/v1/users/me/onboarding-readiness`로 조회한다. 응답의 `currentStep`은 `NICKNAME`, `EXTENSION`, `PERMISSIONS_AND_CONSENTS`, `EXCLUDED_SITES`, `COMPLETED` 중 첫 미완료 단계다. `steps`에는 프로필, Extension 연결, 필수 권한·동의, 제외 사이트 단계의 현재 상태를 반환한다. `COMPLETED`면 Desktop 대시보드로 이동한다.

```json
{
  "data": {
    "onboardingStatus": "INCOMPLETE",
    "currentStep": "PERMISSIONS_AND_CONSENTS",
    "steps": {
      "profileCompleted": true,
      "extensionLinked": true,
      "screenAnalysisReady": false,
      "requiredConsentsCompleted": false,
      "analysisExcludedDomainsStepCompleted": false
    }
  }
}
```

`PUT /api/v1/users/me/onboarding-readiness`는 현재 Desktop Main이 OS에서 확인한 `screenAnalysisReady`와 사용자가 제외 도메인을 저장하거나 빈 목록 건너뛰기를 선택한 뒤의 `analysisExcludedDomainsStepCompleted`만 받는다. 앱 시작·복귀 때 Desktop은 OS 권한을 다시 확인해 이 값을 갱신한다. Extension 연결은 서버 pairing 상태, 필수 동의는 동의 기록, 닉네임은 저장된 프로필에서 서버가 판정한다. 빈 도메인 목록만으로 사용자가 단계를 방문했는지 판별하지 않는다. 카메라 동의는 선택 사항이다. 알림은 필수이며 Desktop의 시험 알림과 사용자 확인으로 점검하지만 readiness API·DB에는 새 알림 필드를 추가하지 않는다. 2026-10-25 세션 생성 정본에 따라 알림 준비는 Desktop이 요청 전에 확인·차단한다. 서버는 알림 권한을 독립 검증했다고 처리하거나 `NOTIFICATION_PERMISSION`을 반환하지 않는다.

```json
{
  "screenAnalysisReady": true,
  "analysisExcludedDomainsStepCompleted": true
}
```

닉네임 확인 전용 API는 추가하지 않는다. `PUT /api/v1/users/me/profile` 저장 결과의 `409 PROFILE_NICKNAME_DUPLICATE`로 중복을 판단한다.

`GET /api/v1/users/me/consents`는 다음 필드명을 사용한다. `currentVersion`은 현재 표시하는 동의 문서 버전으로 응답에 반드시 포함한다. 현재 버전은 `2027-01-02`이다. 화면 글자를 읽는 조건을 실제 동작에 맞추고 카메라 보관 문구를 뺐다. Desktop 개인정보 처리방침에 PostHog(미국) 사용 통계 전송 고지가 추가됐다(#618, 서버 #624). 2026-12-18에는 외부 AI 제공자에 OpenAI를 추가해 문서를 고쳤다(#651).

```json
{
  "data": {
    "currentVersion": "2027-01-02",
    "consents": [
      {
        "consentType": "TERMS_OF_SERVICE",
        "isGranted": true,
        "consentVersion": "2027-01-02",
        "grantedAt": "2026-12-18T12:00:00Z",
        "withdrawnAt": null
      }
    ]
  }
}
```

Desktop은 읽은 `currentVersion`을 `PUT /api/v1/users/me/consents/{consentType}`의 `consentVersion`으로 보낸다. 서버는 현재 버전만 새 동의로 받으며, 저장된 이전 버전 동의는 조회와 필수 동의 완료 판정에서 유효하다. 이전 초안의 `type`, `agreed`, `version`, `agreedAt`은 사용하지 않는다. Frontend의 임시 fallback이 있어도 서버가 `currentVersion`을 생략해도 된다는 뜻은 아니다.

Extension 연결 화면의 readiness 조회는 3초 간격, 연결 코드의 5분 수명 동안 최대 약 100회다. 기본 약 20회/분이므로 일반 인증 한도 180회/분(#495) 안에 들어간다. 다른 API와 재시도까지 같은 사용자·기기 한도를 공유하므로 중복 polling을 막고, 완료·만료·화면 이탈 시 중단하며 429에서는 `Retry-After`를 따른다.

### 목표

```text
POST   /api/v1/goals
GET    /api/v1/goals?todoStatus=&cursor=&limit=
GET    /api/v1/goals/{goalId}
PATCH  /api/v1/goals/{goalId}
DELETE /api/v1/goals/{goalId}
POST   /api/v1/goals/{goalId}/profile
POST   /api/v1/goals/clarify
```

신규 문구를 받는 목표 생성·수정·명확성 확인은 앞뒤 공백을 제외한 코드 포인트 길이를 센다. ASCII 영문자가 있고 한글 음절·자모(확장·반각 포함)가 없는 문구는 2~100자, 나머지는 2~40자다. 배포 중에는 AI가 긴 세션 목표를 분석할 수 있을 때까지 모든 신규 입력의 상한을 40자로 유지한다. 기존 목표의 조회·선택은 언어별 신규 입력 제한을 적용하지 않는다. 길이 위반 시 생성·수정은 `GOAL_TEXT_INVALID`, 명확성 확인은 `VALIDATION_ERROR`를 반환한다. 수정의 소유권 및 활성 세션 참조 오류는 기존 우선순위를 유지한다. [목표 설정 정본 §6.1](https://app.notion.com/p/3de0b6e5e64c80b6b067f5547e7dbcfd)

목표 응답(`POST`·`GET`·`PATCH`)은 `{ goalId, goalText, confirmationSource, todoStatus, goalProfile, createdAt }`다. 프로필은 없으면 null이다. `createdAt`(#545)은 할 일을 만든 ISO-8601 시각이다. 배포 전에 저장한 생성 요청을 같은 멱등 키로 다시 보낸 응답에서만 null일 수 있다. `todoStatus`는 사용자가 직접 표시하는 할 일 상태 `OPEN`·`DONE`이며 새 목표는 `OPEN`이다(2026-11-23 #313, 재설계 1차). 서버가 완료를 판정하지 않는다. `todoStatus`는 사용자가 직접 표시하는 할 일 상태 `OPEN`·`DONE`이며 새 목표는 `OPEN`이다(2026-11-23 #313, 재설계 1차). 서버가 완료를 판정하지 않는다.

`GET /api/v1/goals`(할 일 목록, #313): 삭제하지 않은 본인 목표를 최신순(`goalId DESC`)으로 반환한다. `todoStatus`로 거를 수 있고, 없으면 전체다. `limit` 기본 20·1~50. 응답은 `{items:[목표 응답], nextCursor}`이며 마지막 페이지면 `nextCursor=null`이다. `nextCursor`는 불투명 문자열이므로 그대로 `cursor`로 보낸다. 잘못된 `todoStatus`·`limit`·`cursor`는 400 `VALIDATION_ERROR`다.

`PATCH /api/v1/goals/{goalId}`는 보낸 필드만 바꾼다. `{ "todoStatus": "DONE" }`처럼 할 일 상태만 바꾸는 요청은 활성 세션이 참조 중이어도 허용한다. `goalText`가 있으면 기존처럼 활성 세션 참조 중엔 409 `GOAL_UPDATE_BLOCKED`이며, `goalText`·`todoStatus`·`goalProfile`이 모두 없으면 기존과 같은 오류(400 `GOAL_TEXT_INVALID`, 활성 세션 참조 중이면 409)다.

`PATCH`의 `goalProfile`(2026-11-24 #314, Desktop 범위 편집 요청)은 만들 때와 같은 형식(목록 각 최대 5개·항목 100자·중복 불가, `mainTopic`·`purpose` 필수)으로 범위를 통째 덮어쓴다. 형식 위반은 400 `VALIDATION_ERROR`, 활성 세션 참조 중이면 409 `GOAL_UPDATE_BLOCKED`다. 같은 문구를 다시 보내면 범위를 지우지 않고, 문구가 바뀌면 이전 범위는 비운다(함께 보낸 `goalProfile`이 있으면 그 값).

`POST /api/v1/goals/{goalId}/profile`(#314)은 저장된 목표 문구로 Goal AI 범위를 새로 만들어 저장하고 목표 응답을 200으로 돌려준다. 요청 본문은 없다. AI 실패·잘못된 응답은 503 `GOAL_ANALYSIS_UNAVAILABLE`, 시간 초과는 504 `GOAL_ANALYSIS_TIMEOUT`이며 기존 범위는 그대로 둔다. 활성 세션 참조 중이면 409 `GOAL_UPDATE_BLOCKED`, 다른 사용자·없는 목표는 404 `GOAL_NOT_FOUND`다. AI 호출 동안 다른 요청이 문구나 범위를 바꾸면 새 범위로 덮어쓰지 않고 현재 목표를 돌려준다. 같은 목표에 대한 다시 만들기 요청 횟수 제한은 아직 없다.

`POST /api/v1/goals/clarify`는 다음 요청으로 대화를 이어 간다. 첫 요청은 `conversationTurn: 0`, `previousAnswers: []`이며 `clarificationSessionId`를 생략한다.

```json
{
  "goalText": "Spring Security JWT 인증 구현",
  "conversationTurn": 0,
  "previousAnswers": []
}
```

응답의 `data`에는 기존 `decision`, `normalizedGoalText`, `question`, `suggestions`, `goalCandidates`, `conversationTurn`과 함께 서버가 발급한 문자열 `clarificationSessionId`가 있다. 이후 요청은 같은 ID와 `previousAnswers: [{question, answer}]`를 보낸다. `POST /api/v1/goals`에서 최종 목표를 저장할 때도 받은 ID를 전달한다. AI를 거치지 않은 수동 확정은 이 ID를 필수로 요구하지 않는다.

`POST /api/v1/goals`의 선택 헤더 `Idempotency-Key`는 UUID다. 같은 사용자·키·요청 본문으로 24시간 안에 재시도하면 기존 생성 결과를 돌려준다. 같은 키의 다른 본문은 409 `IDEMPOTENCY_CONFLICT`다.

DR-030 명확화 응답의 `goalProfileDraft`에는 대표 주제·목적·세 분류 목록이 들어간다. 사용자가 확인·수정한 프로필은 생성 요청의 `goalProfile`로 보낼 수 있다. 초안이 없는 확정 목표는 서버가 Goal AI에 직접 확장을 요청하고 최종 실패 시에도 목표는 저장한다. 여러 목표로 분리된 응답은 `CLEAR`와 `goalCandidates`로 전달해 후보마다 별도 할 일로 저장한다.

서버는 대화 ID의 사용자 소유·유효성을 검증하고, 클라이언트가 보낸 질문·턴을 권위 있는 이력으로 무조건 신뢰하지 않는다. Desktop은 이 POST를 자동 재전송하지 않는다. AI 일시 장애·timeout 재시도는 Backend에서 1초 → 3초 간격으로 최대 2회만 수행하며, 내부 재시도로 대화 턴이나 질문 수를 중복 증가시키지 않는다. 최종 실패는 기존 목표 분석 오류로 반환하고 Desktop은 수동 확정을 제공한다.

### 세션

```text
POST /api/v1/sessions
GET  /api/v1/sessions/active
PUT  /api/v1/sessions/{sessionId}/retrospective
GET  /api/v1/sessions/{sessionId}/pauses
GET  /api/v1/sessions/{sessionId}
GET  /api/v1/sessions                         # P1
POST /api/v1/sessions/{sessionId}/pause
POST /api/v1/sessions/{sessionId}/resume
POST /api/v1/sessions/{sessionId}/extend
POST /api/v1/sessions/{sessionId}/end
POST /api/v1/sessions/{sessionId}/heartbeats
POST /api/v1/sessions/{sessionId}/goals
```

`GET /api/v1/sessions/active`의 `data`에는 `accumulatedAt`과 `serverNow`(ISO-8601 UTC)가 있다. `accumulatedAt`은 `accumulatedActiveMs`가 확정된 서버 시각(서버가 마지막 heartbeat를 받은 시각과 마지막 재개 시각 중 늦은 값)이고, 상태가 `RUNNING`이 아니면 `null`이다. `serverNow`는 응답을 만든 서버 시각이다. 클라이언트는 `RUNNING`일 때 `accumulatedActiveMs + (serverNow - accumulatedAt)`부터 세며 두 값 모두 서버 시계이므로 사용자 시계와 무관하다.

`POST /api/v1/sessions/{sessionId}/heartbeats`의 `data`는 `{ status, lastHeartbeatAt, accumulatedActiveMs, pauseReason, version }`이다. `version`은 응답 시점의 세션 명령 버전으로, 목표 시간에 닿아 `AWAITING_END_CONFIRMATION`으로 바뀐 응답에서는 증가한 값이라 `If-Match-Version`에 바로 쓸 수 있다. 필드 추가만이라 기존 클라이언트에 영향이 없다.

`PUT /api/v1/sessions/{sessionId}/retrospective`(2026-11-26 #318, Desktop·`X-Device-Id` 필수): 끝난 세션(ENDED·ABANDONED)의 한 줄 회고 `{ rating: GOOD|OKAY|BAD, reasonCodes?, note? }`를 세션당 하나 저장하고 다시 보내면 덮어쓴다. `reasonCodes`(SELF_TIRED·SELF_NOISE·SELF_TOO_MANY_GOALS·APP_FALSE_ALERT·APP_TOO_FREQUENT·APP_LATE_ALERT·APP_BLUR_ANNOYING, 중복 없음)와 `note`(0~100자, 앞뒤 공백 제거)는 BAD일 때만 받는다. 응답 200 `{ sessionId, rating, reasonCodes, note, updatedAt }`. 400 `VALIDATION_ERROR`(평가 누락·허용 밖 값·중복·BAD 아닌데 사유·메모, 100자 초과, 메모 민감정보는 `details.fieldErrors.note: "SENSITIVE"`), 404 `SESSION_NOT_FOUND`, 409 `SESSION_STATE_INVALID`(끝나지 않은 세션). 메모 원문은 로그·오류 응답에 넣지 않는다.
`GET /api/v1/sessions/{sessionId}`(v0.1.2)는 `GET /api/v1/sessions/active`와 같은 규칙으로 `goals: [{goalId, goalText}]`와 `goalVersion`을 함께 반환한다. Desktop은 409 복구 시 이 값으로 목표 목록을 다시 맞춘다. 같은 `Detail` 형식을 쓰는 `GET /api/v1/sessions` 목록 항목에도 두 필드가 추가된다(필드 추가만이라 기존 클라이언트 영향 없음).

`GET /api/v1/sessions/{sessionId}/pauses`(2026-11-26 #317): 본인 세션의 일시정지·재개 구간을 `{ data: [{ pausedAt, resumedAt, pauseReason }] }`로 `pausedAt` 오름차순 반환한다. 사용자 일시정지(`PAUSE`)와 자동 일시정지(권한 유실 로컬 이벤트)가 구간을 열고 재개가 닫는다. 재개 없이 끝나면 마지막 `resumedAt`은 `null`이다. 도입 전 세션은 빈 배열, 다른 사용자·없는 세션은 404 `SESSION_NOT_FOUND`다. 집중 리포트 가로축(일시정지를 뺀 경과 시간) 계산용이다.

세션 시작은 단일 `goalId` 또는 순서가 있는 `goalIds` 1~3개 중 하나를 받는다. 시작·활성 응답의 `goals: [{goalId, goalText}]`와 `goalVersion`은 시작 시 고정한 목표 사본을 나타낸다. 실행 중 같은 Desktop은 `POST /api/v1/sessions/{sessionId}/goals`에 `{goalId, goalVersion}`으로 본인의 새 할 일을 하나 추가할 수 있다. 추가 시 목표 목록 버전만 증가한다. 같은 요청에 `replaceGoalId`를 넣으면 그 할 일의 자리를 새 할 일 사본으로 덮어쓰고 목표 목록 버전을 1 올린다(2026-11-25 #320, 교체 이력 없음). 이미 반영된 교체를 같은 내용으로 다시 보내면 현재 목록을 200으로 돌려준다. 1번 목표를 교체한 뒤의 화면 분석은 교체된 `goals[0]`을 기준 목표(`goalSnapshot`, `context.goalId`, `goal.goalId`)로 AI에 보낸다(v0.1.2, `GOAL_CONTEXT_MISMATCH` 수정). 버전 불일치는 409 `SESSION_VERSION_CONFLICT`, 세션에 없는 교체 대상·이미 세션에 있는 할 일·같은 ID는 400 `VALIDATION_ERROR`, 없거나 삭제된 할 일은 404 `GOAL_NOT_FOUND`다. 교체로 빠진 할 일은 바로 수정·삭제할 수 있다. 세션의 시작 목표 사본(`goalTextSnapshot`, 리포트 제목)은 바뀌지 않는다.

세션 생성의 필수 헤더는 `Authorization`, `X-Device-Id`, `Idempotency-Key`다. 기존 세션이 아직 없으므로 생성에 `If-Match-Version`을 요구하지 않는다.

```json
{
  "goalId": "12",
  "targetDurationMs": 1800000,
  "timeZone": "Asia/Seoul",
  "sessionOptions": {
    "interventionLevel": "NORMAL",
    "notificationChannels": ["MOLE_UI", "MACOS_NOTIFICATION"],
    "cameraAnalysisEnabled": false
  },
  "startReadiness": { "screenAnalysisReady": true }
}
```

`sessionOptions`는 focus-settings와 같은 필드명을 사용하되 `breakSuggestionEnabled`를 받지 않는다. 강도는 `GENTLE | NORMAL | ACTIVE`, 채널은 `MOLE_UI | MACOS_NOTIFICATION | SOUND` 중 1개 이상·중복 없는 배열이다. 카메라 사용은 별도 동의·권한 조건을 검증한다.

`startReadiness`에는 Desktop의 화면 기록 확인값만 담는다. 서버는 화면 분석 준비 상태와 Extension 연결·소유권 등 서버가 확인할 수 있는 조건을 검증한다. 알림은 Desktop이 요청 전에 시험 알림·사용자 확인으로 차단하며, 서버는 `NOTIFICATION_PERMISSION`을 반환하지 않는다. Desktop은 생성 POST를 자동 재전송하지 않고 같은 생성 의도의 수동 재시도에는 같은 멱등 키를 사용한다. payload가 바뀐 새 생성 의도에는 새 키를 사용한다.

### 분석·개입

```text
GET  /api/v1/sessions/{sessionId}/analysis-runs
POST /api/v1/sessions/{sessionId}/analysis-runs
GET  /api/v1/sessions/{sessionId}/interventions
POST /api/v1/interventions/{interventionId}/acknowledgements
PUT  /api/v1/sessions/{sessionId}/observation-context
GET  /api/v1/sessions/{sessionId}/observation-context
POST /api/v1/interventions/{interventionId}/deliveries
POST /api/v1/sessions/{sessionId}/local-events
```

`observation-context` 응답 항목에는 #421부터 `chromeGuard`가 있다. 유효한 Extension 전경 context일 때만 `{status: CLEAR | EXCLUDED_SITE | PRIVACY_BLOCKED, remainingMs}`이고, 그 밖(Desktop·NONE 전경, 그 context의 Extension 관측이 아직 없음, lease 만료)은 `null`이다.
- 상태는 그 context에 묶인 Extension의 현재 관측(실시간 정책과 같은 순서 규칙)으로 정한다. `EXCLUDED` → `EXCLUDED_SITE`, `PRIVACY_BLOCKED` → `PRIVACY_BLOCKED`, 그 밖의 관측 → `CLEAR`.
- 메신저 보호 관측도 `PRIVACY_BLOCKED`다. 지난 전경 context의 nonce 재시도 응답은 같은 context를 돌려주되 `chromeGuard`는 `null`이다.
- `remainingMs`는 context lease 남은 시간이다. 전경이 바뀌면 새 context, 탭이 바뀌면 새 관측이 이전 상태를 대신한다. 도메인·제목·본문은 넣지 않는다.
- `EXCLUDED_SITE`는 사용자가 제외한 사이트다. Chrome 내부 페이지와 사이트 권한 없음은 Extension이 `PRIVACY_BLOCKED`로 보낸다(#470·#476). 그 변경 전 Extension 빌드는 이 두 경우도 `EXCLUDED`로 보냈다.

메신저 보호 요청(#383·#391)은 기본 관측 필드에 `guardStatus: MESSENGER`와 `metadata: { messengerId }`만 추가한다. Desktop은 `APP_META`, Extension은 `TAB_META`를 사용한다. 본문·제목·앱 이름·호스트는 보내지 않는다. 서버는 현재 집중 설정에서 선택한 메신저의 시간은 이탈 집계에서 제외하고, 감지됐지만 선택하지 않은 메신저의 시간은 이탈로 센다.

`GET /api/v1/sessions/{sessionId}/analysis-runs`는 Desktop 전용이며 `Authorization`을 사용한다. 본인 세션의 저장된 분석 결과를 `data` 배열로 반환한다. 각 항목은 `analysisRunId`, `analysisStatus`, `relation`, `confidence`, `reasonCode`, `observedAt`, `policyVersion`, `matchStatus`, `matchedGoalId`, `offTaskCategory`, `contentSource`(#419: `APP_META`·`TAB_META`·`CHROME_DOM`·`DESKTOP_APP_OCR`)를 포함한다. `observedAt` 오름차순이며 동일 시각은 저장 ID 오름차순이다. 이력이 없으면 빈 배열, 세션이 없거나 타인 소유면 `404 SESSION_NOT_FOUND`를 반환한다. [Notion API 명세](https://app.notion.com/p/d6db8ba5fb1e44d8b3eb6cb08a43a2b1)

`GET /api/v1/sessions/{sessionId}/interventions`는 배열을 반환하고 각 항목은 `{ interventionId, type, status, channels, createdAt, policyVersion, observationContextId, remainingTtlMs, breakEvidence }`이다. `breakEvidence`는 `BREAK_SUGGESTION`에만 있는 `{ repeatCount, windowMinutes }`(예: 최근 9분 동안 3회)이고 `OFF_TASK`는 `null`이다(2026-11-21 #301 — 서버 제안, 문서 오너 확인 필요). `interventionId`는 acknowledgements 경로에 쓰는 문자열 ID다. MVP `type`은 `OFF_TASK`(이탈 알림)·`BREAK_SUGGESTION`(휴식 제안)·`GOAL_ADD_PROMPT`(할 일 추가 안내)이며, 종료 확인은 heartbeat의 `AWAITING_END_CONFIRMATION`으로 처리하므로 개입 목록에 넣지 않는다. Desktop은 정하지 않은 `type`을 표시하지 않는다(2026-11-02 확정).

v2에서 확정 본문 관측의 `RELATED / FAR`가 유효 전경 기준으로 누적 10분이면 할 일이 3개 미만인 세션에 한 번 `GOAL_ADD_PROMPT`를 만든다. `NOT_ENOUGH`, 미완료 분석 및 전경을 확인할 수 없는 시간은 제외한다. 이 시간은 딴짓으로 집계하지 않는다.

서버는 설계서 「학습 세션 · 타이머 · 휴식 제안」 8.1에 따라 `BREAK_SUGGESTION`을 만든다(#301). 강도별 반복 기준(약하게 60초·보통 30초·적극 20초)을 넘긴 딴짓 구간을 이탈 1회로 보고, 시작 시각이 서로 5분 이내로 이어진 이탈이 3회 이상이며 지금 딴짓 중이고 알림 간격이 지났을 때 이탈 알림 대신 휴식 제안을 만든다. `breakSuggestionEnabled`가 꺼져 있으면 만들지 않고, 같은 실행 구간(재개 시각)에서는 한 번만 만든다. 판단 보류·보호 화면 시간은 이탈 시간에 들어가지 않는다.

`POST /api/v1/interventions/{interventionId}/acknowledgements`의 `action`은 `ACKNOWLEDGED`(확인·돌아가기)·`DISMISSED`(닫기)·`NOT_OFF_TASK`(「이것도 공부야」, 딴짓 판정이 틀림)다(2026-11-21 #300 — 서버 제안, 문서 오너 확인 필요). `NOT_OFF_TASK`는 `OFF_TASK` 알림에만 쓰며 `BREAK_SUGGESTION`에 보내면 400 `VALIDATION_ERROR`다. 상태와 응답 `status`도 같은 값(`NOT_OFF_TASK`)이 되고, 다른 반응처럼 첫 결정만 남는다. 서버는 이 반응을 알림을 만든 판정 기록 id와만 잇고 제목·URL은 저장하지 않는다. 만료된 알림에 보내면 지금처럼 `EXPIRED`를 돌려준다.

딴짓 시간은 무관 판정을 받은 분석 요청의 `observedAt`(그 화면을 보기 시작한 시각)부터 센다(#487, 2026-11-30 FE 요청). 현재 실행 구간 시작이나 이미 센 이탈 구간보다 이르면 둘 중 더 늦은 시각으로, 서버 시각보다 미래면 서버 시각으로 맞춘다. 이전 판단 보류 시간은 소급 합산하지 않는다. 서버는 유효 heartbeat와 runner Desktop의 `GET /interventions`에서 경과 시간을 평가하므로, 기준 시간(약하게 180초·보통 60초·적극 30초)에 도달한 뒤 첫 조회에 알림이 담긴다. 조회는 전송·표시 영수증이 아니다. v3에서는 조회 중 유예 기한이 지난 구간과 그 구간의 대기 후보도 만료한다.

### 실제 알림 연결 (#182, 2026-11-09 사용자 승인)

- 전경 PUT: Authorization·X-Device-Id, RUNNING runner Desktop만. JSON 필수 `clientContextId`(UUID-v4), `foregroundSequence`(양의 JS 안전 정수), `observer`(DESKTOP|EXTENSION|NONE). 실제 Extension device는 활성 연결에서 서버가 결정한다. nonce 재시도는 같은 context, 충돌/낮은 번호는409 IDEMPOTENCY_CONFLICT. 전경 순번은 session+runner 전체 영속 counter다.
- 전경 GET: 같은 헤더, runner 또는 활성 연결 Extension. 유효 context 없으면204 빈 본문. PUT/GET의200 data는 `{observationContextId,observer,observerDeviceId,foregroundSequence,createdAt,leaseRemainingMs}`. BIGINT ID는 문자열, NONE의 observerDeviceId는 null, 시간은 서버 UTC/잔여 ms다. GET/PUT 재시도로 lease를 연장하지 않는다.
- lease는30초다. 전경을 실제 확인한 Desktop이 유효 RUNNING heartbeat에 선택 `observationContextId`를 연결할 때만 갱신한다. 무시된 재전송·오류·목표 도달·만료 lease는 갱신하지 않는다. 만료 후 새 큰 번호의 context로 복구한다. 기존 세션 시간/명령 version 계약은 유지한다.
- analysis-runs에 선택 문자열 `observationContextId`를 추가한다. 현재 session/runner/담당 device/실행 세대 소속을 검증한다. context 없는 기존 요청은 호환 이력이며 현재 전경 정책을 변경하지 않는다. 정책은 context 내부 `findCurrent`에서 기존 번호/순서 불명 우선순위를 적용한다. 서로 다른 기기 번호/기기·서버 시각은 직접 비교하지 않는다.
- 명시적 context 전환/lease 만료는 연속 이탈을 끝내며 rolling 이력은 보존한다. 만료 뒤 시간은 누적하지 않는다. AI 처리 대기는 기존 episode와 확정 누적을 보존하고 누적·생성만 동결한다. 확정 UNCERTAIN/실패/RELATED/보호는 구간을 끝낸다. rolling10분은 창 내부 시간만, 열린 구간은1회 계산한다.
- deliveries POST: Authorization·X-Device-Id, 해당 runner Desktop. JSON 필수 `clientDeliveryId`(UUID-v4), `dispatchStatus`(SENT|NOT_SENT|UNKNOWN), `channels`(허용 채널의 중복 없는 배열). SENT는 비어 있지 않은 세션 snapshot 부분집합, 나머지는 빈 배열이다.200 data는 `{dispatchStatus,acceptedAt,cooldownUntil}`이며 cooldownUntil은 UTC/null이다. nonce 재전송은 최초 응답/시각 유지, 다른 결과는409 IDEMPOTENCY_CONFLICT다.
- 최초 SENT receipt 서버 수신부터 서버 cooldown5분. SENT는 실제 포키 표시/OS 제출 성공이며 사용자 인지가 아니다. GET/생성/사용자 ack는 전송을 대신하지 않는다. 확인했어 이후5분 Desktop UI는 유지한다. UNKNOWN/receipt 유실은 추가 생성 보류, NOT_SENT만 TTL 안 같은 이벤트 재시도 가능하다.
- 미전송 PENDING TTL30초는 전송된 사용자 PENDING에 적용하지 않는다. 전송 뒤 미전송 slot을 해제하고 GET 표시 대상에서 제외하며 ack는 받을 수 있다. 늦은 receipt는 기존 만료/사용자 반응 상태를 되돌리지 않는다.
- GET interventions의 `observationContextId`는 문자열/null(기존 이력), `remainingTtlMs`는0 이상 정수 ms다. Desktop은 표시 직전 RUNNING·현재 context·보호를 확인하고 HTTP 요청 시작 이후 monotonic 경과 시간을 TTL에서 차감한다. 시도/receipt를 영속화하며 전송 여부 불명인 재시작은 UNKNOWN으로 보고한다. OS 표시와 DB의 exactly-once를 보장하지 않는다.
- [전경 PUT 정본](https://app.notion.com/p/4130b6e5e64c801da7bbd8a8159db5d1), [전경 GET 정본](https://app.notion.com/p/4130b6e5e64c80b88a53ff3bf6d38644), [receipt 정본](https://app.notion.com/p/4130b6e5e64c80cbb9dac57f9723d9bd). Backend 구현과 Desktop/Extension/shared-types 소비자 연결·실제 표시 QA는 별개다.

### 로컬 권한 이벤트·학습 정리 조회 보완 (#206, PR #207 리뷰 반영 2026-11-10)

- local-events는 코드 2종(`LOCAL_SCREEN_PERMISSION_REVOKED`, `LOCAL_EXTENSION_HOST_PERMISSION_MISSING`)만 받고, 유효한 RUNNING 세션을 `AUTO_PAUSED`·`pauseReason: REQUIRED_PERMISSION`으로 바꾼다. Extension 사이트 접근 권한 유실도 연결이 살아 있으므로 `EXTENSION_UNLINKED`가 아니라 `REQUIRED_PERMISSION`이다.
- 마지막 유효 신호 뒤 180초가 지난 RUNNING 세션에 **새** 이벤트가 도착하면 정지시키지 않고 `ABANDONED`(`HEARTBEAT_TIMEOUT`)를 먼저 확정한 뒤 `409 SESSION_ABANDONED`를 반환한다. 이미 저장된 이벤트의 재전송은 만료 뒤에도 상태를 바꾸지 않고 `200`이며, 만료 정리는 기존 정리 작업이 맡는다.
- 세션당 서로 다른 이벤트 저장은 256건이다. 한도 이후 새 이벤트는 필수 정지를 반영한 뒤 저장 없이 `409 SESSION_LOCAL_EVENT_LIMIT_EXCEEDED`(retryable=false)를 반환하고, 이미 저장된 이벤트의 재전송은 계속 200이다. **이 오류 코드는 Notion 공통 Error Code 정책에 아직 정의되지 않았다. 구현 전 정본 추가가 필요하다.**
- learning-summary는 저장된 READY의 필수 문구가 공백뿐이면 정상 결과로 내보내지 않고 `503 SERVICE_UNAVAILABLE`을 반환한다. 저장 행은 수정하지 않는다. V20은 새 쓰기에서 같은 값을 거절한다(기존 행 보존을 위해 `NOT VALID`).

### 세션 종료 (#163, PR #164)

- `POST /api/v1/sessions/{sessionId}/end`: Desktop 실행 기기만. 필수 헤더 `Authorization`, `Idempotency-Key`, `If-Match-Version`(`X-Device-Id` 불필요). 본문은 필수 `{ "accumulatedActiveMs": 정수ms }`이며 종료 버튼 시점의 Desktop monotonic 전체 누적값이다. 재시도에는 최초 본문·키·버전을 유지한다.
- 허용 상태는 `RUNNING`, `PAUSED`, `AUTO_PAUSED`, `AWAITING_END_CONFIRMATION`이다. `RUNNING`은 저장 누적값 이상이고 현재 실행 구간 시작 누적값 + 서버 경과시간 + 30초 이내여야 한다(pause와 같은 검증). 멈춘 상태는 저장 누적값과 같아야 한다. 어긋나면 `400 VALIDATION_ERROR`이며 상태·누적값·종료 시각·버전을 바꾸지 않는다.
- 성공 `200 data`: `status(ENDED)`, `version`, `accumulatedActiveMs`, `targetDurationMs`, `endedAt`. `endReason`은 `USER_ACTION`이다. 같은 키·같은 본문은 최초 응답을 재생하고, 같은 키에 다른 최종값은 `409 IDEMPOTENCY_CONFLICT`다.
- 원래 실행 기기가 더 이상 활성이 아니면(해제·로그아웃) 같은 사용자의 다른 Desktop도 종료할 수 있다(v0.1.2). 실행 기기가 활성이면 다른 기기의 호출은 기존처럼 `404 SESSION_NOT_FOUND`다. pause·resume·extend는 실행 기기만 가능하다.
- 서버가 이미 무신호로 끝낸 `ABANDONED` 세션은 `409 SESSION_ABANDONED`(details `currentStatus`, `endReason: HEARTBEAT_TIMEOUT`)로 응답한다. 버전 비교보다 먼저 판단하며 세션을 되살리지 않는다. 클라이언트는 최신 세션을 조회한다(heartbeat·local-events와 같은 규칙, 2026-11-10 정함). `ENDED`·`ENDING`은 `If-Match-Version`이 맞으면 `409 SESSION_STATE_INVALID`, 오래된 버전이면 `409 SESSION_VERSION_CONFLICT`다(버전 검사가 상태 검사보다 먼저이며 `ABANDONED`만 예외로 그보다 앞선다).
- heartbeat가 저장 누적값을 갱신하므로 본문 없는 종료도 가능하지만, 마지막 heartbeat 이후 구간을 잃지 않도록 최종값 본문을 필수로 유지한다(2026-11-05 사용자 승인). **현재 Desktop `session-runtime.cts`의 `end()`는 본문 없이 호출하므로 반영 전에는 400이다.** 전달 문서는 `server/docs/features/session-end-frontend-handoff.md`.

### 분석 관측 순서 (2026-11-08 보완)

- 기존 sequence는 source별 증가 번호다. 선택 observationSequence(양의 정수, JS 안전 정수 최대9007199254740991)는 같은 session+device 전체에서 source와 무관하게 관측 생성 시 배정·원자적으로 증가·영속화한다. 공개 응답과 AI 내부 schema는 유지한다.
- 번호가 있으면 번호로 현재 상태를 선택한다. 번호 중복은409 IDEMPOTENCY_CONFLICT이며 작은 번호·늦은 AI 완료는 현재 보호 상태를 덮지 않는다. 번호 모드에 들어온 기기에 번호 없는 요청을 보내도 현재 상태에 사용하지 않는다.
- 기존 요청은 source별 명백한 과거 sequence를 제외하고 observedAt으로 비교한다. 시계 역행/지연으로 순서를 확정할 수 없으면 AI를 보류하고 UNCERTAIN/ANALYSIS_UNAVAILABLE 또는 기존 보호 상태를 유지한다. 번호 있는 새 관측이나 새 세션으로 복구한다.
- observedAt은 기기 원본, receivedAt은 서버 수신 시각이다. 관측 순서 판단에서는 서로 다른 clock을 직접 비교하지 않는다. 원문이나 전체 URL을 저장하지 않는다. TAB_META와 CHROME_DOM 본문의 guard 없는 요청은 유효 host가 필수다.
- [Notion POST 정본](https://app.notion.com/p/58cf7aade6614fc9a00e248affb052f9), [Frontend 인계](../server/docs/features/analysis-observation-order-handoff.md). 실제 클라이언트 적용·AI·앱 QA와 Server 구현을 구분한다.

### 리포트

2026-11-10 #208 사용자 승인: 일간·달력 조회는 Desktop 전용이며 `Authorization`과 `X-Device-Id`가 필수다. 연결 Extension은 `403 SESSION_QUERY_FORBIDDEN`이다. 달력은 `{month,studyDayCount,days:[{date,totalActiveMs,sessionCount,hasStudyActivity}]}`이며 월 전체 날짜를 오름차순으로 제공하고 빈 날은0으로 채운다. 일간은 `{date,totalActiveMs,sessions}`이며 `startedAt DESC,id DESC` 순서다. 두 조회는 본인의 ENDED/ABANDONED만 고정 studyDate로 집계한다. Notion 두 API 접근은404여서 로컬 확정 계약과 실제 Desktop 파서 기준 구현을 승인받았으며, 최신 정본 대조·실제 앱 QA 완료를 뜻하지 않는다.

```text
GET /api/v1/reports/daily
GET /api/v1/reports/calendar?month=YYYY-MM
GET /api/v1/reports/progress?date=YYYY-MM-DD
GET /api/v1/reports/patterns?days=7|30&timeZone=IANA
GET /api/v1/reports/weekly                     # P1
GET /api/v1/sessions/{sessionId}/summary
GET /api/v1/sessions/{sessionId}/learning-summary
GET /api/v1/learning-summaries?cursor=&limit=
```

`GET /api/v1/learning-summaries`(학습 노트 목록, 2026-11-19 #289 구현): Desktop 전용(Extension 403 `SESSION_QUERY_FORBIDDEN`). 본인 `READY` 정리만 세션 `endedAt DESC, sessionId DESC`로 반환한다. `limit` 기본 20·1~50. 응답은 `{items:[{sessionId,goalSnapshot,studyDate,startedAt,endedAt,accumulatedActiveMs,overview,keyConcepts,goalCount}],nextCursor}`(#419: `goalSnapshot`은 대표 할 일, `goalCount`는 회차 할 일 수 1~3)이며 마지막 페이지면 `nextCursor=null`이다. `nextCursor`는 불투명 문자열이므로 그대로 `cursor`로 보낸다. 잘못된 limit·cursor는 400 `VALIDATION_ERROR`다. `nextStartPrompt`는 목록에 없고 회차 단건 조회에서 본다. 검증에 실패한 정리는 목록에서 빠지므로 한 페이지 항목 수가 `limit`보다 적어도 `nextCursor`가 있으면 계속 이어서 조회한다.

`GET /api/v1/sessions/{sessionId}/summary` 응답 필드는 다음과 같다(2026-11-02 확정). 제목 필드만 `goalSnapshot`이다. 필수: `sessionId`, `goalSnapshot`, `targetDurationMs`, `accumulatedActiveMs`. 선택(없으면 화면에 `기록 없음`): `status`(`ENDED`·`ABANDONED`), `startedAt`, `endedAt`, `totalPausedMs`, `pauseCount`, `autoPauseCount`, `autoPauseReasons[]`, `relatedDurationMs`, `unrelatedDurationMs`, `uncertainDurationMs`, `excludedDurationMs`, `privacyBlockedDurationMs`, `extensionCount`, `extendedDurationMs`, `interventionCount`.

- #477 구현: `waitingIntervals: [{startedAt, endedAt}]`는 목표 시간에 닿은 뒤 연장하거나 종료하기까지 기다린 구간이다. 항상 배열이며 없으면 빈 배열이다. 이 구간은 활동 시간이 아니므로 판정별 시간·`activityTimeline`·할 일별 시간·누적 패턴에서 빠진다. 일시정지 목록(`/pauses`)과 멈춤 횟수에는 넣지 않는다. 시작은 해당 실행 구간의 확정 활동 시간이 끝난 시각이다. 이 기능 배포 전에 지나간 대기는 구간이 없고, 응답하지 않는 구버전 서버도 같다.
- #417 구현: `relatedDurationMs`·`unrelatedDurationMs`·`uncertainDurationMs`와 선택 `activityTimeline: [{startedAt, endedAt, relation}]`, `goalFocusTimes: [{goalId, goalTextSnapshot, matchedActiveMs}]`를 돌려준다. 분석 기록이 없는 회차는 판정별 시간과 `activityTimeline`·`goalFocusTimes`를 생략한다.
  - 한 판정은 다음 관측·멈춤·종료까지 이어진다(클라이언트는 화면이 바뀔 때만 관측을 보낸다). 순서가 밀린 관측은 쓰지 않는다.
  - `excludedDurationMs`는 서버에 `EXCLUDED / SKIPPED`로 확정된 활성 시간이다. 분석 기록이 있고 제외 시간이 없으면 0이다. 해당 구간은 `activityTimeline`에서 `relation: EXCLUDED`로 반환한다.
  - `privacyBlockedDurationMs`(#545)는 `PRIVACY_BLOCKED / SKIPPED`로 확정된 활성 시간이다. 분석 기록이 있고 보호한 시간이 없으면 0이다. "분석 안 됨" 시간의 일부이며 `activityTimeline`에는 넣지 않는다. 필수 동의가 없어 서버가 보호 처리한 관측도 포함하고, 미등록 메신저를 이탈로 센 시간은 뺀다.
  - 보호·분석 실패·처리 중과 첫 관측 전은 "분석 안 됨"인 빈 구간이다. 멈춘 시간은 빠지며, 제외 시간은 관련·무관·판단 보류나 할 일별 시간에 합산하지 않는다. 미등록 보호 메신저는 #383과 같이 무관 시간으로 센다.
  - 현재 Extension은 사용자가 제외한 사이트만 `EXCLUDED`로 보내고, 내부 페이지·사이트 권한 없음은 `PRIVACY_BLOCKED`다(#470·#476). 그 변경 전에 저장된 판정에는 두 경우가 `EXCLUDED`로 남아 있어 제외 사이트 시간에 포함될 수 있다.
  - 제목·앱 이름만 본 무관 판정(`APP_META`·`TAB_META`)은 실시간 이탈 정책처럼 `UNCERTAIN`으로 센다.
  - `activityTimeline`은 시간순이며 겹치지 않고, 맞닿은 같은 판정은 하나로 잇는다.
  - `goalFocusTimes`는 현재 할 일을 위치 순으로 모두(0ms 포함) 넣고, 중간에 교체된 할 일은 MATCHED 시간이 있을 때만 뒤에 붙인다. `matchedActiveMs`는 `RELATED + MATCHED` 구간만 더한다. 교체된 할 일 제목은 목표의 현재 이름이다.
- #418 구현: `interventionHistory: [{interventionId, type, status, deliveredAt, returnedAt, returnedPromptly}]`를 늘 돌려준다(전송 0건이면 빈 배열).
  - 첫 SENT receipt가 확인된 `OFF_TASK`·`BREAK_SUGGESTION`만 `deliveredAt`(첫 SENT 시각) 순으로 넣는다. `GOAL_ADD_PROMPT`는 넣지 않는다.
  - `returnedAt`: 오판 신고(`NOT_OFF_TASK`)가 아닌 `OFF_TASK`에만, 전송 이후 첫 `RELATED` 시각(전송 때 이미 관련 화면이면 전송 시각)을 넣는다. 다음 이탈 알림 전이어야 하고 사이에 멈춤이 없어야 한다. 아니면 null. 버튼 확인을 복귀로 추정하지 않는다.
  - `returnedPromptly`는 확인된 `returnedAt`이 첫 SENT 시각으로부터 30초 이하이면 true, 30초를 초과하면 false다(#450). 복귀가 확인되지 않은 이탈 알림, 오판 신고 및 휴식 제안은 null이다. 문구·화면 원문·URL·제목은 넣지 않는다.

`GET /api/v1/sessions`와 `GET /api/v1/reports/weekly`만 P1이며 나머지는 MVP 범위다. 제외 도메인 API는 현재 사용자 목록을 조회하고 전체 교체한다. 빈 배열은 전체 삭제이며, host는 소문자·IDNA ASCII·후행 점 제거 기준으로 정규화한다. 사용자당 최대 50개를 저장하고 scheme·port·path·query·fragment·페이지 내용은 저장하지 않는다.

## 세션 규칙

- 서버 저장 상태: `RUNNING`, `PAUSED`, `AUTO_PAUSED`, `AWAITING_END_CONFIRMATION`, `ENDING`, `ENDED`, `ABANDONED`.
- `DRAFT`는 서버 세션 생성 전 클라이언트 상태다. DB의 세션 상태 enum에 넣지 않는다. `ABANDONED` 후보도 별도 상태로 저장하지 않고 `RUNNING`의 생존 기준 시각으로 계산한다.
- `POST /api/v1/sessions`의 `timeZone`은 Desktop 기기의 IANA 이름을 받는다. 없거나 유효하지 않으면 `Asia/Seoul`을 사용하며, IP·VPN·WARP 주소로 추정하지 않는다. 서버 UTC `startedAt`과 확정한 `userTimeZoneSnapshot`으로 `studyDate`를 한 번 정한다.
- 시작·종료·일시정지 시각은 서버 UTC 시계로 확정한다. 활성 누적 시간은 Desktop monotonic clock의 값을 서버가 자신의 시계와 상태로 검증·확정한다. 사용자의 PC 벽시계 차이를 그대로 누적 시간으로 사용하지 않는다.
- `ENDED`와 `ABANDONED`는 최종 상태다.
- 한 사용자에게 `RUNNING`, `PAUSED`, `AUTO_PAUSED`, `AWAITING_END_CONFIRMATION`, `ENDING` 중인 활성 세션은 하나만 허용한다.
- 시간은 `targetDurationMs`와 `accumulatedActiveMs`를 기준으로 계산한다.
- MVP 세션 생성의 `targetDurationMs`는 필수 정수이며 `300000~43200000ms`(5~720분), `60000ms`(1분) 단위다. null·누락·범위 밖·분 단위가 아닌 값은 거절한다. 이전 무기한 세션 계약은 현재 MVP에 적용하지 않는다.
- MVP 대시보드의 첫 세션 설정은 `30분`, `1시간`, `2시간`, `직접 입력(5~720분)`이다.
- Heartbeat는 10초 간격으로 보낸다. 과거 `clientObservedAt`은 무시하고, 감소한 `accumulatedActiveMs`는 거절한다.
- 현재 RUNNING 구간의 첫 유효 heartbeat를 받기 전에는 `lastResumedAt`을 무신호 시간 계산 기준으로 사용한다. 최초 시작에서는 `lastResumedAt = startedAt`이다.
- 생존 기준은 현재 `RUNNING` 구간의 `lastResumedAt`과 마지막 유효 `lastHeartbeatAt` 중 최신 시각이다. 이전 실행 구간의 heartbeat 때문에 재개 직후 시간 초과로 판정하지 않는다.
- `PAUSED`·`AUTO_PAUSED`·`AWAITING_END_CONFIRMATION` 세션은 마지막 활동(시작·재개·heartbeat·일시정지 구간 시각 중 가장 늦은 값)부터 24시간이 지나면 서버가 `ABANDONED`(`endReason: HEARTBEAT_TIMEOUT`)로 정리한다(v0.1.2). 방치된 세션이 `SESSION_ACTIVE_EXISTS`로 새 세션을 계속 막지 않게 하기 위해서다.
- 기준 시각 뒤 60초 무신호는 후보, 총 180초 무신호는 `ABANDONED` 확정이다. 180초 전에 복구되면 후보를 해제한다. 확정 시 마지막 서버 검증 `accumulatedActiveMs`, `endReason: HEARTBEAT_TIMEOUT`, 서버 확정 시각 `endedAt`을 사용하고 미확인 시간을 더하지 않는다.
- 자동 종료 worker와 heartbeat는 같은 세션의 조건부 갱신·트랜잭션으로 경쟁을 처리한다. 확정 후 heartbeat는 `409 SESSION_ABANDONED`와 `details.currentStatus`, `details.endReason`을 반환하며, 클라이언트는 최신 상태를 조회한다.
- 클라이언트 관측 시각의 순서 비교와 서버 수신 시각의 생존 계산은 구분한다. `clientObservedAt` 비교용 저장값·같은 시각의 재전송 처리 등 아직 부족한 정의는 대조 기록의 구현 전 확인 항목을 따른다.
- Desktop 재실행으로 로컬 monotonic 기준점이 사라지면 서버의 마지막 확정 누적 시간만 사용하고 `AUTO_PAUSED`, `pauseReason: APP_RESTART`로 복구한다. 사용자가 명시적으로 재개하기 전에는 `RUNNING`으로 바꾸지 않는다.
- `ENDED` 이후 학습 요약 상태는 `QUEUED`, `GENERATING`, `READY`, `INSUFFICIENT_DATA`, `FAILED`를 사용한다. `ABANDONED`는 시간·리포트 집계에 포함하지만 자동 학습 정리 작업을 만들지 않는다.

일간 리포트와 홈 집중 달력은 세션 생성 시 고정한 `studyDate`에 `ENDED` 및 서버 확정 `ABANDONED`의 마지막 검증된 `accumulatedActiveMs`를 귀속한다. 자정을 넘어도 분할하지 않으며, 같은 날짜 합계가 60,000ms 이상일 때 달력에 포키를 표시한다. 진행 중 세션은 집계하지 않는다.

## 분석 결과 규칙

- 공개 `relation`은 `RELATED`, `UNRELATED`, `UNCERTAIN`, `EXCLUDED`, `PRIVACY_BLOCKED`를 사용한다. AI 관련성 판정값은 `RELATED`, `UNRELATED`, `UNCERTAIN`이며 `EXCLUDED`와 `PRIVACY_BLOCKED`는 AI 호출 전에 적용되는 정책 차단 상태다.
- AI 내부 `SUPPORTING`은 목표에 필요한 보조 학습 활동을 뜻하며 공개 `relation`에서는 `RELATED`로 매핑한다. `SUPPORTING`은 공개 상태 enum을 확장하지 않는다.
- `EXCLUDED`, `PRIVACY_BLOCKED`, `UNCERTAIN`은 HTTP 오류가 아닌 정상 분석 상태다.
- 관련성, 신뢰도, 판단 근거는 서로 다른 필드로 유지한다.
- 원본 화면과 카메라 영상은 기본 저장하지 않는다.
- `confidence < 0.6`인 관련성 결과는 `UNCERTAIN`으로 정규화한다. 2026-11-03 AI 계약의 베타 예외로 내부 AI 응답의 `promptVersion`이 `-uncalibrated`로 끝나고 `confidence: null`인 후보 판정만 수치 기준에서 제외한다. 버전을 이력에 남기며 confidence를 임의로 만들지 않는다. metadata만 근거인 UNRELATED는 이 예외에서도 이탈 시간에 포함하지 않는다.
- AI 장애·시간 초과는 HTTP 오류가 아니라 `relation: UNCERTAIN`, `confidence: null`, `reasonCode: ANALYSIS_UNAVAILABLE`로 응답한다. 베타까지 AI가 준비되지 않으면 서버가 임시 규칙 판정으로 대신할 수 있으며, 응답 형식·`reasonCode` 허용 목록·세션 고정 `policyVersion`은 같게 유지한다(2026-11-02 확정).
- `matchStatus`(2026-11-23 #319, DR-030): 확정 `RELATED`(`analysisStatus: COMPLETED`)일 때 할 일과 맞는 정도 `MATCHED` / `FAR` / `NOT_ENOUGH`, 그 밖은 `null`이다. #497부터 AI는 할 일 근거가 있을 때만 `RELATED`를 보낸다(`MATCHED` 또는 다른 공부 주제 `FAR`). 공부처럼 보여도 할 일과 맞는 근거가 부족하면 `UNCERTAIN`, 공부 자료가 아니고 할 일과도 맞지 않는다는 근거가 있으면 `UNRELATED`로 보낸다. 따라서 AI 응답에는 `RELATED + NOT_ENOUGH`가 없다(서버가 할 일 ID를 확인하지 못해 낮추는 경우만 남는다). POST 응답과 GET 이력 항목에 함께 담긴다. AI가 값을 보내지 않거나 허용 밖 값이면 판정은 유지하고 `null`로 둔다. 서버는 `analysis_runs.match_status`에 저장한다.
- `screenType`(#497, 제안·협의 중): Server→AI 분석 요청의 선택 필드로 `SHORT_VIDEO`만 허용한다. Extension이 전체 URL 대신 화면 유형만 보내고 Server가 그대로 전달하는 방식을 제안했다. AI는 수신을 먼저 지원하며, 값이 없어도 동작한다. 쇼츠라는 이유만으로 `UNRELATED`가 되지 않고, 할 일과 맞으면 `RELATED`다. Extension 전송·Server 전달과 Notion 명세 반영은 담당자 확인 후 확정한다.
- `offTaskCategory`(2026-11-28 #381, 재설계 B): 최종 `relation`이 `UNRELATED`일 때만 `VIDEO` / `SNS` / `COMMUNITY` / `SHOPPING` / `GAME` / `MESSENGER` / `NEWS` / `OTHER` 중 하나, 그 밖은 `null`이다. 서버가 요청의 `urlHost`(가장 구체적인 상위 도메인부터)·`appName`을 고정 목록과 맞춰 정하고 목록에 없으면 `OTHER`다. AI는 관여하지 않는다. `analysis_runs.off_task_category`에 카테고리만 저장하며 host·앱 이름은 저장하지 않는다. POST 응답과 GET 이력 항목에 함께 담긴다.
- 정책 `v2`(2026-11-21 #296, 2027-01-02 이전 새 세션 기본값)에서 `UNCERTAIN`(분석 장애 `ANALYSIS_UNAVAILABLE`, 앱 이름·탭 제목만 보고 낮춘 무관 판정 포함) 시간은 이탈 시간에 합산하지 않고, 현재 연속 이탈 구간을 끊지도 않는다. 구간은 멈췄다가 다음 `UNRELATED`에서 이어서 센다. 멈춘 동안에는 새 개입을 만들지 않고, 보류 전에 만든 아직 표시되지 않은 개입은 만료한다. `RELATED`는 구간을 끊는다. v2 연속 조건은 아래 표의 시간에 도달하면 충족하고, 반복 조건은 v1과 같다.
- 정책 `v3`(#698, 2027-01-02부터 새 세션 기본값)는 새 세션 시작 시 고정된다. 확정된 무관 구간은 전경 전환·재분석 후 20초 이내 또는 판단 보류 후 60초 이내에 이어진다. 공부 복귀 중에는 이탈·휴식 알림을 만들지 않고 15초에 구간을 닫는다. 보호·제외·미관찰·실행 중단은 즉시 구간을 닫는다.
- 같은 전경에서 연속 무관 판정 사이의 재분석 공백은 최대 5초까지 누적한다. 그 외 공백은 빼고 확정 이탈 시간만 센다. 끝난 구간 뒤 새 에피소드는 이전 관측 시각으로 소급하지 않는다. 반복 알림에서도 현재 병합 에피소드에 확정 이탈이 15초 이상 있어야 한다. 강도별 시간과 횟수 기준은 v2와 같다. 기존 receipt와 cooldown 규칙을 적용한다.
- 정책 `v1`(기존 진행 중 세션)에서 `UNCERTAIN` 시간은 이탈 시간에 합산하지 않고 현재 연속 이탈 구간을 끊는다. 이전의 30초 보류·이어붙이기 규칙은 새 세션에 사용하지 않는다. `EXCLUDED`·`PRIVACY_BLOCKED`·미관찰 시간도 연속 이탈을 이어붙일 근거가 아니다.
- `RELATED`가 확인되면 기존 이탈 구간과 카메라 알림 후보를 즉시 초기화한다. 15초 미만의 짧은 화면 전환은 이탈 구간으로 집계하지 않는다.
- 개입 조건은 아래 `v1` 표를 사용한다. 각 강도에서 연속 조건과 반복 조건 중 하나만 충족해도 후보가 된다. `초과`는 엄격한 `>`이며 경계값과 같은 시간에는 충족하지 않는다. 15초 미만 전환 제외와 신뢰도·세션·권한 검사를 먼저 적용한다.

| 강도 | 끊김 없는 UNRELATED 구간 | rolling 10분 안의 반복 조건 |
| --- | --- | --- |
| `GENTLE` | 180초 초과 | 60초 초과인 서로 다른 구간 3회 |
| `NORMAL` | 60초 초과 | 30초 초과인 서로 다른 구간 2회 |
| `ACTIVE` | 30초 초과 | 20초 초과인 서로 다른 구간 2회 |

- 같은 구간의 여러 heartbeat·분석 결과를 서로 다른 이탈 횟수로 중복 집계하지 않는다. rolling window 경계에서 구간을 포함하는 정확한 시각 기준은 Policy Engine 구현 전에 공통 계약에 명시한다.
- 서버 개입 cooldown은 `sessionId + interventionType`별 5분이며 알림이 실제 전송된 시점부터 계산한다. cooldown 동안 쌓인 후보를 만료 직후 그대로 전송하지 않고 새 관측에서 조건을 다시 평가한다.
- `확인했어` 뒤의 5분 재집중 구간은 Desktop UI 상태다. 타이머·세션·AI 판정을 바꾸거나 별도 서버 상태로 저장하지 않는다. 서버 cooldown의 시작 시각과 혼합하지 않는다.
- 서버가 세션 생성 시 현재 버전(`v3`. 이전 세션은 시작할 때 고정한 `v1`·`v2` 유지)을 `interventionPolicyVersion`에 고정하고 분석 기록·개입 이벤트에는 같은 값을 `policyVersion`으로 저장한다. 클라이언트가 임계값이나 버전을 임의 선택하지 않는다. 일시정지·재개·배포 뒤에도 진행 중 세션의 버전을 바꾸지 않는다.
- 기준은 2026-10-24 사용자 확정과 Notion `화면 분석` 5.2·5.3이다. 아직 이전 임계값·`focus-intervention-v1` 예시가 남은 Notion `AI 분석 계약` 7장과의 차이는 [대조 기록](NOTION_SYNC_AUDIT.md)에 남긴다.

## 분석 제외 도메인

- 제외 목록에는 URL 전체가 아니라 정규화한 `host`만 저장한다. path, query, fragment, 페이지 내용은 저장하지 않는다.
- 온보딩에서 분석 제외 사이트 설정 단계를 반드시 거친다. 사이트를 등록하거나 빈 배열로 건너뛰기를 선택하면 단계가 완료되고, 온보딩 뒤에도 설정에서 전체 목록을 조회·교체할 수 있다.
- `PUT /api/v1/users/me/analysis-excluded-domains`는 전체 교체 방식이며 빈 배열은 목록 전체 삭제를 뜻한다.
- 제외 목록은 사용자별 최대 50개다.
- 제외 도메인에서는 화면 DOM·OCR·AI 콘텐츠 분석을 중단하지만 타이머는 유지한다. 카메라 동의와 권한이 유효하면 로컬 카메라 분석은 계속할 수 있다.

## 학습 정리와 리포트

- 학습 정리는 세션 종료와 분리된 비동기 작업이다. 생성 실패가 `ENDED` 확정이나 세션 리포트 조회를 막지 않는다.
- 학습 정리 응답과 저장 JSON은 `overview`, `keyConcepts`, `nextStartPrompt`만 사용한다. `reviewQuestions`와 자동 퀴즈는 MVP에서 사용하지 않는다.
- `keyConcepts`는 `{ name, briefExplanation, sessionEvidence }` 객체 배열로 최대 5개다. 설명과 근거는 확정된 세션 근거 범위만 사용하고 원문·URL·코드·개인정보를 포함하지 않는다. 전체 정리 결과는 1,200자 이하다. 서로 다른 근거가 2개 미만이면 추측으로 채우지 않고 `INSUFFICIENT_DATA`를 반환한다.
- `learningSummaryStatus`는 HTTP 오류 코드가 아니라 정상 응답의 업무 상태다.
- (#288 구현, 2026-11-19) `POST /sessions/{id}/end`로 ENDED가 확정되면 정리 행이 `QUEUED`로 생긴다. 종료 30초 뒤 입력을 고정하고 근거 2개 미만이면 `INSUFFICIENT_DATA`, AI 실패는 1분·5분 뒤 재시도하고 세 번째 실패에서 `FAILED`다. AI가 근거를 공급하기 전까지는 `INSUFFICIENT_DATA`로 끝난다.
- 집중 달력은 세션 시작 시 확정한 `studyDate`를 기준으로 집계한다. 자정을 넘긴 세션도 시작일 하나에 귀속한다.
- 세션용 migration에서 `learning_sessions.study_date`는 처음부터 `DATE NOT NULL`로 만든다. 출시 전 신규 세션 모델의 기존 기록 백필은 하지 않는다. 이 결정 자체로 기존 DB나 테스트 데이터를 삭제하지 않는다.
- 달력 집계에는 종료가 확정된 `ENDED`, `ABANDONED` 세션만 포함하고, `ABANDONED`는 마지막 서버 확정 누적 시간만 사용한다.
- `totalActiveMs >= 60000`인 날짜만 학습 활동일로 표시한다.

하루 목표(2026-11-27 #374): 세션 시작 때 사용자 `dailyTargetMs`를 `learning_sessions.daily_target_ms_snapshot`에 고정한다(도입 전 세션은 NULL이며 판정 때 기본 60분). 달력 `days[].dailyTargetAchieved`는 그날 확정 세션 합계가 그날 첫 세션(시작 시각, 같으면 ID 순)의 고정 목표 이상이면 true다. 목표를 바꿔도 지난 날짜의 결과는 바뀌지 않는다.

`GET /api/v1/reports/progress?date=YYYY-MM-DD`(#374, Desktop·`X-Device-Id`): `date`가 없으면 가장 최근 세션의 시간대(없으면 Asia/Seoul) 기준 오늘이다. 응답 `{ date, today: { totalActiveMs, dailyTargetMs, achieved }, week: { weekStart(월요일), totalActiveMs, weeklyTargetMs | null, dailyTotals: [{ date, totalActiveMs }] × 7 }, streak: { currentDays, longestDays } }`. 확정 ENDED·ABANDONED 세션만 집계하고 진행 중 세션은 Desktop이 더해 보여 준다. `today.dailyTargetMs`는 그날 첫 세션의 고정 목표, 그날 기록이 없으면 지금 설정값이다. 연속 기록은 어제까지 이어진 달성 일수에 오늘 달성을 더하고, 최장 기록은 기준일까지 전체다. 잘못된 date 400 `VALIDATION_ERROR`, Extension 403 `SESSION_QUERY_FORBIDDEN`.

`GET /api/v1/reports/patterns?days=7|30&timeZone=Asia/Seoul`(#420, Desktop·`X-Device-Id`): 응답 `{ sessionCount, timeSlots: [{ weekday 1(월)~7(일), slot 0~6, relatedMs, judgedMs }], goalTypes: [{ label, relatedMs, judgedMs }], firstOffTaskMs: (ms|null)[], previousFirstOffTaskMs: (ms|null)[], firstOffTaskHistogram: [{ minute, count }] }`.
- 기간은 `timeZone`의 오늘을 포함한 `days`일, 비교 기간은 그 앞의 같은 길이다. 세션은 고정 `studyDate`로 기간에 넣고 확정 ENDED·ABANDONED만 센다(`sessionCount`는 현재 기간).
- `slot`은 0–6·6–9·9–12·12–15·15–18·18–21·21–24시. 판정 구간을 `timeZone` 현지 경계에서 나눈다. `judgedMs`는 관련+무관이며 판단 보류·분석 안 됨·멈춤은 빠진다. 시간이 있는 칸만 한 행씩 준다. 표시 하한(30분)은 Desktop이 적용한다.
- 첫 이탈 표본: 분석 기록이 있는 회차 중 최근 최대 10회, 오래된 순. 첫 무관 구간 시작까지의 활성 경과(멈춤 제외)이고, 무관 판정이 없으면 `null`, 분석 기록이 없는 회차는 생략한다.
- `firstOffTaskHistogram`(#545)은 현재 기간의 분석 기록이 있는 모든 회차를 센다. `minute`은 첫 이탈까지의 활성 경과(ms)를 60000으로 나눠 반올림한 값, `count`는 그 분에 처음 이탈한 회차 수다. 이탈이 없는 회차는 빼고 `minute` 오름차순이며 없으면 `[]`다.
- `goalTypes`(#478)는 회차의 첫 번째 할 일 문장을 서버의 단어 규칙으로 `문제 풀이`·`강의·영상`·`읽기·정리`·`코딩`·`기타` 중 하나로 나눠 `relatedMs`·`judgedMs`를 합친 것이다. 판정 시간이 있는 종류만 `judgedMs`가 큰 순서로 주고, 분류 결과는 저장하지 않는다. 표시 하한(1분)은 Desktop이 적용한다. `reminder`는 아직 내려주지 않는다. 세션 ID·목표 원문·화면 정보는 넣지 않는다.
- 잘못된 days·timeZone 또는 누락 400 `VALIDATION_ERROR`, Extension 403 `SESSION_QUERY_FORBIDDEN`.

- #419: `GET /api/v1/reports/daily` 응답에 `relatedDurationMs`·`unrelatedDurationMs`·`uncertainDurationMs`를 더한다. 그날 종료 회차를 회차 요약(#417)과 같은 기준으로 계산한 합이며 멈춤은 빠진다. 분석 기록이 있는 회차가 없으면 생략한다. 화면은 `totalActiveMs`에서 세 값의 합을 뺀 시간을 분석 안 됨으로 본다.
- #419: 회차 요약·일간 판정 시간은 보호한 미등록 메신저(#383, `messengerScope=OTHER`)를 실시간 정책처럼 `UNRELATED`로 센다.

`GET /api/v1/reports/daily?date=YYYY-MM-DD`의 `sessions[]` 항목은 다음 형태로 맞춘다. 날짜는 고정한 `studyDate`이며 조회 시점의 시간대로 재배정하지 않는다. API의 기존 `REVIEW` 상태를 구현 완료로 바꾸지는 않는다.

```json
{
  "sessionId": "1",
  "goalTextSnapshot": "Spring Security 공식 문서 학습",
  "startedAt": "2026-10-24T03:00:00Z",
  "endedAt": "2026-10-24T03:30:00Z",
  "accumulatedActiveMs": 1800000
}
```

`endedAt`의 공개 타입은 `string | null`로 두되, 일간 집계 대상은 `ENDED`와 확정된 `ABANDONED`만 유지한다. null 허용이 진행 중 세션을 포함한다는 뜻은 아니다. 2026-10-25 재확인한 Notion 일간 API에도 위 5개 항목 필드가 반영돼 있다. `meta.requestId` 표기와 공통 성공 래퍼의 차이는 대조 기록에서 별도로 추적한다.

## 재시도와 속도 제한

- `401`: 토큰 갱신은 single-flight로 처리하고 원 요청은 최대 한 번 재시도한다.
- GET의 네트워크 오류·`503`·`504`: 1초, 3초 간격으로 최대 두 번 재시도한다.
- 상태 변경 요청은 같은 `Idempotency-Key`가 있을 때만 안전하게 재시도한다.
- 분석 요청 중복 방지는 `clientRunId`를 사용한다.
- `429 TOO_MANY_REQUESTS`에는 `Retry-After`를 반환한다.
- IP 보호 한도는 학교·시연장처럼 여러 사용자가 하나의 NAT IP를 공유하는 환경을 기준으로 잡는다(v0.1.2 상향).
- `426 APP_UPDATE_REQUIRED`는 재시도하지 않는다. Desktop은 업데이트 안내로 보낸다.

| 대상 | 기준 | 제한 |
| --- | --- | --- |
| Google 로그인 교환 | IP 보호 + installationId | IP 10분당 600회 + 설치별 10분당 5회 |
| Refresh Token 갱신 | IP 보호 + 유효 token의 userId/deviceId | IP 10분당 600회 + 갱신 전용 분당 60회 |
| 연결 코드 발급 | userId + Desktop deviceId | 10분당 3회 |
| 연결 코드 입력 | IP 보호 + Extension installationId | IP 10분당 600회·IP당 설치 128개 + 설치별 10분당 10회 |
| 분석 요청 | sessionId + deviceId | 분당 40회 |
| 일반 인증 API | userId + deviceId | 분당 180회 |

## 공통 오류 코드

상세 조건과 HTTP 상태는 Notion `공통 Error Code`를 따른다. 현재 공통 코드 집합은 다음과 같다.

```text
AUTH_ACCESS_TOKEN_EXPIRED
AUTH_RELOGIN_REQUIRED
AUTH_TOKEN_REUSE_DETECTED
AUTH_OAUTH_REAUTH_REQUIRED
AUTH_DEVICE_LIMIT_EXCEEDED
DEVICE_NOT_FOUND
LINK_001_INVALID_FORMAT
LINK_006_CODE_MISMATCH
LINK_002_EXPIRED
LINK_003_ALREADY_USED
LINK_004_ATTEMPTS_EXCEEDED
LINK_005_CANCELLED
LINK_TOKEN_REVOKED
PROFILE_NICKNAME_INVALID
PROFILE_NICKNAME_DUPLICATE
GOAL_TEXT_INVALID
GOAL_ANALYSIS_UNAVAILABLE
GOAL_ANALYSIS_TIMEOUT
GOAL_NOT_FOUND
GOAL_UPDATE_BLOCKED
SESSION_ACTIVE_EXISTS
SESSION_STATE_INVALID
SESSION_VERSION_CONFLICT
SESSION_NOT_FOUND
SESSION_START_REQUIREMENT_MISSING
SESSION_IDEMPOTENCY_REQUIRED
SESSION_HEARTBEAT_INVALID
SESSION_ABANDONED
LINK_007_INSTALLATION_ALREADY_LINKED
APP_UPDATE_REQUIRED
ANALYSIS_SERVICE_UNAVAILABLE
VALIDATION_ERROR
IDEMPOTENCY_CONFLICT
TOO_MANY_REQUESTS
INTERNAL_ERROR
SERVICE_UNAVAILABLE
REQUEST_TIMEOUT
```

TypeScript 공유 타입은 `packages/shared-types`에서 관리한다. Spring DTO와 AI 입력 스키마는 각 서버에서 런타임 검증을 별도로 수행한다.

분석 입력 검증 보완(PR172 재리뷰): `CHROME_DOM`은 본문이 없어도 metadata가 있으면 유효한 urlHost가 필요하다. observedAt의 기기/서버 시각 차이는 허용하되 DB 유한 timestamp 저장 범위 밖 값은400 VALIDATION_ERROR이며 저장·AI 호출을 하지 않는다.

### 최소 앱 버전 (v0.1.2, `docs/APP_VERSION_CHECK.md`)

- `426 APP_UPDATE_REQUIRED`(retryable false): `X-FocusOn-App-Version`(MAJOR.MINOR.PATCH)이 서버 설정 `FOCUSON_MINIMUM_APP_VERSION`보다 낮을 때 반환한다. `details: { "minimumAppVersion": "<설정값>" }`.
- 설정값이 비어 있으면 검사하지 않는다. 헤더가 없거나, 둘 이상이거나, 형식이 틀리면 통과한다(v0.1.0 Desktop·Extension 보호).
- 검사 대상은 `/api/v1/**`이며 `RequestIdFilter` 뒤·Spring Security 앞에서 판정하므로 401보다 먼저 나온다.
- 면제: `OPTIONS`, `POST /api/v1/auth/logout`, `DELETE /api/v1/users/me`, `/actuator/health`. `POST /api/v1/auth/refresh`는 검사 대상이며 426이면 refresh token을 회전하지 않는다(`docs/APP_VERSION_CHECK.md`).

### 목표 AI 호출 제한 (v0.1.2)

- 목표 질문(`clarify`)·프로필(`POST /goals`) AI 호출은 1회당 헤더·본문을 합쳐 18초 deadline이며, 일시 오류(AI 502/503 `retryable: true`, 504, timeout)만 최대 1회 재시도한다(최악 약 37초, nginx 60초 안).
- 목표 질문 답변의 `question`·`answer`는 각각 최대 500자다(AI와 동일). 초과는 AI 호출 전 `400 VALIDATION_ERROR`다.
- 영어 목표 판별은 전 구간 `한글(\p{IsHangul}) 없음 && ASCII 영문([A-Za-z]) 있음`이다. 서버 기본값은 영어 목표 100자 허용(`FOCUSON_ENGLISH_GOALS_100_ENABLED=true`)이다.
