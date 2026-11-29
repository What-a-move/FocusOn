package com.capstone.backend.report.service;

import com.capstone.backend.auth.persistence.UserDeviceEntity.DeviceType;
import com.capstone.backend.auth.security.FocusOnPrincipal;
import com.capstone.backend.common.api.ApiErrorCode;
import com.capstone.backend.common.api.ApiException;
import com.capstone.backend.report.dto.PatternResponse;
import com.capstone.backend.report.persistence.ReportReadRepository;
import com.capstone.backend.report.persistence.ReportReadRepository.PatternRow;
import java.time.Clock;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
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
    for (PatternRow row : current) {
      var stops = activityReader.pauses(row.getSessionId());
      var activity = activityReader.read(row.getSessionId(), row.getStartedAt(),
          row.getEndedAt(), stops);
      if (activity != null) {
        aggregator.add(activity.timeline(), zone);
        samples.add(PatternAggregator.firstOffTaskMs(row.getStartedAt(), activity.timeline(),
            stops));
      }
    }
    return new PatternResponse(current.size(), aggregator.timeSlots(), List.of(),
        latest(samples), latest(previousSamples(previous)));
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
