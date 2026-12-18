# Extension 개발 중 오류 보고서

> Extension 오류는 Chrome 버전, 권한, 탭 상태를 포함해 재현 가능한 정보로 기록한다.
> URL의 토큰, 개인 데이터, 페이지 본문 원문은 기록하지 않는다.

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: concurrent-refresh-reuse
- 기능명: Extension 인증 토큰 갱신
- 담당 영역: Frontend(`apps`)
- 대상 앱: Chrome Extension
- 발생 일시: 2026-11-16 (수정일 기준. 실제 Chrome에서 발생한 시각은 확인하지 못함)
- 작성자: jae1
- 심각도: 높음 (발생하면 서버가 연결을 폐기해 Extension 연결이 갑자기 풀림)
- 상태: 해결 (실제 Chrome 재현은 못 함, 단위 테스트로만 확인)
- 관련 Issue·PR: Issue #263, PR #264

## 오류 제목

- 팝업과 service worker가 Access Token 만료 순간에 각자 `/auth/refresh`를 보낼 수 있음

## 실행 환경

- macOS 버전: -
- Chrome 버전: -
- Extension 버전: 0.1.0
- Desktop 연결 상태: 연결
- 권한 상태: -

## 재현 방법

1. 재현 방법 미확인. 실제 Chrome에서는 만료 순간의 타이밍을 맞추기 어려워 재현하지 못했다.
2. 단위 테스트로는 두 client가 같은 저장소를 두고 동시에 갱신하면 `/auth/refresh`가 2번 나가는 것을 확인했다(수정 전 코드에서 새 테스트 2개가 모두 실패).

## 기대 결과

- 팝업과 service worker가 동시에 만료를 만나도 `/auth/refresh`는 한 번만 나가고, 연결이 유지된다.

## 실제 결과

- 갱신 중복 방지가 client 객체 안에서만 동작해, 팝업과 service worker가 각자 갱신 요청을 보낼 수 있었다. service worker 안에서도 `background/index.ts`와 `session-api.ts`가 client를 따로 만들었다.
- 실제 Chrome에서 연결이 끊긴 사례는 관찰하지 못했다.

## 오류 메시지

```text
없음 (실제 Chrome 로그 없음). 서버가 이미 쓴 Refresh Token이 다시 오면 `AUTH_TOKEN_REUSE_DETECTED`로 보고 연결을 폐기한다는 점은 Issue #263 본문 기준이며 이 작업에서 서버 코드로 다시 확인하지 않았다.
```

## 원인 및 해결

- 추정 원인: 없음.
- 실제 원인: 수정 전 `shared/api/api-client.ts`의 `refresh()`(84줄)는 `refreshing` 변수로 같은 client 안의 중복만 막았다. 팝업 화면과 service worker는 서로 다른 JS 컨텍스트라 이 변수를 공유하지 못하고, 둘 다 같은 Refresh Token으로 갱신을 보낼 수 있었다. 근거: 커밋 0751e1f8의 변경 전 코드와 새 테스트.
- 해결 방법: `navigator.locks`의 `focuson-refresh` 잠금으로 갱신을 한 번에 하나만 실행한다. 잠금을 기다리는 사이 다른 화면이 이미 갱신했으면 저장된 새 Access Token을 그대로 쓴다(쓴 Refresh Token 재전송 방지). background도 `session-api.ts`의 client를 같이 쓴다. PR #264.
- 변경 파일: `apps/extension/shared/api/api-client.ts`, `apps/extension/extension/background/index.ts`

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다: 새 테스트 2개(동시 갱신 시 refresh 1회, 서버가 만료라 했지만 이미 갱신됐으면 refresh 안 함)가 수정 후 통과한다고 PR #264 본문에 기록돼 있다. 이번 작성에서 다시 실행하지 않았다.
- [ ] 새 탭·기존 탭에서 확인했다: 해당 없음.
- [ ] 권한 허용·거부 양쪽을 확인했다: 해당 없음.
- [ ] 제외 도메인을 확인했다: 해당 없음.
- [ ] Desktop 연결 실패를 확인했다: 해당 없음.
- [ ] 관련 기능의 회귀가 없다: PR #264 본문 기준 `pnpm test` 34/34, `tsc`, eslint 오류 0, `pnpm build` 통과. 실제 Chrome에서 만료 순간 동시 갱신은 확인하지 못했다.

## 재발 방지 및 남은 작업

- 남은 작업: 실제 Chrome에서 만료 순간 동시 갱신 확인(못 함).
- `navigator.locks`가 없는 환경(node 테스트)에서는 잠금 없이 실행하므로, 잠금 자체의 동작은 테스트가 아닌 Chrome에서만 확인할 수 있다.
