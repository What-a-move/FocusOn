# 포키 알림 후 바로 돌아옴 QA

- 이슈 [#450](https://github.com/What-a-move/FocusOn/issues/450), 서버 기준 `dev` `05f98d2`.
- 전체 빌드와 Checkstyle 통과. H2 596건 중 실패·오류 0건, 생략 18건.
- 격리 PostgreSQL에서 포키 전송 이력·회차 리포트·복귀 계산 47건 전부 통과.
- 0초, 30초 직전, 정확히 30초, 30초 초과 및 복귀 미확인을 검증했다. 종료 요약 HTTP의 true·false·명시적 null을 확인했다.
- Desktop 파서의 동일 시각 복귀 누락은 #450에 인계용으로 기록했다. Notion 반영과 Desktop 실제 화면 QA는 미완료다.
