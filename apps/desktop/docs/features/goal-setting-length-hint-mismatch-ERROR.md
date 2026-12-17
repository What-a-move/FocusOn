# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: 서버 길이 거부 시 잘못된 상한 안내
- 기능명: goal-setting
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-17 확인
- 작성자: Claude
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #632, 관련 #596, #569

## 오류 제목

영어 목표가 41~100자일 때 서버가 400 `GOAL_TEXT_INVALID`로 거부하는데 Desktop이 `영어 할 일은 2~100자로 적어 주세요.`라고 안내한다.

## 재현 방법

1. 서버의 `FOCUSON_ENGLISH_GOALS_100_ENABLED`가 꺼진 환경(기본값)에서 Desktop을 연다.
2. 새 할 일에 41~100자 영어 문구(영문자 포함, 한글 없음)를 적고 저장한다.
3. 서버 응답이 400 `GOAL_TEXT_INVALID`이고 입력창 아래에 `영어 할 일은 2~100자로 적어 주세요.`가 보인다.

실제 서버 호출은 못 했다. 화면은 `window.focusOn.goals.create`가 `GOAL_TEXT_INVALID`를 돌려주도록 가짜로 만들어 확인했다.

## 기대 결과

- 서버가 거부하면 실제 상한과 다른 숫자를 말하지 않는다.

## 실제 결과

- 서버 상한이 40자인데 100자까지 적을 수 있다고 안내한다.

## 원인 및 해결

- 확인한 원인:
  - 클라이언트 검증은 영어 전용 문구를 100자까지 통과시킨다(`apps/desktop/shared/api/goal-api.ts` `goalMaxLength`).
  - 서버 `GoalTextPolicy.isValid`는 `focuson.goal.english-goals-100-enabled`(기본 `false`)가 꺼져 있으면 영어도 40자까지만 허용한다(`server/.../goal/service/GoalTextPolicy.java`, `application.properties:55`).
  - `GOAL_TEXT_INVALID` 응답에는 상한 값이 없다(`ApiErrorCode.java:27`, `validatedText`가 details 없이 던진다). 그래서 `GoalSetting.tsx`·`AddSessionGoal.tsx`가 클라이언트 규칙(`goalLengthRangeText`)으로 문구를 만들었다.
- 추정: 운영·QA 서버의 플래그 값은 확인하지 못했다. 꺼져 있다고 가정한다.
- 해결 방법: 서버가 `GOAL_TEXT_INVALID`를 주면 `errorText`의 `할 일이 너무 길어요. 조금 줄여 주세요.`를 쓴다. 숫자는 적지 않는다.
- 변경 파일: `shared/lib/error-text.ts`, `features/goal/GoalSetting.tsx`, `features/session/AddSessionGoal.tsx`, `tests/renderer/goal-length-error.test.ts`

## 확인 결과

- [x] `pnpm exec tsc --noEmit` 통과
- [x] `pnpm exec eslint .` 오류 0건(기존 `<img>` 경고 2건)
- [x] `node --test --experimental-strip-types tests/renderer/*.test.ts` 36건 통과
- [x] `pnpm test:electron` 308건 통과(앞선 1회는 tsc·eslint와 동시에 돌려 일부 실패, 단독 재실행에서 통과)
- [x] 화면 변경 전후 캡처 확인
- [ ] 실제 서버(플래그 꺼짐)로 재현·확인: 못 함

## 재발 방지 및 남은 작업

- 추가한 테스트: `GOAL_TEXT_INVALID` 문구에 숫자가 없고 줄여 달라고 말하는지 확인.
- 남은 작업: 입력 화면의 정적 안내 `한국어 2~40자 · 영어 2~100자`(`GOAL_LENGTH_HINT`)와 입력창 카운터는 클라이언트 규칙 그대로다. 서버 플래그가 꺼진 환경이면 영어 41~100자 안내가 여전히 어긋난다. 서버가 상한을 내려주는 방식(제안)이나 플래그 정렬이 필요하다.
