# Desktop 기능 기획서

## 기본 정보

- 기능명: 목표 문구 최대 길이 100자 상향 (영어 목표 대응)
- 기능 ID: GOAL-LEN-100
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 작성자: 허재원 (`ja2x0n`)
- 작성일: 2026-12-09
- 우선순위: MVP - 핵심
- 관련 Issue: #569
- 예정 Branch: `feat/569-desktop-goal-100-chars`
- 관련 Notion·Figma: 출시 로드맵 4-2단계 (소프트웨이브 피드백 영어 목표 40자 초과 대응)

> [결정 054](../DECISION_RECORD.md#결정-054---신규-목표-길이를-한글한영-혼합-40자-영어-100자로-정렬한다)가 이 초기 계획의 일괄 100자 규칙을 대체한다. 신규 입력은 한글·한영 혼합 2~40자와 영어 2~100자이며, 기존 저장 목표는 계속 2~100자를 허용한다.

## 기능 목적

- 사용자의 문제: 영어 목표(예: `Complete backend REST API refactoring and write integration tests for payment module`)를 입력할 때 기존 `2~40자` 제한 때문에 문장이 도중에 잘리거나 저장이 거부된다.
- Desktop에서 제공할 가치: 목표 문구 최대 길이를 `2~100자`로 상향해 한국어·영어 모두 자연스러운 한 문장 목표로 입력·저장·집중 시작·세션 중 할 일 추가가 가능하게 한다.

## 사용자 흐름

1. 새 할 일 적기(`GoalSetting`)에서 최대 100자까지 목표를 입력하고 `100/100` 카운터와 안내 문구(`2~100자`, `100자까지 입력할 수 있어요.`)를 확인한다.
2. AI 질문(`scope`)·후보 선택(`candidates`)·나눈 할 일 확인(`review`)·세션 중 할 일 추가(`AddSessionGoal`)에서도 100자 목표와 답변이 잘리거나 거부되지 않고 저장된다.
3. 할 일 고르기(`TodoPick`), 집중 준비(`SessionSetup`), 집중 화면(`FocusSession`), 홈(`HomeDashboard`), 기록(`Records`) 등 말줄임 영역에서는 전체 문구를 `title` 툴팁으로 확인할 수 있다.

## Desktop 상세 동작

- 진입 조건: 로그인 후 새 할 일 적기(`/goal/`) 또는 진행 중 세션의 할 일 추가 모달(`AddSessionGoal`).
- 정상 동작: 코드 포인트(`[...text.trim()].length`) 기준 2~100자 입력·IPC 검증·세션 시작 입력 검증을 모두 통과시킨다. 100자를 넘는 AI `normalizedGoalText`는 수동 확인/수정 화면으로 넘겨 사용자가 2~100자로 다듬을 수 있게 둔다.
- 종료 조건: 목표 저장(`POST /api/v1/goals`) 또는 세션 시작 완료.
- 상태 변화: 기존과 동일 (`DRAFT → RUNNING → PAUSED/AUTO_PAUSED → AWAITING_END_CONFIRMATION → ENDING → ENDED/ABANDONED`).

## macOS 권한 및 시스템 기능

- 필요한 권한: 추가 권한 없음.
- 권한 요청 시점: 해당 없음.
- 권한 허용 시: 해당 없음.
- 권한 거부 시: 해당 없음.
- 활성 앱 또는 Bundle Identifier 처리: 변경 없음.

## 화면 및 사용자 경험

- 화면 위치: `features/goal/GoalSetting.tsx`, `features/session/AddSessionGoal.tsx`, `features/dashboard/HomeDashboard.tsx`, `features/records/Records.tsx`
- 주요 컴포넌트: 목표 입력칸·카운터(`.goal-input`, `.counter`), 후보·확인 카드(`.option`, `.goal-card p`, `.review-goals`), 세션 할 일 추가 입력칸(`.add-input`, `.add-count`), 홈·기록 말줄임 제목(`.fo-hero-goal`, `.fo-recent-goal`, `.fo-entry-goal`)
- 알림 문구: `'2~100자'`, `'100자까지 입력할 수 있어요.'`, `'할 일은 2~100자로 적어 주세요.'`, `'2~100자로 적어 주세요.'`
- 로딩·빈 상태·오류 상태: 기존과 동일하되 `GOAL_TEXT_INVALID` 응답 시 `2~100자` 안내로 복귀한다.

## 데이터 및 IPC/API

- Renderer 입력: `goalText` 2~100자(`goalLength`), `scopeAnswer` 최대 100자.
- Main 또는 Preload 전달값: `goal-contract.cts`의 `MAX_GOAL_LENGTH = 100`으로 `isValidGoalText`, `isValidClarifyInput`(`previousAnswers.answer`), `isValidCreateGoalInput`, `parseClarifyResult`, `parseCreatedGoal`을 검증하고 `session-contract.cts`의 `isValidStartInput`도 동일 상한을 적용한다.
- Server·AI 요청 여부: 기존 `/api/v1/goals/clarify`, `/api/v1/goals`, `/api/v1/sessions` 계약 그대로 사용 (BE·AI 100자 반영과 함께 통합 QA 검증).
- 저장 데이터: `sessionStorage`의 임시 선택 목푯값 외 추가 저장 없음.
- 분석 제외 대상: 변경 없음.

## 예외 처리

| 상황 | 사용자에게 보여줄 내용 | Desktop 처리 |
| --- | --- | --- |
| 100자 초과 입력 | HTML `maxLength`로 입력 차단, 붙여넣기·AI 문구 초과 시 `'할 일은 2~100자로 적어 주세요.'` | IPC/Renderer 양쪽에서 `MAX_GOAL_LENGTH` 초과 전송 차단 |
| BE/AI가 아직 40자 상한인 상태에서 41~100자 전송 | `'할 일은 2~100자로 적어 주세요.'` (`GOAL_TEXT_INVALID`) | 기존 오류 복귀 흐름 유지, 통합 QA에서 BE·AI 동시 반영 확인 |

## 보안·개인정보

- 카메라 원본 저장 여부: 해당 없음.
- 화면 원본 저장 여부: 해당 없음.
- 메모리에서 데이터가 유지되는 시간: 기존과 동일.
- Server로 전송하는 최소 데이터: 목표 문구 외 추가 데이터 없음.

## 완료 조건

- [x] 기획 내용 확인
- [x] 정상 흐름 구현 (`MAX_GOAL_LENGTH = 100` 계약·UI·말줄임 `title`)
- [x] 예외 상황 확인 (100자 통과·101자 거부 테스트 및 UI 오류 안내)
- [x] 키보드 사용·접근 가능한 이름·색상 대비·Focus 표시 확인
- [x] 라이트·다크 1280×800·1000×700 캡처 확인 및 디자인 확인 대기
- [x] `*-REPORT.md` 작성
