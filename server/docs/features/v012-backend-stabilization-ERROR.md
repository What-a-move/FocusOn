# Backend 개발 중 오류 보고서

> v0.1.2 Backend 정합성·실배포 안정화 작업 중 발생한 오류를 기록한다.
> 비밀번호·토큰·API Key·개인정보는 기록하지 않는다.

## 오류 기본 정보

- 오류 번호: V012-BE-001
- 기능명: v0.1.2 Backend 정합성·실배포 안정화
- 발생 일시: 2026-12-20 (v0.1.1 실배포 감사에서 확인)
- 작성자: 박진욱
- 심각도: 치명적
- 상태: 해결 (이 Branch에서 수정, 배포 전)
- 관련 Issue: #681 · PR: (dev 대상 PR)

## 오류 제목

- 집중 중 1번 목표를 교체하면 화면 분석이 모두 `422 GOAL_CONTEXT_MISMATCH`로 실패한다.

## 원인

- `SessionService`의 `replaceGoalId`는 `session_goals` 1번 자리만 바꾸고 `learning_sessions.goal_id`·`goal_text_snapshot`은 그대로 둔다.
- `AnalysisRunStore.prepare()`가 `Prepared`에는 옛 `session.getGoal()`을, `verifiedGoals[0]`에는 새 목표를 넣는다.
- AI `relevance_contract.py`가 두 값이 다르면 422로 거절한다.

## 해결

- `Prepared.goalId`·`goalSnapshot`을 `verifiedGoals[0]` 기준으로 채운다.

---

## 오류 기본 정보

- 오류 번호: V012-BE-002
- 심각도: 높음
- 상태: 해결 (이 Branch에서 수정, 배포 전)

## 오류 제목

- `AnalysisAiClient`가 HTTP/2 기본값으로 `Upgrade: h2c`를 보내 uvicorn(httptools)이 POST 본문을 버리고 422를 반환한다.

## 해결

- `HttpClient.Version.HTTP_1_1`로 고정한다. 배포 전까지 EC2 `focuson-ai`는 `--http h11`을 유지한다.

---

## 오류 기본 정보

- 오류 번호: V012-BE-003
- 심각도: 높음
- 상태: 해결 (이 Branch에서 수정, 배포 전)

## 오류 제목

- `PAUSED`·`AUTO_PAUSED`·`AWAITING_END_CONFIRMATION` 세션이 정리되지 않아 재설치·다른 Mac에서 `409 SESSION_ACTIVE_EXISTS`와 `404 SESSION_NOT_FOUND`가 반복되며 계정이 잠긴다.

## 해결

- 기기 해제·계정 삭제 시 활성 세션을 `ABANDONED`로 바꾼다.
- 비-RUNNING 세션이 24시간 방치되면 정리한다.
- runner 기기가 해제된 세션은 같은 사용자의 다른 Desktop에서 종료할 수 있게 한다.

<!-- 구현·테스트 중 새로 발생한 오류는 아래에 추가한다. -->
