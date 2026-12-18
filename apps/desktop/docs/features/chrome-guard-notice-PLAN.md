# Chrome 제외 사이트·민감 화면 Desktop 안내

- 담당 영역: Frontend (`apps/desktop`, `apps/extension`)
- 우선순위: MVP 기본
- 관련 이슈: [#398](https://github.com/What-a-move/FocusOn/issues/398)
- 브랜치: `codex/398-chrome-guard-notice`
- 디자인: `session-states.html?state=excluded`, `?state=privacy`
- 정책: Chrome Extension 결정 002·014, Desktop 결정 024와 기존 집중 안내

## 동작

- 집중 중 Chrome 전경에서 서버가 확인한 제외 사이트 또는 민감 화면을 기존 포키 말풍선으로 표시한다. 제외 사이트에는 제외 목록 링크를 제공한다.
- 앱·전경 맥락·회차가 바뀌거나 응답이 만료되면 지난 상태를 지운다. 최신 여부를 확인할 수 없는 Chrome 상태에서는 기존 보호 정책의 카메라 보류를 적용한다.
- Extension은 제외·민감 판정을 보내기 직전에도 현재 화면인지 확인한다. 기존 상태 전송에는 URL·제목·본문이 없다.

## 서버 연동

- [#428](https://github.com/What-a-move/FocusOn/pull/428)의 `GET /api/v1/sessions/{id}/observation-context`에서 `chromeGuard`를 읽는다. 허용 응답은 `{status: "CLEAR" | "EXCLUDED_SITE" | "PRIVACY_BLOCKED", remainingMs: number}` 또는 `null`이다.
- 등록된 제외 사이트는 `EXCLUDED`로 보내고 Desktop에서 제외 목록 링크를 표시한다. Chrome 내부 페이지, 권한 없음, 제외 목록 조회 실패, 민감 확인 불가 및 민감 화면은 기존 계약의 `PRIVACY_BLOCKED`로 본문 없이 보내고 공통 보호 안내를 표시한다.
- 세부 사유 `UNSUPPORTED_PAGE`·`SITE_ACCESS_DENIED`는 서버와 별도 계약이 필요하다. Desktop이 감지할 수 없는 동일 제목 탭 전환까지 기존 서버 상태를 즉시 무효화하려면 탭 탐색 상태 연동이 필요하다.
- 페이지 제목·주소·본문과 기기별 식별 정보는 말풍선에 전달하지 않는다.

## 확인

- 검증된 응답, 누락·만료, 다른 전경 응답, 탭 전환 중 늦은 제외/민감 결과, 말풍선 표시·제거를 자동 검증한다.
- 실제 서버 계약 구현 이후 두 앱 실기기 QA를 묶어 진행한다.
