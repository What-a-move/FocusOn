# 위젯 지우기 실패 뒤 다시 지우지 않음

- 발견: PR #523 리뷰
- 증상: 오늘 수치를 표시한 뒤 조회에 실패했고 위젯 도우미의 삭제까지 실패하면, 이전 숫자가 위젯에 계속 남을 수 있었다.
- 실제 원인: `ProgressSurfaces`가 `publish(null)`이 끝나기 전에 `publishedDate`를 비워, 다음 조회 실패에서는 지우기를 건너뛰었다.
- 해결: `publishedDate`를 유지해 조회가 실패할 때마다 지우기를 요청한다. 성공한 중복 지우기는 `widget-publisher.cts`가 걸러낸다.
- 확인: `tests/electron/progress-surfaces.test.cjs`에 재요청 테스트 추가
