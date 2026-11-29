package com.capstone.backend.report.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.report.dto.PatternResponse.TimeSlot;
import com.capstone.backend.report.service.SessionActivityProjection.Interval;
import com.capstone.backend.report.service.SessionActivityProjection.Pause;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import org.junit.jupiter.api.Test;

/** 현지 칸 경계 분할과 첫 이탈 활성 경과를 검증한다(#420). */
class PatternAggregatorTests {
  private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

  @Test
  void splitsJudgedTimeAtLocalSlotAndDayBoundaries() {
    var aggregator = PatternAggregator.create();
    // 2026-11-30(월) 08:30~09:30 KST 관련, 2026-12-06(일) 23:30~12-07(월) 00:30 KST 무관.
    aggregator.add(List.of(
        new Interval(Instant.parse("2026-11-29T23:30:00Z"), Instant.parse("2026-11-30T00:30:00Z"),
            Relation.RELATED),
        new Interval(Instant.parse("2026-11-30T00:30:00Z"), Instant.parse("2026-11-30T00:40:00Z"),
            Relation.UNCERTAIN),
        new Interval(Instant.parse("2026-12-06T14:30:00Z"), Instant.parse("2026-12-06T15:30:00Z"),
            Relation.UNRELATED)), SEOUL);

    assertEquals(List.of(
        new TimeSlot(1, 0, 0, 1_800_000),
        new TimeSlot(1, 1, 1_800_000, 1_800_000),
        new TimeSlot(1, 2, 1_800_000, 1_800_000),
        new TimeSlot(7, 6, 0, 1_800_000)), aggregator.timeSlots());
  }

  @Test
  void firstOffTaskExcludesPausesAndIsNullWithoutUnrelated() {
    Instant start = Instant.parse("2026-11-30T00:00:00Z");
    var timeline = List.of(
        new Interval(start, start.plusSeconds(600), Relation.RELATED),
        new Interval(start.plusSeconds(900), start.plusSeconds(1200), Relation.UNRELATED),
        new Interval(start.plusSeconds(1200), start.plusSeconds(1500), Relation.UNRELATED));
    var pauses = List.of(new Pause(start.plusSeconds(600), start.plusSeconds(700)),
        new Pause(start.plusSeconds(2000), start.plusSeconds(2100)));

    assertEquals(800_000L, PatternAggregator.firstOffTaskMs(start, timeline, pauses));
    var overlapping = List.of(new Pause(start.plusSeconds(10), start.plusSeconds(30)),
        new Pause(start.plusSeconds(20), start.plusSeconds(40)));
    assertEquals(870_000L, PatternAggregator.firstOffTaskMs(start, timeline, overlapping));
    assertNull(PatternAggregator.firstOffTaskMs(start,
        List.of(new Interval(start, start.plusSeconds(60), Relation.RELATED)), List.of()));
  }
}
