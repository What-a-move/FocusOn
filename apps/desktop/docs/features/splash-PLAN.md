# Desktop 기능 기획서 — 시작 화면(스플래시) 제거

## 기본 정보

- 기능명: 시작 화면 제거(홈 바로 표시)
- 기능 ID: DESKTOP-SPLASH
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 작성자: 허재원
- 작성일: 2026-12-16
- 우선순위: MVP - 기본
- 관련 Issue: #613
- 예정 Branch: `feat/613-no-splash`

## 결정

- 2026-12-16 사용자 결정: 포키·로고 시작 화면(1.8초)을 없애고 앱을 켜면 로그인 확인이 끝나는 즉시 홈(또는 로그인·온보딩)을 보인다. 컬러풀한 새 스플래시 후보(`FocusOn-design/splash-styles.html`)는 쓰지 않는다.

## 동작

- 로그인 확인이 끝나면 곧바로 해당 화면으로 간다. 최소 표시 시간은 없다.
- 확인이 250ms를 넘기면 기존 점 세 개(`StartupWait`)만 보인다(결정 056). 빨리 끝나면 아무것도 그리지 않는다.
- 오프라인·확인 실패는 기존 로그인 화면의 안내를 그대로 쓴다.

## 변경

- `app/page.tsx`: `LoadingScreen`, `INTRO_MS`, `focuson.introShown`(sessionStorage), `intro` 상태 제거.
- `app/globals.css`: 시작 화면 전용 `.fo-loading` 이미지·로고·문구 규칙 제거(대기 점 컨테이너 규칙은 유지).
- IPC·Main·서버 변경 없음.

## 예외 처리

| 상황 | 보여줄 내용 | 처리 |
| --- | --- | --- |
| 로그인 확인 250ms 초과(Keychain 승인 대기 등) | 대기 점 | 확인 끝나면 바로 전환 |
| 오프라인·확인 실패 | 로그인 화면 오프라인 안내 | 재확인 버튼 |

## 완료 조건

- [x] 기획 확인(사용자 결정)
- [x] `tsc`·`eslint` 통과
- [ ] 실제 앱에서 실행 시 홈이 바로 보이는지 확인
- [ ] `CONTEXT.md`, `DECISION_RECORD.md` 갱신
