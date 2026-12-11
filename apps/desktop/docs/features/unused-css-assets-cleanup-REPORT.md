# Desktop 리팩토링 보고서: D안 전환 뒤 미사용 CSS 규칙 및 이미지 에셋 정리 (로드맵 5단계 1차)

- 작업일: 2026-12-09
- 관련 Issue: [#570](https://github.com/What-a-move/FocusOn/issues/570)
- 작업 Branch: `refactor/570-desktop-remove-unused-assets-css` (worktree `/private/tmp/fo-refactor-unused`)
- 범위: `apps/desktop`만 변경 (`server/`·`AI/` 미수정, 동작·UI 변화 없음)

## 정리 내역

1. **미사용 이미지 에셋 5건 삭제 (`apps/desktop/public/design/`)**
   - `git grep`으로 `apps/desktop` 전체(코드·테스트·스크립트) 0건 참조 확인 후 삭제:
     - `poki-floating-angry-v2.png`
     - `poki-peek-back-to-study.png`
     - `poki-peek-caught-you.png`
     - `poki-peek-noticed.png`
     - `poki-sign-active.webp`
   - 참고: [`OffTaskAlert.tsx`](../../features/floating/OffTaskAlert.tsx)에서 동적 문자열로 참조하는 `poki-active-sign-1~3.webp` 및 `poki-normal-sign-1.webp`는 유지했습니다.
2. **D안 전환 뒤 미사용 CSS 규칙 정리**
   - [`todo-pick.css`](../../features/goal/todo-pick.css): [`TodoDone.tsx`](../../features/goal/TodoDone.tsx) 전용 스타일(`.todo-window .footer-inner`, `.todo-wrap`, `.todo-speaker`, `.hl`, `.badge`, `[data-c=*]`, `.footer .btn`, `.btn .arrow`, `.todo-note`, `.done-wrap`, `.done-list`, `.done-row`, `.toggle`, `prefers-reduced-motion` 등)만 남기고 구 TodoPick·ScopeReview·TodoFinished 규칙 제거.
   - [`globals.css`](../../app/globals.css): 미사용 `.fo-page-shell` 규칙 및 `--fo-font-display` 선택자 내 미사용 `.fo-nb-title`, `.result-window .big-time` 제거.
   - [`onboarding.css`](../../features/onboarding/onboarding.css): 미사용 `.onboarding-window .exclude-note` 제거.
   - [`settings.css`](../../features/settings/settings.css): 미사용 `.fo-foot-note`, `.fo-intro` 제거.

## 검증 결과

| 항목 | 명령 / 방법 | 결과 |
|---|---|---|
| Electron/계약 테스트 | `pnpm --filter @focuson/desktop test:electron` | 통과 (268건 통과, 0건 실패) |
| TypeScript 검사 | `cd apps/desktop && pnpm exec tsc --noEmit` | 통과 (오류 0건) |
| ESLint | `pnpm --filter @focuson/desktop lint` | 통과 (오류 0건, 기존 `<img>` 경고 2건) |
| Production 빌드 | `pnpm --filter @focuson/desktop build` | 통과 (정적 20/20 라우트 + Electron/Native 빌드) |
| 변경 전후 UI 비교 | `/todo-done/` 기본·선택·저장 실패 (라이트·다크 1280×800) | 전후 동일 확인 (`default-light`·`default-dark`·`error-light` SHA-256 동일, 나머지 시각 비교 동일) |
