# 최소 앱 버전 검사 서버 계약 (제안)

Desktop #653. 백엔드 확인 전이라 `제안`이다. Notion 정본은 확인하지 못했다. Desktop 쪽은 구현되어 있고, 서버 구현은 Backend 담당이다.

## 목적

너무 오래된 Desktop 앱의 요청을 서버가 구분해 앱이 '업데이트가 필요해요'를 띄우게 한다.

## 요청 헤더

| 헤더 | 값 | 보내는 곳 |
| --- | --- | --- |
| `X-FocusOn-App-Version` | `MAJOR.MINOR.PATCH` (예: `0.2.0`) | Desktop이 서버로 가는 모든 요청 |

- 값은 숫자 세 개를 `.`로 이은 형식만 보낸다(각 1~6자리). `-beta` 같은 접미사가 있는 빌드는 헤더를 보내지 않는다.
- Extension은 보내지 않는다(서버를 직접 호출하고, CORS 허용 헤더에도 없다).

## 판정 규칙

1. 설정값 `minimumAppVersion`이 비어 있으면 검사하지 않는다.
2. 헤더가 없거나, 둘 이상이거나, 형식이 맞지 않으면 **막지 않는다**(통과). 이유: 이 헤더가 생기기 전 앱(`v0.1.0`은 헤더도 자동 업데이트도 없다)과 Extension은 헤더가 없다. 막으면 업데이트 수단이 없는 사용자가 앱을 못 쓴다.
3. 헤더 버전이 `minimumAppVersion`보다 **낮으면** 426으로 거절한다. 같거나 높으면 통과한다.
4. 비교는 `MAJOR`, `MINOR`, `PATCH`를 숫자로 차례로 비교한다. 문자열 비교가 아니다(`0.10.0 > 0.9.0`).
5. `minimumAppVersion` 설정값 형식이 틀리면 서버 기동 시 실패시키거나 검사를 끈다(백엔드가 정한다). 요청마다 500을 내지 않는다.

## 적용 범위와 필터 위치

- `/api/v1/**`만 검사한다. `/actuator/health`는 검사하지 않는다.
- **면제:** `POST /api/v1/auth/logout`, `DELETE /api/v1/users/me`. 오래된 앱도 로그아웃과 계정 삭제는 할 수 있어야 한다.
- 필터는 `RequestIdFilter` 뒤(그래야 `requestId`·`traceId`가 있다), **Spring Security 앞**에 둔다. 인증 뒤에 두면 토큰이 만료된 옛 앱이 401 `AUTH_RELOGIN_REQUIRED`를 받아 로그아웃되고 업데이트 안내를 못 본다.
- 검사는 어떤 상태 변경(토큰 회전, DB 쓰기, 멱등 키 저장)보다 먼저 한다. `/api/v1/auth/refresh`도 검사 대상이므로, 426일 때 refresh token을 회전하면 안 된다.

## 응답

HTTP `426 Upgrade Required`, 공통 오류 형식(`ApiErrorResponse`)이다.

```json
{
  "code": "APP_UPDATE_REQUIRED",
  "message": "앱을 업데이트해 주세요.",
  "retryable": false,
  "retryAfterSeconds": null,
  "requestId": "req_0123456789abcdef0123456789abcdef",
  "details": { "minimumAppVersion": "0.2.0" }
}
```

- `ApiErrorCode`에 `APP_UPDATE_REQUIRED(HttpStatus.UPGRADE_REQUIRED, "앱을 업데이트해 주세요.", false)`를 추가한다.
- 본문은 `ApiSecurityConfiguration.writeError`와 같은 방식으로 쓰고, `RequestIdFilter.ERROR_CODE_ATTRIBUTE`를 설정해 `SafeApiLog`에 코드가 남게 한다.
- `details.minimumAppVersion`은 설정값 그대로다. Desktop은 형식이 맞을 때만 쓴다.
- 로그에는 코드와 두 버전 숫자만 남기고 헤더 외 값은 넣지 않는다.

## 설정 위치

- `application.properties`: `focuson.app.minimum-version=${FOCUSON_MINIMUM_APP_VERSION:}` (빈 값 = 끔)
- `server/docker-compose.yml`의 `backend.environment`에 `FOCUSON_MINIMUM_APP_VERSION: ${FOCUSON_MINIMUM_APP_VERSION:-}`를 추가한다. 이 파일은 환경 변수를 하나씩 나열하므로 추가하지 않으면 `.env` 값이 컨테이너에 닿지 않는다.
- 값을 바꾸려면 backend 재시작이 필요하다.

## 테스트 항목

| 헤더 | 설정값 | 기대 |
| --- | --- | --- |
| 없음 | `0.2.0` | 통과 |
| `0.1.0` | 빈 값 | 통과 |
| `0.1.0` | `0.2.0` | 426 `APP_UPDATE_REQUIRED`, `details.minimumAppVersion=0.2.0` |
| `0.2.0` | `0.2.0` | 통과 |
| `0.10.0` | `0.9.0` | 통과 |
| `0.9.0` | `0.10.0` | 426 |
| `1.0.0` | `0.99.99` | 통과 |
| `1.0`, `1.0.0-beta`, `v1.0.0`, `abc` | `0.2.0` | 통과(형식 오류는 없는 것으로 본다) |
| 헤더 두 개 | `0.2.0` | 통과 |
| `0.1.0` + 만료된 Bearer | `0.2.0` | 401이 아니라 426 |
| `0.1.0` + `POST /auth/refresh` | `0.2.0` | 426, refresh token 회전 없음 |
| `0.1.0` + `POST /auth/logout`, `DELETE /users/me` | `0.2.0` | 통과 |
| `0.1.0` + `/actuator/health` | `0.2.0` | 200 |
| 426 응답 | - | `X-Trace-Id` 응답 헤더와 `requestId` 포함 |

Desktop도 같은 벡터로 비교 함수를 검증한다(`apps/desktop/tests/electron/app-version.test.cjs`).

## 롤아웃 순서

1. Desktop PR #653을 포함한 앱을 릴리스한다(헤더 전송 시작).
2. 백엔드가 검사 필터와 설정을 배포한다. 설정값이 비어 있으므로 아무도 막히지 않는다.
3. 막아야 할 버전이 생기면 `FOCUSON_MINIMUM_APP_VERSION`을 올리고 backend를 재시작한다.
4. 값을 올리기 전에 새 버전이 GitHub Release에 올라가 있어야 한다. 없으면 앱은 '새 버전을 찾지 못했어요'와 릴리스 페이지 안내만 보인다.
5. QA 빌드도 `package.json` 버전을 보낸다. 값을 올릴 때 QA 앱 버전도 확인한다.

## 알려진 한계

- 이 헤더를 보내는 앱부터만 안내할 수 있다. 그 전 앱(`v0.1.0`)은 막을 수도 안내할 수도 없고 수동 설치로만 갱신된다.
- 배포(`server/scripts/deploy_ec2.sh backend`)는 단일 컨테이너 교체라 무중단이 아니다. 재시작 구간의 끊김은 측정하지 않았다. 앱은 GET만 1초·3초 간격으로 2회 다시 보내고(약 4초) POST·PUT은 다시 보내지 않는다.
- Desktop은 426을 한 번 받으면 앱을 다시 켤 때까지 서버 요청을 보내지 않는다. 서버 설정값을 낮춰도 이미 막힌 앱은 재시작해야 풀린다.
