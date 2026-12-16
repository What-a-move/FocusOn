package com.capstone.backend.report.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.auth.persistence.UserDeviceEntity.DeviceType;
import com.capstone.backend.auth.security.FocusOnPrincipal;
import com.capstone.backend.common.api.ApiException;
import com.capstone.backend.report.dto.PatternResponse;
import com.capstone.backend.report.persistence.ReportReadRepository;
import com.capstone.backend.report.persistence.ReportReadRepository.PatternRow;
import com.capstone.backend.report.service.SessionActivityProjection.Interval;
import com.capstone.backend.report.service.SessionActivityProjection.Result;
import com.capstone.backend.session.persistence.SessionGoalEntity;
import com.capstone.backend.session.persistence.SessionGoalRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** 기간 분리·표본 수·분석 안 된 회차 생략을 검증한다(#420). */
class PatternServiceTests {
  private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
  private final ReportReadRepository reports = mock(ReportReadRepository.class);
  private final SessionActivityReader reader = mock(SessionActivityReader.class);
  private final SessionGoalRepository goals = mock(SessionGoalRepository.class);
  private final PatternService service = new PatternService(reports, reader, goals,
      Clock.fixed(Instant.parse("2026-11-29T14:59:59Z"), SEOUL));
  private final FocusOnPrincipal desktop = new FocusOnPrincipal(1L, 2L, 3L, DeviceType.DESKTOP);

  @Test
  void splitsCurrentAndPreviousWindowsAndKeepsLatestTenSamples() {
    LocalDate today = LocalDate.of(2026, 11, 29);
    var rows = new ArrayList<PatternRow>();
    for (long id = 1; id <= 12; id++) {
      rows.add(row(id, today.minusDays(id % 7), Instant.parse("2026-01-01T00:00:00Z")
          .plusSeconds(id * 3600)));
    }
    rows.add(row(20, today.minusDays(8), Instant.parse("2025-12-01T00:00:00Z")));
    rows.add(row(21, today.minusDays(9), Instant.parse("2025-11-30T00:00:00Z")));
    when(reports.findPatternRows(eq(1L), eq(today.minusDays(13)), eq(today.plusDays(1))))
        .thenReturn(rows);
    when(reader.pauses(anyLong())).thenReturn(List.of());
    when(reader.read(anyLong(), any(), any(), any())).thenAnswer(call -> {
      long id = call.getArgument(0);
      Instant start = call.getArgument(1);
      if (id == 21) {
        return null;
      }
      var relation = id % 2 == 0 ? Relation.UNRELATED : Relation.RELATED;
      return new Result(Map.of(), List.of(new Interval(start.plusSeconds(id), start.plusSeconds(
          600), relation)), Map.of());
    });

    var result = service.patterns(desktop, 7, "Asia/Seoul");

    assertEquals(12, result.sessionCount());
    assertEquals(Arrays.asList(null, 4_000L, null, 6_000L, null, 8_000L, null, 10_000L, null,
        12_000L), result.firstOffTaskMs());
    assertEquals(List.of(20_000L), result.previousFirstOffTaskMs());
    assertEquals(List.of(), result.goalTypes());
    // 분포는 최근 10회로 자르지 않고 현재 기간의 이탈 회차 6개를 모두 센다(#545).
    assertEquals(List.of(new PatternResponse.FirstOffTaskBucket(0, 6)),
        result.firstOffTaskHistogram());
  }

  /** 분은 반올림하고 오름차순이며, 이탈이 없는 회차는 세지 않는다(#545). */
  @Test
  void countsFirstOffTaskByRoundedMinute() {
    LocalDate today = LocalDate.of(2026, 11, 29);
    Instant at = Instant.parse("2026-11-29T00:00:00Z");
    when(reports.findPatternRows(eq(1L), any(), any())).thenReturn(
        List.of(row(1, today, at), row(2, today, at), row(3, today, at), row(4, today, at)));
    when(reader.pauses(anyLong())).thenReturn(List.of());
    var offsets = Map.of(1L, 720_000L, 2L, 89_999L, 3L, 90_000L);
    when(reader.read(anyLong(), any(), any(), any())).thenAnswer(call -> {
      Long offset = offsets.get(call.<Long>getArgument(0));
      var relation = offset == null ? Relation.RELATED : Relation.UNRELATED;
      Instant from = at.plusMillis(offset == null ? 0 : offset);
      return new Result(Map.of(), List.of(new Interval(from, from.plusSeconds(10), relation)),
          Map.of());
    });

    var result = service.patterns(desktop, 7, "Asia/Seoul");

    assertEquals(List.of(new PatternResponse.FirstOffTaskBucket(1, 1),
        new PatternResponse.FirstOffTaskBucket(2, 1),
        new PatternResponse.FirstOffTaskBucket(12, 1)), result.firstOffTaskHistogram());
  }

  /** 첫 번째 할 일의 종류로 관련·무관 시간만 더하고, 분석 시간이 긴 종류가 먼저다(#478). */
  @Test
  void sumsJudgedTimeByTheFirstGoalType() {
    LocalDate today = LocalDate.of(2026, 11, 29);
    Instant at = Instant.parse("2026-11-29T00:00:00Z");
    when(reports.findPatternRows(eq(1L), any(), any()))
        .thenReturn(List.of(row(1, today, at), row(2, today, at), row(3, today, at)));
    when(reader.pauses(anyLong())).thenReturn(List.of());
    when(reader.read(anyLong(), any(), any(), any())).thenReturn(new Result(Map.of(), List.of(
        new Interval(at, at.plusSeconds(60), Relation.RELATED),
        new Interval(at.plusSeconds(60), at.plusSeconds(80), Relation.UNRELATED),
        new Interval(at.plusSeconds(80), at.plusSeconds(200), Relation.UNCERTAIN)), Map.of()));
    var coding = goal("로그인 API 구현");
    var reading = goal("React 문서 읽기");
    when(goals.findByIdSessionIdOrderByIdPositionAsc(1L)).thenReturn(List.of(reading));
    when(goals.findByIdSessionIdOrderByIdPositionAsc(2L)).thenReturn(List.of(coding, reading));
    when(goals.findByIdSessionIdOrderByIdPositionAsc(3L)).thenReturn(List.of(coding));

    var result = service.patterns(desktop, 7, "Asia/Seoul");

    assertEquals(List.of(new PatternResponse.GoalType("코딩", 120_000, 160_000),
        new PatternResponse.GoalType("읽기·정리", 60_000, 80_000)), result.goalTypes());
  }

  private static SessionGoalEntity goal(String text) {
    var goal = mock(SessionGoalEntity.class);
    when(goal.getGoalTextSnapshot()).thenReturn(text);
    return goal;
  }

  @Test
  void rejectsOtherRangesZonesAndDevices() {
    assertThrows(ApiException.class, () -> service.patterns(desktop, 14, "Asia/Seoul"));
    assertThrows(ApiException.class, () -> service.patterns(desktop, 7, "Mars/Base"));
    assertThrows(ApiException.class, () -> service.patterns(desktop, 7, " "));
    assertThrows(ApiException.class, () -> service.patterns(
        new FocusOnPrincipal(1L, 2L, 3L, DeviceType.CHROME_EXTENSION), 7, "Asia/Seoul"));
  }

  private static PatternRow row(long id, LocalDate date, Instant startedAt) {
    return new PatternRow() {
      @Override
      public Long getSessionId() {
        return id;
      }

      @Override
      public LocalDate getStudyDate() {
        return date;
      }

      @Override
      public Instant getStartedAt() {
        return startedAt;
      }

      @Override
      public Instant getEndedAt() {
        return startedAt.plusSeconds(600);
      }
    };
  }
}
