package com.capstone.backend.report.dto;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.intervention.dto.InterventionDtos;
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
    Long excludedDurationMs, Long privacyBlockedDurationMs,
    List<ActivityInterval> activityTimeline, List<GoalFocusTime> goalFocusTimes,
    List<InterventionHistoryItem> interventionHistory,
    List<WaitingInterval> waitingIntervals) {
  /** 목표 시간에 닿은 뒤 연장·종료까지 기다린 구간이다. 활동 시간과 판정 합계에 들어가지 않는다. */
  public record WaitingInterval(Instant startedAt, Instant endedAt) {}


  /** 판정이 확정된 시간 구간이다. 시간순이며 겹치지 않는다. */
  public record ActivityInterval(Instant startedAt, Instant endedAt, Relation relation) {}

  /** 할 일별로 MATCHED 판정이 이어진 시간이다. 제목은 회차에 고정한 값이다. */
  public record GoalFocusTime(String goalId, String goalTextSnapshot, long matchedActiveMs) {}

  /**
   * 실제 전송이 확인된 포키 알림이다. returnedAt은 같은 실행 구간에서 서버가 확인한 첫 관련 화면
   * 시각이며 없으면 null이다. returnedPromptly는 전송 확인부터 30초 이내 복귀 여부이며,
   * 복귀 미확인 시 null이다.
   */
  @JsonInclude(JsonInclude.Include.ALWAYS)
  public record InterventionHistoryItem(String interventionId, InterventionDtos.Type type,
      InterventionDtos.Status status, Instant deliveredAt, Instant returnedAt,
      Boolean returnedPromptly) {}
}
