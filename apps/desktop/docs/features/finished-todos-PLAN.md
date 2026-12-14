# Desktop 기능 기획서

## 기본 정보

- 기능명: 할 일 고르기 — 끝낸 할 일 목록과 다시 하기
- 기능 ID: finished-todos
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 작성일: 2026-12-07
- 우선순위: 2차
- 관련 Issue: #533
- 예정 Branch: `feat/533-finished-todos`
- 디자인 원본: `FocusOn-design/todo-goals.html` (할 일 고르기 → 끝낸 할 일 보기)

## 기능 목적

- 사용자의 문제: 「다 했어요」로 끝낸 할 일을 다시 볼 곳이 없어, 잘못 끝냄 처리한 할 일을 되살릴 수 없다.
- Desktop에서 제공할 가치: 끝낸 할 일을 보고 다시 열거나 지운다.

## 화면 및 사용자 경험

- 할 일 고르기 목록·빈 상태 아래 `끝낸 할 일 보기 →` 텍스트 버튼
- 끝낸 할 일 화면: 체크 + 할 일 이름 + `다시 하기` + ✕. 위 ✕는 할 일 고르기로 돌아간다.
  - 다시 하기: 목록에서 빼고 `‘…’을(를) 할 일 목록으로 옮겼어요.` + 되돌리기(PATCH DONE)
  - 지우기: 먼저 숨기고 5초 뒤 DELETE. 그 사이 되돌리기
  - 더 보기(커서), 불러오는 중(빈 줄 3개), 불러오기 실패, 빈 상태, 옮기기·지우기 실패 안내

## 데이터 및 IPC/API

- `goal:listDone` → `GET /api/v1/goals?todoStatus=DONE` (형식은 열린 목록과 같다)
- `goal:reopen` → `PATCH /api/v1/goals/{goalId}` `{ todoStatus: OPEN }`
- 서버 변경 없음

## 완료 조건

- 위 상태를 라이트·다크, 1280×800·1000×700에서 확인
- `pnpm lint`, `tsc --noEmit`, `pnpm test:electron` 통과
