# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: todo-pick-entry-blank-jump
- 기능명: 할 일 고르기
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-22
- 작성자: Claude
- 심각도: 낮음
- 상태: 수정함, 실기기 확인 전
- 관련 Issue·PR: #699

## 오류 제목

홈에서 할 일 고르기로 넘어갈 때 빈 화면을 거쳐 내용이 한 번에 나타난다

## 실행 환경

- macOS 버전: -
- Mac 모델·칩: -
- Electron 버전: -
- Node.js·pnpm: -
- 화면 기록 권한: -
- 카메라 권한: -

## 재현 방법

1. 열린 할 일이 있는 계정으로 홈에서 `할 일 고르기`를 누른다.
2. 전환되는 동안 화면을 본다.

## 기대 결과

- 빈 화면 없이 내용이 부드럽게 나타난다.

## 실제 결과

- 목록 응답을 기다리는 동안 빈 화면이 보이고, 내용이 등장 모션 없이 한 번에 뜬다.

## 오류 메시지

-

## 원인 및 해결

- 추정 원인: -
- 실제 원인: 들어올 때마다 목록을 새로 조회했고 그동안 `pickBlank`가 빈 `<main>`을 그렸다(`features/goal/TodoPick.tsx`). 앞선 수정(`todo-pick-empty-transition-flash`)은 할 일이 0개인 경우만 다뤘다.
- 해결 방법: 홈에서 목록을 미리 받아 `homeMemory`에 두고 첫 화면부터 그린 뒤 뒤에서 새로 고친다. 등장 모션을 넣었다.
- 변경 파일: `shared/lib/home-memory.ts`, `shared/api/useOpenGoals.ts`, `shared/api/goal-api.ts`, `features/goal/TodoPick.tsx`, `features/goal/pick.css`, `features/dashboard/HomeDashboard.tsx`

## 확인 결과

- [x] `test:renderer`, `tsc --noEmit`, `lint` 통과.
- [ ] 같은 방법으로 재현되지 않는다: 못 함(QA 앱에서 확인 예정)
- [ ] 권한 허용·거부 양쪽: 해당 없음
- [ ] 앱 재실행 후 확인: 못 함

## 재발 방지 및 남은 작업

- `home-memory.test.ts`에 기억한 목록 테스트를 추가했다. 화면 전환 자체는 자동으로 확인하지 않는다.
