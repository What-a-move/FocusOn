# Desktop 기능 결과 리포트

## 기본 정보

- 기능명: 할 일 고르기 — 끝낸 할 일 목록과 다시 하기
- 기능 ID: finished-todos
- 관련 Issue: #533
- Branch: `feat/533-finished-todos`
- 작성일: 2026-12-07
- 기획서: [finished-todos-PLAN.md](finished-todos-PLAN.md)

## 구현 결과

- 할 일 고르기 아래 `끝낸 할 일 보기 →`, 끝낸 할 일 화면(다시 하기·지우기·되돌리기·더 보기)
- 다시 하기·되돌리기가 성공하면 열린 할 일 목록을 다시 불러온다.
- 불러오는 중·실패·빈 상태·옮기기 실패·지우기 실패 안내
- 할 일 고르기의 `할 일 더 보기`·오류 줄 위 여백이 공통 `p { margin: 0 }`에 덮여 0이던 것을 의도한 24px·16px로 고쳤다.

## 변경 파일

- Main·IPC: `electron/shared/goal-contract.cts`, `electron/main/goal-ipc.cts`, `electron/preload/index.cts`
- Renderer: `shared/api/goal-api.ts`, `features/goal/TodoPick.tsx`, `features/goal/TodoFinished.tsx`(신규), `features/goal/todo-pick.css`
- 테스트: `tests/electron/goal-service.test.cjs`
- 문서: `IPC_CONTRACT.md`, `CONTEXT.md`, `NEXT_TASK.md`

## 사용자 흐름 테스트

- 브라우저(`next dev`)에서 `window.focusOn` 모의 응답으로 정상·다시 하기·지우기·더 보기·빈 상태·불러오기 실패·불러오는 중·옮기기 실패를 라이트·다크, 1280×800·1000×700에서 확인했다. 스크롤 없음.
- 지우기 → 되돌리기 후 원래 순서 복원, 위 ✕로 할 일 고르기 복귀를 확인했다.

## 테스트 환경

- `pnpm lint`(경고 2건은 기존 `<img>`), `tsc --noEmit`, `pnpm test:electron` 263개 통과

## 오류 기록

- 없음

## 성능 및 제한사항

- 실제 서버·패키지 앱 확인은 남았다.

## 다음 작업

- 집중 준비·집중 중 상태와 문구, 회고·리포트 재배치

## 문서 갱신 확인

- `IPC_CONTRACT.md`, `CONTEXT.md`, `NEXT_TASK.md` 갱신
