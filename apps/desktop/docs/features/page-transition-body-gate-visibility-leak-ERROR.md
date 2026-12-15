# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: PAGE-GATE-001
- 오류 식별명: body-gate-visibility-leak
- 기능명: 화면 이동 본문 로딩
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-15
- 작성자: 개발 검토/QA
- 심각도: 낮음(P3)
- 상태: 해결
- 관련 Issue·PR: perf/desktop-loading-ux

## 오류 제목

본문 문이 닫혀 있는데 분석·권한 탭 내용이 점 뒤로 그대로 보임. 그리고 시작 점 클래스가 노트의 `.fo-dots`와 겹침.

## 실행 환경

- macOS arm64, Electron 44.1.0 production renderer(`out/`) + 가짜 IPC 고정 지연 100ms. 아래 절차와 결과는 최소 표시 시간 600ms 빌드 기준의 기록이다(현재 `BODY_MIN_MS`는 200ms라 같은 지연에서는 200ms 직후 내용이 열리므로 닫힌 상태를 보려면 200ms 안에 캡처하거나 지연을 400ms보다 길게 둔다).

## 재현 방법

1. 설정에서 `분석·권한` 탭을 연다.
2. 클릭 400ms 뒤 창을 캡처한다.

## 기대 결과

탭 막대 아래에 점만 보인다.

## 실제 결과

점 뒤로 권한·카메라·메신저 카드가 그대로 보였다. 이 탭 전체가 `SkelPack mixed`로 감싸져 있고 `.fo-pack.is-mixed[data-state="wait"] { visibility: visible }`가 문의 `visibility: hidden`을 다시 켰다. 같은 날 시작 화면 점 클래스 `.fo-dots`는 `notes.css`의 `.fo-dots`(정리 중 점)와 이름이 겹쳐 두 스타일이 섞였다.

## 오류 메시지

```text
없음(화면 결함). 계산된 visibility는 hidden이지만 안쪽 묶음이 visible이었다.
```

## 원인 및 해결

- 추정 원인: 문 안 내용이 늦게 그려진다.
- 실제 원인: 자식이 `visibility`를 다시 켜는 규칙. 클래스 이름 충돌은 별개로 확인했다.
- 해결: 문이 닫힌 동안 `opacity: 0`을 함께 건다(자식이 되돌릴 수 없다). 시작 점 클래스를 `.fo-wait-dots`로 바꿨다.
- 변경 파일: shared/styles/body-gate.css, app/globals.css, app/page.tsx.

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다: 400ms 캡처에서 탭 막대와 점만 보인다.
- [x] 집중 기록·학습 노트·설정 탭 캡처로 확인했다.

## 재발 방지 및 남은 작업

가리는 일은 `visibility`만 쓰지 않는다. 측정 fixture는 문 상태 대신 화면 캡처로 한 번 더 본다.
