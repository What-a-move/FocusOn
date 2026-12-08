# Desktop 기능 결과 리포트: 할 일 고르기·집중 준비 D안

## 기본 정보

- 기능 ID: #541
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 작성일: 2026-12-07
- 관련 기획서: [pick-setup-d-PLAN.md](pick-setup-d-PLAN.md)
- 관련 Issue: #541
- 관련 Branch: `feat/541-pick-setup-d`

## 구현 결과

- 고르기: 순서 번호가 붙는 할 일 칩, ✕ 지우기와 5초 되돌리기, 고른 순서 3칸, 포키 말풍선.
- 끝낸 할 일 목록을 D안 모양으로 바꿨다.
- 집중 준비: 시간 선택, 강도별 팻말 포키 칸, 알림 방식, 오른쪽 할 일 목록과 범위 창.
- 기획과 달라진 내용: 없음.

## 변경 파일

| 파일 경로 | 변경 내용 |
| --- | --- |
| `features/goal/TodoPick.tsx`, `TodoFinished.tsx`, `pick.css` | 고르기와 끝낸 할 일 |
| `features/session/SessionSetup.tsx`, `session-setup.css`, `ScopeDialog.tsx` | 집중 준비와 범위 창 |
| `shared/api/goal-api.ts` | 범위를 화면 사이에 넘기는 함수 |
| `shared/styles/d-flow.css` | D안 흐름 공통 스타일 |
| `app/globals.css` | 숫자 글꼴 선택자 이름 |

## 검증 결과

- `tsc --noEmit` 통과, `pnpm lint` 오류 0개(기존 온보딩 이미지 경고 2개), `pnpm test:electron` 263개 통과.
- 모의 응답으로 1280×800·1000×700, 라이트·다크에서 상태별 화면을 확인했다. 화면 전체 스크롤과 버튼 잘림 0건.
- 캡처: `FocusOn-design/captures/pick-setup-d/`
- 할 일이 많으면 칩 영역 안에서만 스크롤한다(의도).

## 오류 기록

- [pick-setup-d-stepper-class-collision-ERROR.md](pick-setup-d-stepper-class-collision-ERROR.md)
- [pick-setup-d-feedback-class-collision-ERROR.md](pick-setup-d-feedback-class-collision-ERROR.md)

## 제한사항 및 다음 작업

- 실제 Electron 앱과 서버, 실제 계정 확인이 남아 있다. QA 빌드는 아직 만들지 않았다.
- `features/goal/todo-pick.css`는 `TodoDone`이 계속 쓴다. 고르기에서만 쓰던 규칙은 남아 있어 따로 정리한다.

## 문서 갱신 확인

- [x] `CONTEXT.md`, `NEXT_TASK.md` 갱신
- [x] PR에 이 리포트 연결
