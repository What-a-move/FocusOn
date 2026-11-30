# 소프트웨이브 Desktop 시연 모드 결과

- 작성일: 2026-12-01
- 관련 이슈: [#508](https://github.com/What-a-move/FocusOn/issues/508)
- 작업 브랜치: `codex/508-software-wave-demo`
- 관련 기획서: [소프트웨이브 Desktop 시연 모드](software-wave-demo-PLAN.md)

## 구현 결과

- 부스 빌드에 지정된 시연 계정은 기존 Google 로그인으로 한 번 인증한다. 이후 앱이 키체인 로그인을 복구하면 로그인 화면의 시연 시작으로 들어갈 수 있다. 서버의 온보딩 상태와 기기별 확장 연결, 현재 화면 기록 권한을 검증한다.
- 새 집중을 적극적으로 시작하면 7초 후 포키를 한 번 표시한다. 일시정지·종료·잠자기·인증 변경으로 예약한 표시를 취소한다. 집중 중 ⌘⇧D로 현재 강도의 기존 포키를 띄울 수 있다.
- 기존 포키가 이미 떠 있으면 시연 트리거가 덮어쓰지 않는다. 포키가 뜨는 준비 시간은 화면 창이 처음 열릴 때 더 걸릴 수 있다.
- 시연 포키 표시는 서버의 개입 횟수·전달 결과·사용자 반응으로 기록하지 않는다. 목표 AI, 세션 시작·종료, 리포트는 기존 경로를 사용한다.

## 변경 파일

| 위치 | 변경 내용 |
| --- | --- |
| `app/page.tsx`, 인증 IPC·Preload | 로그인 화면의 시연 시작과 준비 확인 |
| Electron Main, `demo-poki-timer.cts` | 7초 자동 표시, 전역 단축키, 표시 조건과 정리 |
| `scripts/write-build-config.cjs` | 부스용 빌드에 선택적인 계정 ID 주입 |

## 검증

- Desktop TypeScript·프로덕션 빌드 및 Electron 테스트 257개 통과. ESLint 기존 경고 2개.
- Extension 46개 테스트 통과, 기존 EC2 주소로 빌드한 설치 ZIP 무결성 확인.
- 계정 ID를 비운 ARM64 설치 검증용 DMG 무결성·임시 서명과 키체인 네이티브 모듈 확인. 공증 미실시.
- 작업 환경 오류: [디스크 공간](software-wave-demo-install-disk-ERROR.md), [Electron 첫 설치 경쟁](software-wave-demo-electron-install-race-ERROR.md).
- 실제 전용 계정으로 로그인·확장 재연결·단축키·새 리포트까지의 실기 검증은 계정 전달 후 진행한다.

## 다음 작업

1. 기존 Google 인증으로 등록한 전용 계정의 EC2 `userId`와 예시 기록 조회를 Backend에서 확인한다.
2. Desktop은 `FOCUSON_DEMO_USER_ID`와 `FOCUSON_API_BASE_URL`, 기존 Google Desktop OAuth Client ID로 `pnpm --filter @focuson/desktop dist`를 실행한다. 확장 ZIP은 같은 주소를 `NEXT_PUBLIC_FOCUSON_API_BASE_URL`에 넣고 `pnpm --filter @focuson/extension dist`로 만든다.
3. 부스 Mac에서 DMG와 압축을 푼 Chrome 설치본을 설치하고 최초 한 번 Google 로그인·온보딩·확장 페어링을 완료한다. 다시 켜서 시연 시작을 눌러 홈을 미리 열어 둔다.
4. 패턴·일간 리포트와 세션 상세를 연 뒤 목표 AI, 세션 시작, 7초 포키, 단축키, 종료, 새 리포트 반영을 확인한다. 약하게·보통에서 자동 표시가 없고 단축키는 각각의 모양을 쓰는지 확인한다.
