package com.capstone.backend.report.dto;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.session.persistence.SessionStatus;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;

/** 서버가 확정한 종료 결과와 실제 연장 이력이다. 미집계 선택 필드는 생략한다. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record SessionSummaryResponse(String sessionId, String goalSnapshot,
    long targetDurationMs, long accumulatedActiveMs, SessionStatus status,
    Instant startedAt, Instant endedAt, long extensionCount, long extendedDurationMs,
    Long relatedDurationMs, Long unrelatedDurationMs, Long uncertainDurationMs,
    List<ActivityInterval> activityTimeline, List<GoalFocusTime> goalFocusTimes) {

  /** 판정이 확정된 시간 구간이다. 시간순이며 겹치지 않는다. */
  public record ActivityInterval(Instant startedAt, Instant endedAt, Relation relation) {}

  /** 할 일별로 MATCHED 판정이 이어진 시간이다. 제목은 회차에 고정한 값이다. */
  public record GoalFocusTime(String goalId, String goalTextSnapshot, long matchedActiveMs) {}
}
