# Desktop 기능 완료 보고서: 목표 문구 최대 길이 100자 상향 (영어 목표 대응)

- 작업일: 2026-12-09
- 관련 Issue: [#569](https://github.com/What-a-move/FocusOn/issues/569)
- 작업 Branch: `feat/569-desktop-goal-100-chars` (worktree `/private/tmp/fo-goal-100`)
- 기능 기획서: [goal-length-100-PLAN.md](./goal-length-100-PLAN.md)
- 범위: `apps/desktop`만 변경 (`server/`·`AI/` 미수정)

## 변경 요약

1. **Main·IPC 계약 상한 통일**
   - [`goal-contract.cts`](../../electron/shared/goal-contract.cts): `MAX_GOAL_LENGTH = 100` 추가, `isValidGoalText` 상한 `40 → 100`, `isValidClarifyInput`의 `previousAnswers.answer` 상한 `40 → 100` 상향.
   - [`session-contract.cts`](../../electron/shared/session-contract.cts): `MAX_GOAL_LENGTH`를 가져와 `isValidStartInput`의 `goalText` 상한을 `40 → 100`으로 상향.
2. **Renderer 입력·안내·스타일·말줄임 툴팁 보완**
   - [`goal-api.ts`](../../shared/api/goal-api.ts): Renderer 전용 `MAX_GOAL_LENGTH = 100` 상수 export.
   - [`GoalSetting.tsx`](../../features/goal/GoalSetting.tsx): 모든 하드코딩 `40`과 `scopeAnswer` `maxLength={30}`을 `MAX_GOAL_LENGTH`(100)로 치환(`2~100자`, `100/100`, `100자까지 입력할 수 있어요.`, `할 일은 2~100자로 적어 주세요.`).
   - [`goal.css`](../../features/goal/goal.css): `.goal-input` 우측 여백 `76px → 88px`로 넓혀 `100/100` 카운터 겹침을 막고, `.option`·`.goal-card p`·`.review-goals`에 `overflow-wrap: anywhere`를 추가.
   - [`AddSessionGoal.tsx`](../../features/session/AddSessionGoal.tsx): `maxLength={MAX_GOAL_LENGTH}`, `{goalLength(text)}/100`, 100자 초과 방지 및 오류 문구(`2~100자로 적어 주세요.`) 반영.
   - [`HomeDashboard.tsx`](../../features/dashboard/HomeDashboard.tsx)·[`Records.tsx`](../../features/records/Records.tsx): 말줄임 처리된 `.fo-hero-goal`·`.fo-recent-goal`·`.fo-entry-goal`에 `title` 속성 추가.
3. **단위 테스트 갱신**
   - [`goal-service.test.cjs`](../../tests/electron/goal-service.test.cjs): 100자 영어 목표·답변 통과 및 101자 실패 검증, 105자 AI 확정 문구 편집 허용 검증.
   - [`session-service.test.cjs`](../../tests/electron/session-service.test.cjs): `isValidStartInput` 100자 영어 목표 통과 및 101자 실패 검증.

## 검증 결과

| 항목 | 명령 | 결과 |
|---|---|---|
| Electron/계약 테스트 | `pnpm --filter @focuson/desktop test:electron` | 통과 (282건 통과, 0건 실패) |
| TypeScript 검사 | `cd apps/desktop && pnpm exec tsc --noEmit` | 통과 (오류 0건) |
| ESLint | `pnpm --filter @focuson/desktop lint` | 통과 (오류 0건, 기존 `<img>` 경고 2건) |
| Production 빌드 | `pnpm --filter @focuson/desktop build` | 통과 (정적 20/20 라우트 + Electron/Native 빌드) |
| UI 캡처 확인 | Playwright 정적 `out/` 캡처 | `/goal/`(입력 `100/100`·후보·확인 카드), `/todo/`, `/session/`(할 일 추가 `100/100`) 라이트·다크, 1280×800·1000×700 총 20장 시각 확인 및 `overflowX=false` |

## 후속 안내

- 사용자 디자인 확인(2026-12-09) 완료 후 PR #568(`#567`)·PR #571(`#570`) 병합 본에 맞춰 리베이스하고 `DECISION_RECORD.md`(결정 052)·`CONTEXT.md`·`NEXT_TASK.md`를 갱신했습니다.
- BE·AI 측 100자 상향이 반영되기 전에는 41~100자 저장/질문 요청 시 서버가 `GOAL_TEXT_INVALID`/`VALIDATION_ERROR`를 반환할 수 있으며, 통합 QA에서 함께 검증합니다.
