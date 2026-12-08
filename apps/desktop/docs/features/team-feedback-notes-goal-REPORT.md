# 학습 노트와 목표 입력 팀 피드백 결과

## 기본 정보

- 대상: Frontend Desktop
- 작성일: 2026-12-08
- 관련 [기획](team-feedback-notes-goal-PLAN.md), [이슈 #555](https://github.com/What-a-move/FocusOn/issues/555)
- 브랜치: `codex/555-desktop-team-feedback`

## 구현 결과

| 파일 | 반영 내용 |
| --- | --- |
| `StudyNote.tsx`, `notes.css` | 상세 노트에 기존 `nextStartPrompt` 제목·문단 표시, 근거 부족 제목 변경. 긴 문단과 개념 목록은 각각 키보드로 읽을 수 있다. |
| `GoalSetting.tsx` | 입력이 실제로 달라질 때 질문 횟수·소진 상태를 초기화한다. ‘아니에요’로 돌아와 같은 문장으로 진행하면 질문 횟수를 유지한다. |

## 검증

- 타입 검사, 린트(기존 이미지 경고 2건), Electron 테스트 263개 및 빌드 통과.
- 브라우저 모의 응답에서 1280×800·1000×700, 라이트·다크를 확인했다. 긴 문단의 마지막 문장과 개념 5개에 접근할 수 있고 문서 전체 스크롤은 없다.
- 질문 두 번 소진 후 같은 문장으로 다시 보내면 질문이 나오지 않는다. 문장을 고치고 저장을 누르면 새 질문이 1/2로 표시된다.
- #532와 #525를 포함한 `dev`를 병합한 뒤 타입 검사·린트·빌드, Electron 테스트 264개, 모의 응답 캡처 36장을 다시 확인했다.
- [Electron 설치 경쟁 오류 기록](team-feedback-notes-goal-electron-install-race-ERROR.md)

## 다음 작업

- 캡처 검토 후 PR을 만든다. 실제 계정과 설치 앱은 통합 QA에서 확인한다.
