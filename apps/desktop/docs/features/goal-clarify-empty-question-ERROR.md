# 목표 질문 마지막 차례 빈 응답 ERROR

## 증상
할 일 세우기에서 질문 2/2에 답하면 "할 일을 살펴보지 못했어요. 다시 시도하거나 지금 문구로 저장할 수 있어요."가 뜬다(2026-11-30 배포 서버, 여러 번 재현).

## 실제 원인 (로그 확인)
- `focuson.log` 11:24:26 `POST /api/v1/goals/clarify` 200, `INVALID_RESPONSE`
- shape: `clarityStatus=NEEDS_QUESTION normalizedGoalText=null question=null suggestions[0] goalCandidates[0]`
- 배포된 AI가 마지막 차례에 "질문이 필요하다"고 하면서 질문·추천을 비워 보낸다(#427 미반영 추정).
- Desktop `parseClarifyResult`가 이 응답을 계약 위반으로 거부해 오류 화면이 떴다.

## 수정
- `electron/shared/goal-contract.cts`: AMBIGUOUS인데 질문·추천이 비어도 거부하지 않는다.
- 화면(`GoalSetting.tsx`)은 원래대로 `exhausted()`로 넘어가 "질문을 모두 썼어요. 문장을 고치거나 지금 문구로 바로 정할 수 있어요."를 보여 준다.
- 테스트: `tests/electron/goal-service.test.cjs` 기대값 변경.

## 남은 일
AI 서버를 최신 dev로 다시 배포해 마지막 차례에 CLEAR나 추천을 돌려주게 해야 한다.
