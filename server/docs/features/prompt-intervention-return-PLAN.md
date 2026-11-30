# 포키 알림 뒤 바로 돌아옴 계산

- 이슈 [#450](https://github.com/What-a-move/FocusOn/issues/450), 선행 [#418](https://github.com/What-a-move/FocusOn/issues/418).
- 첫 SENT 확인부터 검증된 `returnedAt`까지 30초 이하이면 `returnedPromptly=true`, 30초를 초과하면 `false`를 전달한다(2026-11-30 확정).
- 유효한 복귀가 없거나 오판 신고·휴식 제안이면 `null`을 전달한다. 기존 `returnedAt`을 그대로 사용한다.
- 세션 요약의 기존 필드를 채운다. 새 API·DB 컬럼·클라이언트 변경은 없다.
- 0초, 30초 직전·일치·직후와 복귀 미확인 조건을 확인한다.
