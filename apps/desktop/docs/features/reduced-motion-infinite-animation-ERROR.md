# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: reduced-motion-infinite-animation
- 기능명: 모션 줄이기
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-19 (코드 점검 기준 origin/dev 6d18e2e0)
- 작성자: Claude
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: #658

## 오류 제목

- 모션 줄이기에서도 무한 애니메이션이 계속 반복됨

## 재현 방법

1. macOS 시스템 설정에서 동작 줄이기를 켠다.
2. 목표 입력 점·리포트 스켈레톤이 보이는 화면을 연다.

## 기대 결과

- 애니메이션이 멈춘다.

## 실제 결과

- 반복 횟수가 `infinite` 그대로(모의 화면 측정: 목표 점 `1e-05s infinite`, 리포트 스켈레톤 `1e-05s infinite`).

## 원인 및 해결

- 확인한 원인: `globals.css`와 `onboarding-window.css`의 reduced-motion 규칙이 `animation-duration`만 줄이고 `animation-iteration-count`는 그대로
- 추정: 노트 점 `.fo-dots`는 모의 화면에서 변수 `--fo-pop`가 없어 측정하지 못함(코드상 같은 경로)
- 해결 방법: 두 규칙에 `animation-iteration-count: 1 !important` 추가. 측정 결과 모두 1회.
- 변경 파일: `apps/desktop/app/globals.css`, `shared/styles/onboarding-window.css`

## 확인 결과

- 타입체크 `npx tsc --noEmit`: 통과
- 린트 `npx eslint .`: 통과
- 테스트: 통과
- 앱 실행 화면에서 확인: 못 함(모의 화면에서 실제 CSS 파일로 전/후 캡처 비교)
- VoiceOver 실제 낭독: 못 함

## 재발 방지 및 남은 작업

- 없음.
