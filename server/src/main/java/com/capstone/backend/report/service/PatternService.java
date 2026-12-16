package com.capstone.backend.report.service;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.auth.persistence.UserDeviceEntity.DeviceType;
import com.capstone.backend.auth.security.FocusOnPrincipal;
import com.capstone.backend.common.api.ApiErrorCode;
import com.capstone.backend.common.api.ApiException;
import com.capstone.backend.report.dto.PatternResponse;
import com.capstone.backend.report.persistence.ReportReadRepository;
import com.capstone.backend.report.persistence.ReportReadRepository.PatternRow;
import com.capstone.backend.report.service.SessionActivityProjection.Interval;
import com.capstone.backend.session.persistence.SessionGoalRepository;
import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 최근 7·30일 누적 패턴이다(#420). 확정 종료(ENDED·ABANDONED) 세션만 세고, 회차 요약·일간 리포트와
 * 같은 판정 투영을 쓴다. 기간은 요청 시간대의 오늘을 포함하며 세션 날짜는 시작 당시 날짜다.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class PatternService {
  static final int MAX_SAMPLES = 10;
  private final ReportReadRepository reports;
  private final SessionActivityReader activityReader;
  private final SessionGoalRepository sessionGoals;
  private final Clock clock;

  /** 비교 기간은 바로 앞의 같은 길이 날짜 구간이다. */
  public PatternResponse patterns(FocusOnPrincipal principal, int days, String timeZone) {
    if (principal.deviceType() != DeviceType.DESKTOP) {
      throw new ApiException(ApiErrorCode.SESSION_QUERY_FORBIDDEN);
    }
    if (days != 7 && days != 30) {
      throw new ApiException(ApiErrorCode.VALIDATION_ERROR);
    }
    ZoneId zone = zone(timeZone);
    LocalDate end = LocalDate.now(clock.withZone(zone)).plusDays(1);
    LocalDate first = end.minusDays(days);
    var rows = reports.findPatternRows(principal.userId(), first.minusDays(days), end).stream()
        .sorted(Comparator.comparing(PatternRow::getStartedAt)
            .thenComparing(PatternRow::getSessionId)).toList();
    var current = rows.stream().filter(row -> !row.getStudyDate().isBefore(first)).toList();
    var previous = rows.stream().filter(row -> row.getStudyDate().isBefore(first)).toList();

    var aggregator = PatternAggregator.create();
    var samples = new ArrayList<Long>();
    var types = new LinkedHashMap<String, long[]>();
    for (PatternRow row : current) {
      var stops = activityReader.pauses(row.getSessionId());
      var activity = activityReader.read(row.getSessionId(), row.getStartedAt(),
          row.getEndedAt(), stops);
      if (activity != null) {
        aggregator.add(activity.timeline(), zone);
        addGoalType(types, row.getSessionId(), activity.timeline());
        samples.add(PatternAggregator.firstOffTaskMs(row.getStartedAt(), activity.timeline(),
            stops));
      }
    }
    return new PatternResponse(current.size(), aggregator.timeSlots(), goalTypes(types),
        latest(samples), latest(previousSamples(previous)), histogram(samples));
  }

  /** 이탈이 없던 회차(null)는 빼고 분 단위로 센다. */
  private static List<PatternResponse.FirstOffTaskBucket> histogram(List<Long> samples) {
    var counts = new TreeMap<Long, Integer>();
    for (Long sample : samples) {
      if (sample != null) {
        counts.merge(Math.round(sample / 60_000.0), 1, Integer::sum);
      }
    }
    return counts.entrySet().stream()
        .map(entry -> new PatternResponse.FirstOffTaskBucket(entry.getKey(), entry.getValue()))
        .toList();
  }

  /** 회차의 판정 시간을 첫 번째 할 일의 종류에 더한다(#478). 할 일 기록이 없으면 넣지 않는다. */
  private void addGoalType(Map<String, long[]> types, long sessionId, List<Interval> timeline) {
    var goals = sessionGoals.findByIdSessionIdOrderByIdPositionAsc(sessionId);
    if (goals.isEmpty()) {
      return;
    }
    long related = 0;
    long judged = 0;
    for (Interval interval : timeline) {
      long millis = Duration.between(interval.startedAt(), interval.endedAt()).toMillis();
      if (interval.relation() == Relation.RELATED) {
        related += millis;
        judged += millis;
      } else if (interval.relation() == Relation.UNRELATED) {
        judged += millis;
      }
    }
    if (judged > 0) {
      long[] sum = types.computeIfAbsent(
          GoalTypeClassifier.classify(goals.getFirst().getGoalTextSnapshot()),
          label -> new long[2]);
      sum[0] += related;
      sum[1] += judged;
    }
  }

  /** 분석 시간이 긴 종류부터 돌려준다. */
  private static List<PatternResponse.GoalType> goalTypes(Map<String, long[]> types) {
    return types.entrySet().stream()
        .map(entry -> new PatternResponse.GoalType(entry.getKey(), entry.getValue()[0],
            entry.getValue()[1]))
        .sorted(Comparator.comparingLong(PatternResponse.GoalType::judgedMs).reversed()
            .thenComparing(PatternResponse.GoalType::label))
        .toList();
  }

  /** 이전 기간은 최근 회차부터 최대 표본 수만 읽는다. */
  private List<Long> previousSamples(List<PatternRow> previous) {
    var samples = new ArrayList<Long>();
    for (int index = previous.size() - 1; index >= 0 && samples.size() < MAX_SAMPLES; index--) {
      PatternRow row = previous.get(index);
      var stops = activityReader.pauses(row.getSessionId());
      var activity = activityReader.read(row.getSessionId(), row.getStartedAt(),
          row.getEndedAt(), stops);
      if (activity != null) {
        samples.addFirst(PatternAggregator.firstOffTaskMs(row.getStartedAt(),
            activity.timeline(), stops));
      }
    }
    return samples;
  }

  /** 분석된 회차 중 최근 최대 10회를 오래된 순으로 둔다. null은 확인된 이탈 없음이다. */
  private static List<Long> latest(List<Long> samples) {
    return java.util.Collections.unmodifiableList(new ArrayList<>(
        samples.subList(Math.max(0, samples.size() - MAX_SAMPLES), samples.size())));
  }

  private static ZoneId zone(String value) {
    if (value == null || value.isBlank() || value.length() > 64) {
      throw new ApiException(ApiErrorCode.VALIDATION_ERROR);
    }
    try {
      return ZoneId.of(value);
    } catch (DateTimeException exception) {
      throw new ApiException(ApiErrorCode.VALIDATION_ERROR);
    }
  }
}
