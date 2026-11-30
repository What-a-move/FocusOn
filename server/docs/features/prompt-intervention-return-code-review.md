# 포키 알림 후 바로 돌아옴 계산 리뷰

- 이슈 [#450](https://github.com/What-a-move/FocusOn/issues/450).
- 독립 리뷰에서 서버의 30초 경계와 기존 nullable 계약을 확인했다. 이전 DTO 설명을 고치고 실제 HTTP 응답에서 true, false, 명시적 null을 검증하는 회귀를 추가했다.
- Desktop은 `returnedAt == deliveredAt`을 제외한다. 현재 계약상 유효한 0초 복귀와 밀리초 단위에서 같아지는 복귀를 집계하도록 담당자에게 전달할 내용은 이슈에 기록했다.
