# Desktop 기능 결과 리포트

## 기본 정보

- 기능명: 디자인 시안 반영 (설정 레이아웃·메신저 안내·기록 달력 팝업)
- 기능 ID: design-comp-apply
- 관련 Issue: #531
- Branch: `feat/531-design-comp-apply`
- 작성일: 2026-12-07
- 기획서: [design-comp-apply-PLAN.md](design-comp-apply-PLAN.md)

## 구현 결과

- 설정: 제목·탭별 포키를 지우고 글자 + 금색 밑줄 탭, 카드 행(버튼 / 줄 전체 링크 + 화살표 / 회색 값)으로 바꿨다. 회색 부연 설명을 지웠다.
  - 집중: 팻말 포키 타일 3장, 알림 방식 칩, 휴식 제안 카드
  - 목표·기록: 하루·주간 목표 숫자 카드 두 장, 회고·미리 알림 카드
  - 분석·권한: 필수 권한 카드, 카메라·분석 제외 카드, 학습용 메신저(제목 옆 `대화 내용은 보지 않아요` + 칩 아래 고른 결과 한 줄)
  - 계정: 동의 카드(동의 내역 값 + 전문 보기, 화면 분석 동의 철회·다시 동의), 로그아웃·계정 삭제 카드
  - 기기 연결: 확장 카드 안에 상태 배지·코드 받기·연결 코드, 연결 해제 카드
  - 저장 실패 토스트는 빨간색
- 온보딩 제외 사이트·메신저 단계: 메신저 안내를 설정과 같은 두 줄로 바꿨다(`MessengerEffect` 공용).
- 기록: macOS 기본 날짜 입력을 달력 팝업으로 바꿨다. 월요일 시작, 오늘 테두리, 기록 있는 날 금색 점, 미래 날짜·다음 달 막음, 바깥 클릭·Esc로 닫힘.
- API·IPC·저장 값은 바꾸지 않았다. 철회·해제·삭제 버튼 색은 결정 031대로 기본 버튼색이다.

## 변경 파일

- 설정: `features/settings/Settings.tsx`, `AccountPanels.tsx`, `settings.css`, `shared/ui/SettingsShell.tsx`, `shared/styles/settings-shell.css`
- 메신저 안내: `shared/ui/MessengerEffect.tsx`(신규), `shared/api/learning-messengers.ts`, `app/globals.css`, `features/onboarding/ExcludedSitesStep.tsx`, `shared/styles/onboarding-window.css`
- 기록: `features/records/Records.tsx`, `records.css`

## 사용자 흐름 테스트

- 설정 6개 탭 정상, 메신저 오류, 동의 철회, 확장 미연결, 로딩, 전체 오류를 라이트·다크, 1280×800·1000×700에서 캡처했다. 모든 상태에서 페이지 스크롤이 없다.
- 기록 달력: 열면 고른 날에 초점, 이전 달 이동, 날짜 고르면 주소 `?date=` 반영·팝업 닫힘·버튼으로 초점 복귀, Esc·바깥 클릭 닫힘을 확인했다.

## 테스트 환경

- `pnpm lint`(경고 2건은 기존 `<img>`), `tsc --noEmit`, `pnpm test:electron` 262개 통과
- 브라우저(`next dev`)에서 `window.focusOn`을 모의 응답으로 채워 확인했다. 패키지 앱 실기기 확인은 남았다.

## 오류 기록

- 없음

## 성능 및 제한사항

- 달력 팝업의 기록 점은 달을 바꿀 때마다 그 달 캘린더를 한 번 부른다. 실패하면 점 없이 둔다.
- 권한 확인 중(값 없음) 행은 기존처럼 `확인하지 못했어요`로 보인다.

## 다음 작업

- 설정 새 행(이 Mac·메뉴 막대 남은 시간·자동 실행·언어)은 기능 개발이 필요해 별도 Issue로 진행한다.
- 패키지 앱에서 설정·기록 화면을 실계정으로 확인한다.

## 문서 갱신 확인

- `CONTEXT.md`, `NEXT_TASK.md` 갱신
