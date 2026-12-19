# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: a11y-contrast-focus-hit-area
- 기능명: 접근성 토큰
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-19 (코드 점검 기준 origin/dev 6d18e2e0)
- 작성자: Claude
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: #658

## 오류 제목

- 글자·포커스 링·단계 점 대비 부족, 사용법 단계 점 클릭 영역 8px

## 재현 방법

1. 흰 바탕 화면의 입력 placeholder, 제외 목록 개수, 미래 날짜를 본다.
2. 키보드 Tab으로 버튼에 포커스를 둔다.
3. 사용법 모달의 단계 점과 오류 박스 제목을 본다.

## 기대 결과

- 글자 4.5:1(큰 글자·UI 3:1) 이상, 클릭 영역 24px 이상.

## 실제 결과

- `--fo-faint` #a3a3a3이 흰 바탕 2.52:1, 포커스 링 1.91:1, 비활성 점 1.15:1, 오류 제목 4.41:1, 점 버튼 8x8px.

## 원인 및 해결

- 확인한 원인: `globals.css`·`onboarding-window.css`의 `--faint`가 디자인 원본(`#858585`, 다크 `#85827d`)보다 연함, `--fo-focus`가 반투명, `service-guide.css`의 점 버튼 8px와 `--fo-track` 색, `.fo-notice`가 `--fo-danger`를 연한 빨강 바탕에 사용
- 추정: 디자인 원본 값이 3.69:1이라 placeholder에는 원본 값도 부족하다는 점은 계산으로 확인
- 해결 방법: `--faint`를 원본값으로 복원, 읽는 글자는 `--muted`, 포커스 링 불투명 brand 2px, 점 버튼 24px 영역과 `--fo-faint` 점, `--fo-danger-ink` 추가, 다크 빨간 버튼 #d92d20.
- 변경 파일: `apps/desktop/app/globals.css`, `shared/styles/onboarding-window.css`, `features/dashboard/service-guide.css` 외 CSS 다수(PR 참고)

## 확인 결과

- 타입체크 `npx tsc --noEmit`: 통과
- 린트 `npx eslint .`: 통과
- 테스트: 통과
- 앱 실행 화면에서 확인: 못 함(모의 화면에서 실제 CSS 파일로 전/후 캡처 비교)
- VoiceOver 실제 낭독: 못 함

## 재발 방지 및 남은 작업

- 대비 계산 표를 PR 본문에 남김. 자동 검사는 추가하지 않음.
