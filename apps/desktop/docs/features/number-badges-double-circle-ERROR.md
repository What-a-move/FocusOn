# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: number-badges-double-circle
- 기능명: 사용법 안내 · 온보딩 · 할 일 · 집중 · 학습 노트 번호 배지
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-18
- 작성자: heojaewon
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #645

## 오류 제목

- 사용법 모달·확장 연결 가이드 SVG의 이중 원(`①`/`②`) 및 온보딩·노트 순서 번호 배지 불일치

## 실행 환경

- macOS 버전: macOS (arm64)
- Mac 모델·칩: Apple Silicon
- Electron 버전: ^44.1.0
- Node.js·pnpm: Node v24.14.1 · pnpm 11.19.0
- 화면 기록 권한: 해당 없음
- 카메라 권한: 해당 없음

## 재현 방법

1. 홈 대시보드(`/`)에서 `사용법 보기` 모달(`ServiceGuideModal`)을 열어 SVG 콜아웃 배지를 확인한다.
2. 온보딩 확장 연결(`/onboarding/extension/`) 본문 목록(`.steps-guide`)과 `설치 방법 보기` 모달 내 SVG(`.guide-visual`)를 확인한다.
3. 학습 노트(`/notes/?session=...`)에서 핵심 개념 10개 이상을 렌더링한다.

## 기대 결과

- 앱 전체 순서·단계 번호가 단일 원형/알약형 배지 중앙에 일반 숫자(`1`, `2`, ...)로 정렬되어 보인다.

## 실제 결과

- `ServiceGuideModal`과 `ExtensionStep` SVG에서 원형 `<circle>` 안에 유니코드 원문자 `①`, `②`가 들어가 이중 원으로 보이고 세로 중앙이 어긋난다(렌더 광학 측정 `ServiceGuideModal` `opticalDy: +2.25 CSS px`).
- `ExtensionStep` 본문 `<ol class="steps-guide">`가 원형 배지 없이 `list-style: decimal`로 렌더링된다.
- 각 화면(`d-flow.css`, `onboarding.css`, `todo-pick.css`, `notes.css`)마다 배지 크기·굵기·`text-box` 정렬이 제각각이고, 고정 폭 `width: 25px` / `26px`와 `border-radius: 50%` 때문에 2자리(`10+`) 확장 규칙이 빠져 있다.

## 오류 메시지

```text
없음(화면 표기 및 정렬 불일치)
```

## 원인 및 해결

- 추정 원인: SVG 콜아웃에 원문자를 넣고 각 화면 CSS에 개별 배지 규칙을 두면서 중앙 정렬과 다자리 확장 규칙이 통일되지 않음.
- 실제 원인:
  - `features/dashboard/ServiceGuideModal.tsx`(`CalloutBadge`)와 `features/onboarding/ExtensionStep.tsx`(`.guide-visual`)가 `<circle>` 안에 `"①"`, `"②"`를 전달했고 `y={cy + 1}`, `y={cy + 4}` 하드코딩 보정에 의존함.
  - `features/onboarding/onboarding.css`(`.steps-guide`)가 `list-style: decimal`을 사용함.
  - 각 화면 배지가 `text-box: trim-both cap alphabetic`, `line-height: 1`, `tabular-nums`, `min-width` + `border-radius: 999px` 공용 규칙을 공유하지 않음.
- 해결 방법:
  - `app/globals.css`에 `--fo-num-badge-size(26px)`, `--fo-num-badge-font-size(13px)`, `.fo-num-badge`, `.fo-step-list`를 정의하고 `text-box: trim-both cap alphabetic`, `inline-grid`, `place-items: center`, `line-height: 1`, `tabular-nums`, `border-radius: 999px`, `min-width`/`min-height`를 적용.
  - `ServiceGuideModal.tsx`, `ExtensionStep.tsx`, `PermissionsStep.tsx`의 `"①"`, `"②"`를 `"1"`, `"2"`로 바꾸고 `CalloutBadge`의 2자리 알약형 `<rect>` 및 광학 중앙(`dy="-0.06em"`) 보정, `ExtensionStep` `.steps-guide`·`.guide-steps`의 `.fo-step-list` 통합 적용.
  - `d-flow.css`, `pick.css`, `TodoDone.tsx`, `todo-pick.css`, `focus-session.css`, `StudyNote.tsx`, `notes.css`의 순서·단계 배지를 공용 토큰·정렬 규칙과 `font-weight: 700`으로 통일.
- 변경 파일: `apps/desktop/app/globals.css`, `apps/desktop/features/dashboard/ServiceGuideModal.tsx`, `apps/desktop/features/dashboard/service-guide.css`, `apps/desktop/features/onboarding/ExtensionStep.tsx`, `apps/desktop/features/onboarding/PermissionsStep.tsx`, `apps/desktop/features/onboarding/onboarding.css`, `apps/desktop/shared/styles/d-flow.css`, `apps/desktop/features/goal/pick.css`, `apps/desktop/features/goal/TodoDone.tsx`, `apps/desktop/features/goal/todo-pick.css`, `apps/desktop/features/session/focus-session.css`, `apps/desktop/features/notes/StudyNote.tsx`, `apps/desktop/features/notes/notes.css`

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다. (Chrome headless 1280×800·1000×700 라이트·다크 캡처 및 좌표 측정으로 확인)
- [ ] 권한 허용·거부 양쪽을 확인했다. (해당 없음)
- [ ] 앱 재실행 후 정상 동작한다. (못 함, Next dev 렌더 + 프로덕션 빌드 검증만 수행)
- [x] 관련 기능의 회귀가 없다. (`lint`, `test:electron`, `build` 실행 결과 확인)

## 재발 방지 및 남은 작업

- 공용 순서·단계 배지 클래스(`.fo-num-badge`, `.fo-step-list`)와 `--fo-num-badge-*` 토큰을 기준으로 유지한다.
- 리포트(`SessionResult*`)와 설정 제외 목록(`Exclusions*`, `settings.css`)은 다른 PR 작업 범위이므로 건드리지 않았다.
