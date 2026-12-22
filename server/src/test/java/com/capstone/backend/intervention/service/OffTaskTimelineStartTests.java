package com.capstone.backend.intervention.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.user.persistence.UserFocusSettingsEntity.InterventionLevel;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class OffTaskTimelineStartTests {
  private static final Instant START = Instant.parse("2026-11-09T00:00:00Z");

  @ParameterizedTest
  @CsvSource({"ACTIVE,30", "NORMAL,60", "GENTLE,180"})
  void offTaskTimeReachesTheThresholdAtTheExactBoundary(InterventionLevel level, long seconds) {
    var timeline = completed(empty().pending(1, at(12)), 1, at(10), at(12), at(18));
    Instant threshold = at(10 + seconds);
    assertFalse(timeline.evaluate("v2", level, threshold.minusNanos(1), null).candidate());
    assertTrue(timeline.evaluate("v2", level, threshold, null).candidate());
  }

  @Test
  void observationTimeStaysBetweenRunStartAndServerTime() {
    var early = completed(empty().pending(1, at(5)), 1, START.minusSeconds(600), at(5), at(6));
    assertEquals(Duration.ofSeconds(20), continuous(early, 20));
    var future = completed(empty().pending(1, at(5)), 1, at(900), at(5), at(6));
    assertEquals(Duration.ofSeconds(14), continuous(future, 20));
  }

  @Test
  void delayedAnalysisUsesTheObservedTimeEvenWhenItArrivesMoreThanTwentySecondsLater() {
    var timeline = completed(empty().pending(1, at(36)), 1, at(10), at(36), at(38));
    assertEquals(Duration.ofSeconds(29), continuous(timeline, 39));
    assertTrue(timeline.evaluate("v2", InterventionLevel.ACTIVE, at(40), null).candidate());
  }

  @Test
  void backdatedUnrelatedTimeDoesNotOverlapRelatedTime() {
    var related = empty().pending(1, START)
        .completeEffective(1, Relation.RELATED, START, START, START, "v2", true);
    var unrelated = related.pending(2, at(10))
        .completeEffective(2, Relation.UNRELATED, at(8), at(10), at(12), "v2", true);
    assertEquals(at(8), unrelated.snapshot().spans().getFirst().start());
    assertEquals(at(8), unrelated.snapshot().relatedTime().spans().getFirst().end());
  }

  @Test
  void reanalysisDoesNotBackfillPreviouslyUncertainTime() {
    var unrelated = completed(empty().pending(1, at(4)), 1, START, at(4), at(6));
    var held = unrelated.pending(2, at(8))
        .completeEffective(2, Relation.UNCERTAIN, at(8), at(8), at(10), "v2", false);
    var resumed = completed(held.pending(3, at(20)), 3, at(9), at(20), at(22));
    assertEquals(Duration.ofSeconds(13), continuous(resumed, 25));
    var freshObservation = completed(held.pending(4, at(20)), 4, at(15), at(20), at(22));
    assertEquals(Duration.ofSeconds(18), continuous(freshObservation, 25));
  }

  /** 같은 화면을 다시 분석해도 이미 센 시간을 두 번 더하지 않는다. */
  @Test
  void reanalysisDoesNotCountTheSameTimeTwice() {
    var first = completed(empty().pending(1, at(5)), 1, START, at(5), at(6));
    var again = completed(first.pending(2, at(10)), 2, START, at(10), at(15));
    assertEquals(Duration.ofSeconds(20), continuous(again, 20));
  }

  @Test
  void v3CountsNewConfirmedScreenFromObservedAt() {
    var timeline = completeV3(empty(), 1, Relation.UNRELATED, 0, 10, 12);
    assertTrue(timeline.evaluate("v3", InterventionLevel.NORMAL, START.plusSeconds(60), null)
        .candidate());
  }

  @Test
  void v3RecoveryCountsNewObservationButExcludesThePreviousStudyScreen() {
    var timeline = completeV3(empty(), 1, Relation.UNRELATED, 0, 0, 0);
    timeline = completeV3(timeline, 2, Relation.RELATED, 50, 50, 50);
    var recovered = completeV3(timeline, 3, Relation.UNRELATED, 55, 57, 59);
    assertEquals(Duration.ofSeconds(60),
        recovered.evaluate("v3", InterventionLevel.NORMAL, START.plusSeconds(65), null)
            .continuous());

    var predated = completeV3(timeline, 3, Relation.UNRELATED, 49, 57, 59);
    assertEquals(Duration.ofSeconds(58),
        predated.evaluate("v3", InterventionLevel.NORMAL, START.plusSeconds(65), null)
            .continuous());
  }

  private static OffTaskTimeline completeV3(OffTaskTimeline timeline, long run,
      Relation relation, long observed, long received, long completed) {
    return timeline.pending(run, at(received), "v3")
        .completeEffective(run, relation, at(observed), at(received), at(completed), "v3", false);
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
