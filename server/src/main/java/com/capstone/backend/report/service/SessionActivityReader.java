package com.capstone.backend.report.service;

import com.capstone.backend.analysis.persistence.AnalysisRunEntity.MessengerScope;
import com.capstone.backend.analysis.persistence.AnalysisRunRepository;
import com.capstone.backend.report.service.SessionActivityProjection.Pause;
import com.capstone.backend.report.service.SessionActivityProjection.Result;
import com.capstone.backend.report.service.SessionActivityProjection.Run;
import com.capstone.backend.session.persistence.SessionPauseRepository;
import java.time.Instant;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 회차 요약과 일간 리포트가 같은 기준으로 판정 시간을 읽게 한다. */
@Component
@RequiredArgsConstructor
public class SessionActivityReader {
  private final AnalysisRunRepository runs;
  private final SessionPauseRepository pauses;

  /** 회차의 멈춤 구간이다. */
  public List<Pause> pauses(long sessionId) {
    return pauses.findBySessionIdOrderByPausedAtAscIdAsc(sessionId).stream()
        .map(pause -> new Pause(pause.getPausedAt(), pause.getResumedAt())).toList();
  }

  /** 분석 기록이 없으면 null이다. */
  public Result read(long sessionId, Instant startedAt, Instant endedAt, List<Pause> stops) {
    var observed = runs.findAllBySessionIdOrderByObservedAtAscIdAsc(sessionId).stream()
        .map(run -> new Run(run.getId(), run.getObservedAt(), run.isCurrentEligible(),
            run.getRelation(), run.getAnalysisStatus(), run.getContentSource(),
            run.getMatchStatus(), run.getMatchedGoalId(),
            run.getMessengerScope() == MessengerScope.OTHER))
        .toList();
    return SessionActivityProjection.project(startedAt, endedAt, stops, observed);
  }
}
