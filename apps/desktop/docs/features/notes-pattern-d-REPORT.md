# Desktop 학습 노트·패턴 D안 결과 리포트

## 기본 정보

- 기능 ID: #538
- 담당 영역: Frontend Desktop
- 작성일: 2026-12-07
- 관련 기획서: [D안 기획서](notes-pattern-d-PLAN.md)
- 관련 Issue: [#538](https://github.com/What-a-move/FocusOn/issues/538)
- 작업 Branch: `feat/538-notes-pattern-d`

## 구현 결과

- 학습 노트 목록은 포키 말풍선, 3열 카드, 날짜·집중 시간, 개념 태그와 추가 목록 상태를 보여 준다.
- 상세는 시작과 종료 시각, 집중 고리, 개요, 개념 카드와 세션 근거를 보여 준다. 목록과 집중 리포트의 돌아가기 링크를 유지한다.
- 패턴은 7일·30일 전환, 7개 시간대의 금색 표와 집중률 설명, 할 일별 막대, 첫 이탈 분포를 보여 준다. 미리 알림은 패턴 화면에서 켜고 끄며 기존 집중 설정에 저장한다.
- 시안의 포키 자세는 앱에 이미 들어 있는 `poki-writing.png`를 사용했다. 작은 창에서는 상세의 포키 말풍선을 접고 세로 간격을 줄였다.
- D안에서 빠진 기존 복사, 다음 시작 지점, 추가 할 일 수, 패턴의 최저 칸 요약·분석 시간 표시는 제거했다.

## 데이터 및 제한사항

- 서버 `timeSlots`의 7칸을 D안대로 합치지 않고 새벽(0–6)·아침(6–9)·오전(9–12)·점심(12–15)·오후(15–18)·저녁(18–21)·밤(21–24)으로 그린다. 판정 30분 미만 칸은 기록 없음이라 4칸일 때보다 빈 칸이 늘 수 있다.
- 첫 이탈 분포는 `firstOffTaskMs`에 들어 있는 최대 10회 표본만 그린다. 기간 전체의 분별 회차 수는 현재 계약에서 확인할 수 없다.
- 노트는 시안에 필요한 값을 현재 계약에서 읽거나 계산할 수 있다. 시작·종료 시각이 없으면 집중 고리의 분모를 만들지 않는다. 목록 집계는 받은 카드에 한한다.
- 세션 요약의 `createdAt`, `privacyBlockedDurationMs`, 회차별 카메라 사용 상태는 이전 작업의 백엔드 요청으로 초안에 함께 적었다.

## 변경 파일

| 파일 경로 | 변경 내용 |
| --- | --- |
| `features/notes/StudyNote.tsx`, `features/notes/notes.css` | 목록·상세와 로딩·오류·빈 상태 |
| `features/records/Records.tsx`, `features/records/RecordPatterns.tsx`, `features/records/record-patterns.css` | 패턴 레이아웃, 기간 전환, 차트, 알림 저장 |

## 검증 결과

- `npx tsc --noEmit` 통과.
- `pnpm lint` 오류 0개. 기존 온보딩 이미지 경고 2개.
- `pnpm test:electron` 262개 통과. macOS 26.6.1, arm64, Electron 44 계열.
- Next.js와 Playwright Chromium에서 `window.focusOn` 모의 응답으로 29개 상태를 4개 크기·테마 조합에서 확인했다.
- 추가 조회 실패 뒤 재시도, 상세 뒤로 링크 두 가지, 30일에서 7일 전환, 표의 마우스·키보드 설명, 알림 스위치 키보드 전환과 저장 실패를 확인했다.

| 창 크기 | 테마 | 캡처 | 전체 스크롤·버튼 넘침 |
| --- | --- | ---: | --- |
| 1280×800 | 라이트 | 29 | 0 |
| 1280×800 | 다크 | 29 | 0 |
| 1000×700 | 라이트 | 29 | 0 |
| 1000×700 | 다크 | 29 | 0 |

긴 목록은 목록 영역, 긴 개요는 상세 개요 영역에서만 스크롤한다. 일반 개념 카드 4개는 두 창 크기에 들어온다. 모의 응답을 사용해 화면을 확인했으므로 실제 계정으로 알림 저장과 macOS 알림 발생을 확인하는 작업은 남아 있다.

## 오류 기록

- [작은 창의 상세 카드 잘림](notes-pattern-d-detail-small-window-ERROR.md)을 확인하고 수정했다.
- [범례의 "기록 없음" 칸 색](notes-pattern-d-legend-empty-swatch-ERROR.md)을 고쳤다.
- 첫 Electron 실행에서 샌드박스의 Swift 캐시 쓰기와 로컬 OAuth 콜백 바인딩이 막혔다. 임시 캐시 디렉터리와 로컬 포트 접근을 사용한 재실행에서 전체 통과했다.

## 캡처와 백엔드 요청 초안

- `FocusOn-design/captures/notes-pattern-d/`의 `states-*.png`는 크기·테마·화면별 모음이고, `states/`에는 상태별 원본을 저장했다.
- 7칸 전환 뒤의 패턴은 `pattern-7slots-*.png`다. 4칸일 때의 패턴 모음·비교 이미지는 `old-4slots/`로 옮겼다.
- `compare-*.png`는 1280×800의 D안과 앱을 나란히 놓은 이미지다. 측정 원본은 `measurements.json`에 있다.
- `backend-request.md`에 팀에 전달할 문안을 저장했다.

## 사용자가 결정해야 할 것

- D안 적용 결과의 디자인 확인이 남아 있다(PR은 draft).
- 시간대는 7칸으로 확정했다(2026-12-07). 백엔드 변경은 없다.

## 문서 갱신 확인

- [x] `CONTEXT.md`, `NEXT_TASK.md`, `DECISION_RECORD.md` 갱신
- [x] PR에 이 리포트 연결
