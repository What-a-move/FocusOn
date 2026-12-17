# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: report-legend-minute-rounding
- 기능명: 집중 리포트
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-17
- 작성자: jae1
- 심각도: 낮음
- 상태: 해결
- 관련 Issue·PR: #625

## 오류 제목

- 집중 리포트에서 같은 목표 활동 시간이 말풍선은 7분, 범례는 8분으로 다르게 보임

## 실행 환경

- macOS 버전: 26.6.1
- Mac 모델·칩: Apple Silicon
- Electron 버전: ^44.1.0
- 화면 기록 권한: 해당 없음
- 카메라 권한: 해당 없음

## 재현 방법

1. 전체 집중 7분 50초, 목표 활동 7분 40초인 완료 세션의 리포트(`/session-result/?session=ID`)를 연다.
2. 말풍선과 흐름 범례의 "할 일" 분을 비교한다.

## 기대 결과

- 말풍선과 범례가 같은 분을 보여 준다.

## 실제 결과

- 말풍선은 "7분 중 7분", 범례는 8분으로 보인다.

## 오류 메시지

```text
없음(화면 표기 불일치)
```

## 원인 및 해결

- 추정 원인: 한쪽은 `floor`, 다른 쪽은 `round`를 쓴다.
- 실제 원인: `features/report/SessionResult.tsx`의 `minutes()`가 `Math.round`였다. 말풍선은 `Math.min(totalMin(floor), minutes(related))`로 전체 분 안에 묶여 7분이 됐고, 범례와 구간 팝오버는 묶임 없이 `minutes()`를 그대로 써 8분이 됐다. 홈·기록은 이미 `Math.floor`다(`report-minutes-mismatch-ERROR.md`, #220).
- 해결 방법: 집중 시간 표기(말풍선·범례·구간 팝오버)를 `shared/lib/minutes.ts`의 `wholeMinutes`(내림) 한 곳으로 모았다. 계획·연장·멈춤 시간은 길이 값이라 기존 반올림을 유지했다.
- 변경 파일: `shared/lib/minutes.ts`, `features/report/SessionResult.tsx`, `tests/renderer/minutes.test.ts`

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다. (캡처로 확인, PR 본문 참고)
- [ ] 권한 허용·거부 양쪽을 확인했다. (해당 없음)
- [ ] 앱 재실행 후 정상 동작한다. (못 함, 앱 전체 실행은 하지 않음)
- [x] 관련 기능의 회귀가 없다. (`tsc --noEmit`, `eslint`, tests/renderer 36개, `pnpm test:electron` 308개 통과. 첫 실행에서 2개 파일이 실패했고 재실행에서는 모두 통과했다. 원인은 확인하지 못했다.)

## 재발 방지 및 남은 작업

- `tests/renderer/minutes.test.ts`로 내림 규칙을 고정했다. 화면 컴포넌트 단위 테스트는 없다.
- `RecordPatterns.tsx`의 "보통 N분째"는 반올림이다. 중앙값 통계라 이번 범위에서 제외했다.
