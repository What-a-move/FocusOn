# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: sidebar-collapsed-link-name
- 기능명: 사이드바
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-19 (코드 점검 기준 origin/dev 6d18e2e0)
- 작성자: Claude
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: #658

## 오류 제목

- 창 너비 900px 이하에서 사이드바 링크의 접근 가능한 이름이 비어 있음

## 재현 방법

1. 창 너비를 900px 이하(최소 800px)로 줄인다.
2. 사이드바 링크 4개(집중 시작·집중 기록·학습 노트·설정)의 접근성 트리를 본다.

## 기대 결과

- 링크마다 `집중 시작` 같은 이름이 있다.

## 실제 결과

- 링크 이름이 비어 있다(전 모의 화면 스냅샷에서 `link`만 남음).

## 원인 및 해결

- 확인한 원인: `shared/styles/app-shell.css`의 `@media (max-width: 900px)`가 `.fo-nav-item span`을 `display:none`으로 숨기고, `AppSidebar.tsx`의 아이콘은 `alt=""`
- 추정: -
- 해결 방법: 라벨을 `display:none` 대신 시각적으로만 숨김(1px, clip-path). 스냅샷에서 링크 이름 4개 확인.
- 변경 파일: `apps/desktop/shared/styles/app-shell.css`

## 확인 결과

- 타입체크 `npx tsc --noEmit`: 통과
- 린트 `npx eslint .`: 통과
- 테스트: 통과
- 앱 실행 화면에서 확인: 못 함(모의 화면에서 실제 CSS 파일로 전/후 캡처 비교)
- VoiceOver 실제 낭독: 못 함

## 재발 방지 및 남은 작업

- 없음. 자동 테스트는 추가하지 않음(CSS 규칙).
