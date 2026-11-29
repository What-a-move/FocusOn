package com.capstone.backend.report.service;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.analysis.persistence.AnalysisRunRepository;
import com.capstone.backend.auth.persistence.UserDeviceEntity.DeviceType;
import com.capstone.backend.auth.security.FocusOnPrincipal;
import com.capstone.backend.common.api.ApiErrorCode;
import com.capstone.backend.common.api.ApiException;
import com.capstone.backend.goal.persistence.GoalEntity;
import com.capstone.backend.goal.persistence.GoalRepository;
import com.capstone.backend.intervention.dto.InterventionDtos;
import com.capstone.backend.intervention.persistence.InterventionEventEntity;
import com.capstone.backend.intervention.persistence.InterventionEventRepository;
import com.capstone.backend.report.dto.SessionSummaryResponse;
import com.capstone.backend.report.dto.SessionSummaryResponse.ActivityInterval;
import com.capstone.backend.report.dto.SessionSummaryResponse.GoalFocusTime;
import com.capstone.backend.report.dto.SessionSummaryResponse.InterventionHistoryItem;
import com.capstone.backend.report.service.InterventionReturnProjection.Alert;
import com.capstone.backend.report.service.SessionActivityProjection.Pause;
import com.capstone.backend.report.service.SessionActivityProjection.Run;
import com.capstone.backend.session.persistence.LearningSessionEntity;
import com.capstone.backend.session.persistence.LearningSessionRepository;
import com.capstone.backend.session.persistence.SessionExtensionRepository;
import com.capstone.backend.session.persistence.SessionGoalRepository;
import com.capstone.backend.session.persistence.SessionPauseRepository;
import com.capstone.backend.session.persistence.SessionStatus;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 최종 상태의 저장된 결과만 읽어 분석 실패와 무관하게 학습 시간을 제공한다. */
@Service
@RequiredArgsConstructor
public class SessionSummaryService {
  private final LearningSessionRepository sessions;
  private final SessionExtensionRepository extensions;
  private final AnalysisRunRepository runs;
  private final SessionPauseRepository pauses;
  private final SessionGoalRepository sessionGoals;
  private final GoalRepository goals;
  private final InterventionEventRepository interventions;

  /** 종료된 세션은 추가 명령이 불가능하므로 누적 시간을 현재 시각으로 추정하지 않는다. */
  @Transactional(readOnly = true)
  public SessionSummaryResponse get(FocusOnPrincipal principal, String sessionId) {
    if (principal.deviceType() != DeviceType.DESKTOP) {
      throw new ApiException(ApiErrorCode.SESSION_QUERY_FORBIDDEN);
    }
    long id;
    try {
      id = Long.parseLong(sessionId);
      if (id <= 0) {
        throw new NumberFormatException();
      }
    } catch (NumberFormatException exception) {
      throw new ApiException(ApiErrorCode.SESSION_NOT_FOUND);
    }
    var session = sessions.findByIdAndUserId(id, principal.userId())
        .orElseThrow(() -> new ApiException(ApiErrorCode.SESSION_NOT_FOUND));
    if (session.getStatus() != SessionStatus.ENDED
        && session.getStatus() != SessionStatus.ABANDONED) {
      throw new ApiException(ApiErrorCode.SESSION_STATE_INVALID);
    }
    var totals = extensions.summarize(id);
    var stops = pauses.findBySessionIdOrderByPausedAtAscIdAsc(id).stream()
        .map(pause -> new Pause(pause.getPausedAt(), pause.getResumedAt())).toList();
    var activity = project(session, stops);
    var timeline = activity == null ? List.<SessionActivityProjection.Interval>of()
        : activity.timeline();
    var history = history(session, timeline, stops);
    if (activity == null) {
      return new SessionSummaryResponse(session.getId().toString(),
          session.getGoalTextSnapshot(), session.getTargetDurationMs(),
          session.getAccumulatedActiveMs(), session.getStatus(), session.getStartedAt(),
          session.getEndedAt(), totals.getExtensionCount(), totals.getExtendedDurationMs(),
          null, null, null, null, null, history);
    }
    var intervals = timeline.stream()
        .map(item -> new ActivityInterval(item.startedAt(), item.endedAt(), item.relation()))
        .toList();
    return new SessionSummaryResponse(session.getId().toString(), session.getGoalTextSnapshot(),
        session.getTargetDurationMs(), session.getAccumulatedActiveMs(), session.getStatus(),
        session.getStartedAt(), session.getEndedAt(), totals.getExtensionCount(),
        totals.getExtendedDurationMs(), activity.durations().get(Relation.RELATED),
        activity.durations().get(Relation.UNRELATED),
        activity.durations().get(Relation.UNCERTAIN), intervals,
        goalFocusTimes(session, principal.userId(), activity.matchedMsByGoal()), history);
  }

  /**
   * 첫 SENT receipt가 확인된 이탈 알림·휴식 제안만 전송 순서대로 넣는다. 할 일 추가 제안은 포키
   * 반응 집계 대상이 아니다. 복귀는 오판 신고가 아닌 이탈 알림에만 찾는다.
   */
  private List<InterventionHistoryItem> history(LearningSessionEntity session,
      List<SessionActivityProjection.Interval> timeline, List<Pause> stops) {
    var sent = interventions.findBySessionIdOrderByCreatedAtAscIdAsc(session.getId()).stream()
        .filter(event -> event.getDeliveryConfirmedAt() != null
            && (event.getType() == InterventionDtos.Type.OFF_TASK
                || event.getType() == InterventionDtos.Type.BREAK_SUGGESTION))
        .sorted(Comparator.comparing(InterventionEventEntity::getDeliveryConfirmedAt)
            .thenComparing(InterventionEventEntity::getId))
        .toList();
    var alerts = sent.stream().map(event -> new Alert(event.getDeliveryConfirmedAt(),
        event.getType() == InterventionDtos.Type.OFF_TASK
            && event.getStatus() != InterventionDtos.Status.NOT_OFF_TASK)).toList();
    var returns = InterventionReturnProjection.returns(alerts, timeline, stops,
        session.getEndedAt());
    List<InterventionHistoryItem> items = new ArrayList<>();
    for (int index = 0; index < sent.size(); index++) {
      var event = sent.get(index);
      items.add(new InterventionHistoryItem(event.getId().toString(), event.getType(),
          event.getStatus(), event.getDeliveryConfirmedAt(), returns.get(index), null));
    }
    return items;
  }

  private SessionActivityProjection.Result project(LearningSessionEntity session,
      List<Pause> stops) {
    var observed = runs.findAllBySessionIdOrderByObservedAtAscIdAsc(session.getId()).stream()
        .map(run -> new Run(run.getId(), run.getObservedAt(), run.isCurrentEligible(),
            run.getRelation(), run.getAnalysisStatus(), run.getContentSource(),
            run.getMatchStatus(), run.getMatchedGoalId()))
        .toList();
    return SessionActivityProjection.project(session.getStartedAt(), session.getEndedAt(),
        stops, observed);
  }

  /** 현재 할 일은 위치 순으로 모두 보이고, 중간에 교체된 할 일은 맞은 시간이 있을 때만 붙는다. */
  private List<GoalFocusTime> goalFocusTimes(LearningSessionEntity session, long userId,
      Map<Long, Long> matched) {
    Map<Long, String> titles = new LinkedHashMap<>();
    for (var goal : sessionGoals.findByIdSessionIdOrderByIdPositionAsc(session.getId())) {
      titles.put(goal.getGoalId(), goal.getGoalTextSnapshot());
    }
    if (titles.isEmpty()) {
      titles.put(session.getGoal().getId(), session.getGoalTextSnapshot());
    }
    var replaced = matched.keySet().stream().filter(goalId -> !titles.containsKey(goalId))
        .toList();
    for (GoalEntity goal : goals.findAllById(replaced)) {
      if (goal.getUser().getId() == userId) {
        titles.put(goal.getId(), goal.getGoalText());
      }
    }
    List<GoalFocusTime> result = new ArrayList<>();
    titles.forEach((goalId, title) -> result.add(new GoalFocusTime(goalId.toString(), title,
        matched.getOrDefault(goalId, 0L))));
    return result;
  }
}
