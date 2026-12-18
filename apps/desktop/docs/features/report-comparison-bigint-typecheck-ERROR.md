# 지난 회차 비교 Next.js 타입 검사 실패

- 기능: Desktop 지난 회차 집중 비율 비교
- 관련 [이슈 #406](https://github.com/What-a-move/FocusOn/issues/406)
- 상태: 해결

## 재현과 결과

Desktop에서 `next build --webpack`을 실행하면 Renderer가 참조하는 공유 계약에서 TS2737이 발생했다. Electron 대상은 BigInt 리터럴을 지원하지만 기존 Renderer TypeScript 대상은 ES2020 미만이다.

## 수정과 확인

BIGINT 상한 상수를 `BigInt('9223372036854775807')`로 선언해 기존 빌드 대상을 유지했다. Electron 회귀 테스트와 같은 Next.js 프로덕션 빌드로 재확인한다.
