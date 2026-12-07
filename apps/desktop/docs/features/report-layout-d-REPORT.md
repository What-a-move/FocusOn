# Desktop 집중 리포트·회고 D안 결과 리포트

## 기본 정보

- 기능 ID: #537
- 담당 영역: Frontend Desktop
- 작성일: 2026-12-07
- 관련 기획서: [D안 기획서](report-layout-d-PLAN.md)
- 관련 Issue: [#537](https://github.com/What-a-move/FocusOn/issues/537)
- 작업 Branch: `feat/537-report-layout`

## 구현 결과

- 기존 D안 리포트는 포키 요약, 계획·연장·활동 비율, 시간순 활동 띠, 멈춤·알림 합계를 한 화면에 보여 준다.
- 기존 D안 회고는 포키 질문과 평가 카드, 아쉬운 이유와 선택 입력, 저장이나 건너뛰기를 제공한다.
- 집중 직후 리포트로 들어가는 경로에 `from=session`을 붙였다. 이 주소에서 사이드바 없이 리포트를 보여 주고, 그 외 진입에서는 집중 기록이 선택된 사이드바를 보여 준다.
- 사이드바가 없는 리포트에는 로딩 중에도 기록으로 나갈 링크가 있다. 조회 실패에는 재시도와 나가기, 세션 없음에는 집중 기록으로 가는 기존 링크를 제공한다. 일시정지 조회 실패에서는 흐름만 다시 조회하거나 기록으로 나갈 수 있다.
- 전체 화면 레이아웃에 기존 스타일과 동작 줄이기 설정을 재사용했다.

## 변경 파일

| 파일 경로 | 반영 내용 |
| --- | --- |
| `features/report/SessionResult.tsx`, `features/report/session-result.css` | D안 리포트, 진입에 따라 고르는 화면 틀과 나가기 링크 |
| `features/goal/TodoDone.tsx` | 자동·버튼 이동에 `from=session` 추가 |
| `features/session/FocusSession.tsx` | 리포트로 바로 보내는 종료 경로에만 `from=session` 추가 |
| `features/session/SessionRetrospective.tsx`, `features/session/session-retrospective.css` | 기존 미커밋 D안 회고를 #537 변경 범위에 포함 |

## 검증 결과

- `npx tsc --noEmit` 통과.
- `pnpm lint` 오류 0개, 기존 온보딩 이미지 경고 2개.
- `pnpm test:electron` 262개 통과. macOS arm64에서 Swift 임시 캐시와 로컬 OAuth 콜백을 사용했다.
- Next.js 개발 서버와 Playwright Chromium에서 `window.focusOn` 모의 응답을 사용했다.
- 정상, 자동 종료, 분석 없음, 전부 목표 활동, 긴 목표, 세션 없음, 일시정지 조회 실패, 로딩, 전체 조회 실패를 두 진입 방식으로 확인했다.
- 집중 종료 버튼부터 회고와 할 일 유무에 따른 네 가지 경로를 확인했다. 모두 `?session=s1&from=session`에 도착했고, 학습 노트에서 돌아오면 기록 사이드바가 나타났다.

| 창 크기 | 라이트 | 다크 | 화면 스크롤·버튼 잘림 |
| --- | ---: | ---: | --- |
| 1280×800 | 18장 | 18장 | 0건 |
| 1000×700 | 18장 | 18장 | 0건 |

상태별 캡처 모음은 `FocusOn-design/captures/report-from-session/states-*.png`에 저장했다. 개별 화면은 `states/`, 이동 확인은 `navigation/`, 측정값은 `measurements.json`에 있다.

## 제한사항 및 다음 작업

- `/private/tmp/fo-sess`의 D안 집중 화면과 합칠 때 `features/session/FocusSession.tsx`의 종료 분기를 확인한다. 리포트로 직접 보내는 가지에서만 `from=session`을 붙인다.
- 실제 계정의 서버 응답과 macOS 패키지 앱에서의 연결 흐름은 별도 확인이 남아 있다.
- 화면 디자인 확인이 남아 있다(PR은 draft).

## 문서 갱신 확인

- [x] `CONTEXT.md`와 `NEXT_TASK.md` 갱신
- [x] PR에 결과 리포트 연결
