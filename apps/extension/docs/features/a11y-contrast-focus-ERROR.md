# Extension 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: a11y-contrast-focus
- 기능명: 팝업 접근성 토큰
- 담당 영역: Frontend(`apps`)
- 대상 앱: Extension
- 발생 일시: 2026-12-19 (코드 점검 기준 origin/dev 6d18e2e0)
- 작성자: Claude
- 심각도: 높음
- 상태: 해결
- 관련 Issue·PR: #658

## 오류 제목

- 팝업 글자·포커스 링·오류 아이콘 대비 부족

## 재현 방법

1. 데스크톱 연결이 끊긴 상태의 팝업을 연다(멈춤·오프라인 남은 시간 표시).
2. 코드 입력칸 placeholder와 오류 박스를 본다.
3. 키보드 Tab으로 버튼에 포커스를 둔다.

## 기대 결과

- 글자 4.5:1(큰 글자·UI 3:1) 이상.

## 실제 결과

- 남은 시간 2.52:1, 포커스 링 1.91:1, 오류 제목 4.41:1, 다크 오류 아이콘 2.54:1.

## 원인 및 해결

- 확인한 원인: `shared/styles/pairing.css`의 `--faint` #a3a3a3·반투명 `--focus`, `.notice` 글자색, 다크 `!` 아이콘 흰색, `features/session/session-popup.css`의 `.timer.is-dim`
- 추정: -
- 해결 방법: `--faint` 원본값 복원, 남은 시간·placeholder `--muted`, 포커스 링 불투명, `--danger-ink` 추가, 다크 아이콘 어두운 글자
- 변경 파일: `apps/extension/shared/styles/pairing.css`, `apps/extension/features/session/session-popup.css`

## 확인 결과

- 타입체크 `npx tsc --noEmit`: 통과
- 린트 `npx eslint .`: 통과
- 테스트 `node --test tests/*.test.ts`: 통과
- 실제 확장 프로그램 팝업에서 확인: 못 함(모의 화면에서 실제 CSS 파일로 전/후 캡처 비교)

## 재발 방지 및 남은 작업

- 대비 계산 표를 PR 본문에 남김.
