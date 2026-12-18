# Desktop 기능 기획서

## 기본 정보

- 기능명: 최소 앱 버전 검사 (업데이트 필요 안내)
- 기능 ID: MIN-APP-VERSION
- 담당 영역: Frontend(`apps`) · 서버 구현은 Backend 담당(계약서만 전달)
- 대상 앱: Desktop
- 작성자: 허재원 (`ja2x0n`)
- 작성일: 2026-12-18
- 우선순위: MVP - 기본
- 관련 Issue: #653
- 예정 Branch: `feat/653-min-app-version`
- 관련 Notion·Figma: 없음. 해당 화면 시안이 없어 `fo-base` 공통 토큰과 기존 자동 업데이트 모달(`update-modal.css`)을 그대로 쓴다.

## 기능 목적

- 사용자의 문제: 서버 계약이 바뀐 뒤 너무 오래된 앱은 요청이 조용히 실패한다. 서버가 오류만 돌려주면 앱은 "문제가 생겼어요"만 보여 줄 수 있어 업데이트로 이어지지 않는다.
- Desktop에서 제공할 가치: 앱이 모든 서버 요청에 자기 버전을 보내고, 서버가 "이 버전은 너무 낮다"고 답하면(`426 APP_UPDATE_REQUIRED`) 앱 전역에 '업데이트가 필요해요' 안내를 띄워 기존 자동 업데이트(확인 → 다운로드 → 재시작)로 바로 이어 준다.
- 왜 첫 공개 릴리스 전에 넣나: 헤더를 보내는 앱만 나중에 차단·안내할 수 있다. 헤더를 보내지 않는 앱은 서버가 구분할 수 없어 영영 막을 수도, 안내할 수도 없다.

## 조사 결과 (2026-12-18, `origin/dev` 14b6de47 기준)

1. **서버 호출 경로**: Desktop의 모든 서버 요청은 `AuthApiClient.call()` 한 곳을 지난다. 예외는 `logout()`(자체 `fetch`)뿐이다. `Authorization`은 `call()`의 `headers`에서 붙고(`auth-api.cts`), `AuthService.authorizedRequest()`가 토큰 갱신·GET 재시도를 감싼다. 앱 버전은 `app.getVersion()`(`index.cts`)이고 패키지 앱에서는 빌드 시 동기화된 `package.json` 버전이다(릴리스 워크플로가 태그로 맞춤). 현재 `0.1.0`.
2. **서버의 기존 호환 장치**: 없다. `server/src/main`에서 버전 헤더·`426`·`UPGRADE`·버전 검사 필터를 찾지 못했다(`426`은 테스트 개수 문서에만 나온다). 공통 오류 형식은 `{ code, message, retryable, retryAfterSeconds, requestId, details }`(`ApiErrorResponse`)이고 코드는 `ApiErrorCode` enum이다. 요청마다 `RequestIdFilter`(최우선)가 `requestId`·`traceId`를 붙이고, 인증은 `ApiSecurityConfiguration`의 Security 필터 체인이다. 요청 헤더는 `Authorization`·`X-Device-Id`·`X-Trace-Id`·`Idempotency-Key`·`If-Match-Version`만 쓴다.
3. **자동 업데이트 연결 지점**: `AppUpdaterController`(`app-updater.cts`)가 `electron-updater`를 감싸 `IDLE → CHECKING → AVAILABLE → DOWNLOADING → DOWNLOADED`를 관리하고 `app:update:state-changed`로 Renderer에 보낸다. `update-schedule.cts`는 패키지 앱에서만 시작 5초 뒤·4시간마다 확인을 부른다. 모달은 `shared/ui/UpdateModal.tsx`(`app/layout.tsx` 전역, `/floating` 제외). 개발 실행(`!isPackaged`)은 드라이버가 없어 확인이 일어나지 않는다. 릴리스 대상은 `electron-builder.yml`의 GitHub `What-a-move/FocusOn`.
4. **Extension**: 서버를 직접 호출한다(`apps/extension/shared/api/api-client.ts`가 `fetch`로 `${baseUrl}/api/v1/...`). Desktop을 거치지 않는다. 이번 범위에서 Extension은 헤더를 보내지 않고, 서버는 헤더 없는 요청을 막지 않으므로 영향이 없다. 서버 CORS 허용 헤더에도 새 헤더가 없으므로 Extension이 보내려면 CORS 변경이 필요하다(이번에 하지 않음).
5. **배포**: `server/scripts/deploy_ec2.sh backend`는 DB 백업·복원 확인 뒤 `docker compose up -d --build backend`를 실행한다. 이미지는 옛 컨테이너가 응답하는 동안 빌드되지만, 이후 컨테이너를 교체한다(최대 30초 graceful 종료 → 새 Spring·Flyway 기동). 인스턴스는 한 개고 blue-green이 없어 **무중단이 아니다**(끊기는 시간은 측정하지 않음). 배포 스크립트는 `/actuator/health`를 5초 간격 최대 30회(150초) 기다린다. 앱 쪽 재시도는 GET만 1초·3초 간격 2회로 약 4초를 덮고, POST·PUT 등은 자동 재전송하지 않는다. 설정 값을 바꾸면 컨테이너 재시작이 필요하므로 같은 끊김이 생긴다. nginx 설정은 저장소에 없어 502 응답 모양은 확인하지 못했다.

## 설계

### 계약 (제안, 서버 계약서는 `docs/APP_VERSION_CHECK.md`)

- 요청: Desktop이 `X-FocusOn-App-Version: x.y.z`를 서버 요청마다 보낸다(예: `0.2.0`). 값은 `MAJOR.MINOR.PATCH` 숫자 세 개만 보낸다. 형식이 맞지 않는 빌드 버전이면 헤더를 보내지 않는다. 서버가 아닌 곳(Google, PostHog, GitHub)에는 보내지 않는다.
- 판정: 서버가 설정값 `minimumAppVersion`보다 낮은 버전이면 `HTTP 426` + 공통 오류 형식의 `code: "APP_UPDATE_REQUIRED"`, `retryable: false`, `details.minimumAppVersion`을 돌려준다.
- **헤더가 없거나 형식이 틀린 요청은 막지 않는다.** 이유: 이 헤더가 생기기 전에 배포된 앱(`v0.1.0`은 자동 업데이트도 헤더도 없다)과 Extension은 헤더가 없다. 이들을 막으면 업데이트 수단이 없는 사용자가 앱을 쓸 수 없게 된다. 이런 앱은 이 장치로 옮길 수 없고, 수동 설치로만 갱신된다.
- 비교: semver 숫자 비교(`MAJOR`, `MINOR`, `PATCH` 순). 설정값이 비어 있으면 검사를 끈다.

### Desktop

1. `AuthApiClient`에 `appVersion`과 `onUpdateRequired` 콜백을 주입한다(`electron`을 가져오지 않아 Node 테스트에서 그대로 쓴다). `call()`과 `logout()` 둘 다 헤더를 붙인다.
2. 응답이 `426`이면 본문이 JSON이 아니어도(프록시 HTML 등) `APP_UPDATE_REQUIRED`로 돌려준다. 앱 안에서 난 `LOCAL_*` 오류와 서버가 보낸 코드를 구분한다.
3. **한 번 426을 받으면 앱을 다시 켤 때까지 서버 요청을 보내지 않고** 같은 오류를 바로 돌려준다(폭주 방지, 하트비트·분석·중재 폴링·복구가 모두 같은 클라이언트를 지난다). 계정 삭제(`DELETE /api/v1/users/me`)와 `logout()`은 막지 않는다. `APP_UPDATE_REQUIRED`는 GET 재시도 대상(`TRANSIENT_CODES`)과 재로그인 오류(`isReloginError`)가 아니므로 재시도하지 않고 로그인 정보를 지우지 않는다.
4. 첫 426이면 `AppUpdaterController.markUpdateRequired(minimumAppVersion)`을 부른다. 스냅샷에 `required: boolean`이 생기고, 즉시 업데이트 확인을 시작한다.
5. 업데이트 필요 상태에서는 모달을 닫을 수 없고(`나중에`·`Esc` 없음) 아래 상태를 보여 준다. 서버가 보낸 `minimumAppVersion`보다 낮은 업데이트만 찾으면 "찾지 못함"으로 본다.
6. 릴리스 페이지 열기: 인자 없는 IPC `app:update:open-release`. URL은 Main이 고정값(`https://github.com/What-a-move/FocusOn/releases/latest`)으로 연다. Renderer는 URL을 보내지 않는다.
7. `errorText()`에 `APP_UPDATE_REQUIRED`를 추가해 모달 밖 화면의 인라인 오류도 같은 말로 안내한다.
8. 로그: 새 event 이름을 만들지 않는다. 요청 실패는 기존 `api.request.fail`(`status: 426`, `code`), 상태 전환은 `state.transition`을 쓴다. 로거 허용 필드에 `appVersion`·`minimumAppVersion`을 추가하고 숫자 세 조각이 아니면 버린다.

### 화면 상태 (업데이트 필요 모드, 닫기 없음)

| 상태 | 제목 | 본문 | 버튼 |
| --- | --- | --- | --- |
| 새 버전 있음(`AVAILABLE`) | 업데이트가 필요해요 | 이 버전은 더 이상 쓸 수 없어요. 업데이트하면 바로 이어서 쓸 수 있어요. | 지금 업데이트 |
| 확인 중(`CHECKING`) | 업데이트가 필요해요 | 새 버전을 확인하고 있어요. | 확인 중... (비활성) |
| 새 버전 못 찾음(`IDLE`, 개발 실행 포함) | 업데이트가 필요해요 | 새 버전을 아직 찾지 못했어요. 릴리스 페이지에서 직접 받아 주세요. | 다시 확인 · 릴리스 페이지 열기 |
| 확인 실패(`ERROR` `UPDATE_CHECK_FAILED`) | 업데이트가 필요해요 | 새 버전을 확인하지 못했어요. 인터넷 연결을 확인하거나 릴리스 페이지에서 직접 받아 주세요. | 다시 확인 · 릴리스 페이지 열기 |
| 다운로드·설치 실패 | 업데이트를 완료하지 못했어요 | 기존 문구 | 다시 시도 · 릴리스 페이지 열기 |
| 다운로드 중·완료 | 기존과 같음 | 기존과 같음 | 기존과 같음 |

버튼은 기존 `.fo-button`(단색+아래 두께)을 그대로 쓰고 새 색·그라데이션·아이콘을 만들지 않는다. 포키 이미지는 기존 파일만 쓰고 모양을 바꾸지 않는다(필요한 상태: 걱정 `poki-worried`, 확인 중 `poki-thinking`).

## macOS 권한 및 시스템 기능

- 필요한 권한: 없음. 릴리스 페이지는 기본 브라우저로 연다.

## 데이터 및 IPC/API

- Renderer 입력: 없음(릴리스 열기 IPC도 인자 없음).
- Main 또는 Preload 전달값: `UpdateSnapshot`에 `required: boolean` 추가(`parseUpdateSnapshot`이 검증). `UpdatesApi.openReleasePage()` 추가.
- Server·AI 요청 여부: 모든 서버 요청에 헤더가 붙는다. 새 엔드포인트는 없다.
- 저장 데이터: 없음(426 상태는 메모리에만 두고 앱을 다시 켜면 초기화).
- 분석 제외 대상: 해당 없음.

## 예외 처리

| 상황 | 사용자에게 보여줄 내용 | Desktop 처리 |
| --- | --- | --- |
| 서버가 426 + `APP_UPDATE_REQUIRED` | 업데이트가 필요해요 모달 | 상태 래치, 이후 서버 요청 차단, 업데이트 확인 시작 |
| 426인데 본문이 JSON이 아님 | 위와 같음 | 같은 코드로 처리 |
| 헤더 버전 형식 오류(빌드 버전이 semver 아님) | 없음 | 헤더 생략, 일반 요청 |
| 서버가 헤더를 모르는 구버전 | 없음 | 영향 없음 |
| 릴리스 페이지 열기 실패 | 모달 유지 | `WARN` 로그, 다시 누를 수 있음 |
| 업데이트 확인 중 오프라인 | 확인 실패 상태 | 다시 확인·릴리스 페이지 |

## 보안·개인정보

- 헤더 값은 앱 버전 숫자뿐이다. 계정·기기 정보가 아니다.
- 로그에는 코드(`APP_UPDATE_REQUIRED`)와 버전 숫자만 남긴다. URL·토큰·본문은 남기지 않는다.
- 릴리스 URL은 Main 고정값이라 Renderer가 임의 주소를 열 수 없다.

## 롤아웃 순서

1. 이 PR을 포함한 앱을 릴리스한다(헤더 전송 시작).
2. 백엔드가 검사 필터를 배포한다. 설정값이 비어 있으면 아무도 막히지 않는다.
3. 막아야 하는 버전이 생기면 설정값을 올리고 백엔드를 재시작한다(재시작 동안 끊김).
4. QA 빌드도 `package.json` 버전을 보내므로 설정값을 올릴 때 QA 버전도 확인한다.

## 완료 조건

- [x] 기획 내용 확인
- [ ] 헤더 전송·426 처리·헤더 없음 영향 없음·버전 비교·래치 테스트
- [ ] `test:electron`·`tsc --noEmit`·`lint` 통과
- [ ] 상태별 라이트·다크 캡처(`FocusOn-design/captures/min-app-version/`)와 사용자 디자인 확인
- [ ] 서버 계약서·백엔드 전달 메시지
