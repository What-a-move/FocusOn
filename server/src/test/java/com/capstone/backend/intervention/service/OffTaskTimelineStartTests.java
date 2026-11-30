package com.capstone.backend.intervention.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.user.persistence.UserFocusSettingsEntity.InterventionLevel;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class OffTaskTimelineStartTests {
  private static final Instant START = Instant.parse("2026-11-09T00:00:00Z");

  /** 10초에 보기 시작한 화면의 분석이 18초에 끝나도 10초부터 센다(#487). */
  @Test
  void offTaskTimeStartsWhenTheScreenWasFirstSeen() {
    var timeline = completed(empty().pending(1, at(12)), 1, at(10), at(12), at(18));
    assertFalse(timeline.evaluate("v2", InterventionLevel.ACTIVE, at(40), null).candidate());
    assertTrue(timeline.evaluate("v2", InterventionLevel.ACTIVE, at(41), null).candidate());
  }

  @Test
  void observationTimeStaysBetweenRunStartAndServerTime() {
    var early = completed(empty().pending(1, at(5)), 1, START.minusSeconds(600), at(5), at(6));
    assertEquals(Duration.ofSeconds(20), continuous(early, 20));
    var future = completed(empty().pending(1, at(5)), 1, at(900), at(5), at(6));
    assertEquals(Duration.ofSeconds(14), continuous(future, 20));
  }

  /** 기기 시계가 많이 느려도 접수 20초 전까지만 거슬러 센다. */
  @Test
  void slowDeviceClockCannotRaiseAnAlertByItself() {
    var skewed = completed(empty().pending(1, at(100)), 1, START.minusSeconds(600), at(100),
        at(101));
    assertEquals(Duration.ofSeconds(21), continuous(skewed, 101));
    assertFalse(skewed.evaluate("v2", InterventionLevel.ACTIVE, at(101), null).candidate());
  }

  /** 같은 화면을 다시 분석해도 이미 센 시간을 두 번 더하지 않는다. */
  @Test
  void reanalysisDoesNotCountTheSameTimeTwice() {
    var first = completed(empty().pending(1, at(5)), 1, START, at(5), at(6));
    var again = completed(first.pending(2, at(10)), 2, START, at(10), at(15));
    assertEquals(Duration.ofSeconds(20), continuous(again, 20));
  }

  private static OffTaskTimeline empty() {
    return OffTaskTimeline.empty(START, "context", START, 1);
  }

  private static OffTaskTimeline completed(OffTaskTimeline timeline, long run, Instant observed,
      Instant received, Instant now) {
    return timeline.completeEffective(run, Relation.UNRELATED, observed, received, now, "v2",
        false);
  }

  private static Duration continuous(OffTaskTimeline timeline, long second) {
    return timeline.evaluate("v2", InterventionLevel.ACTIVE, at(second), null).continuous();
  }

  private static Instant at(long second) {
    return START.plusSeconds(second);
  }
}
