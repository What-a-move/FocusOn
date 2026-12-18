package com.capstone.backend.report.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import com.capstone.backend.analysis.dto.AnalysisDtos.AnalysisStatus;
import com.capstone.backend.analysis.dto.AnalysisDtos.ContentSource;
import com.capstone.backend.analysis.dto.AnalysisDtos.MatchStatus;
import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.report.service.SessionActivityProjection.Interval;
import com.capstone.backend.report.service.SessionActivityProjection.Pause;
import com.capstone.backend.report.service.SessionActivityProjection.Run;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class SessionActivityProjectionTests {
  private static final Instant T0 = Instant.parse("2026-11-29T00:00:00Z");

  private static Instant at(long seconds) {
    return T0.plusSeconds(seconds);
  }

  private static Run run(long id, long second, Relation relation) {
    return new Run(id, at(second), true, relation, AnalysisStatus.COMPLETED,
        ContentSource.CHROME_DOM, null, null, false);
  }

  private static Run matched(long id, long second, long goalId) {
    return new Run(id, at(second), true, Relation.RELATED, AnalysisStatus.COMPLETED,
        ContentSource.CHROME_DOM, MatchStatus.MATCHED, goalId, false);
  }

  @Test
  void noRunsOmitsActivity() {
    assertNull(SessionActivityProjection.project(T0, at(600), List.of(), List.of()));
  }

  @Test
  void verdictLastsUntilNextObservationAndEnd() {
    var result = SessionActivityProjection.project(T0, at(600), List.of(), List.of(
        run(1, 60, Relation.RELATED), run(2, 300, Relation.UNRELATED),
        run(3, 400, Relation.UNCERTAIN)));
    assertEquals(240_000L, result.durations().get(Relation.RELATED));
    assertEquals(100_000L, result.durations().get(Relation.UNRELATED));
    assertEquals(200_000L, result.durations().get(Relation.UNCERTAIN));
    // 첫 관측 전 60초는 판정이 없어 구간에서 빠진다.
    assertEquals(List.of(new Interval(at(60), at(300), Relation.RELATED),
        new Interval(at(300), at(400), Relation.UNRELATED),
        new Interval(at(400), at(600), Relation.UNCERTAIN)), result.timeline());
  }

  @Test
  void pausesAreRemovedAndOpenPauseLastsToEnd() {
    var result = SessionActivityProjection.project(T0, at(600),
        List.of(new Pause(at(100), at(200)), new Pause(at(500), null)),
        List.of(run(1, 0, Relation.RELATED)));
    assertEquals(400_000L, result.durations().get(Relation.RELATED));
    assertEquals(List.of(new Interval(T0, at(100), Relation.RELATED),
        new Interval(at(200), at(500), Relation.RELATED)), result.timeline());
  }

  @Test
  void guardedFailedAndStaleRunsBecomeGaps() {
    var stale = new Run(3, at(150), false, Relation.UNRELATED, AnalysisStatus.COMPLETED,
        ContentSource.CHROME_DOM, null, null, false);
    var failed = new Run(4, at(200), true, Relation.UNCERTAIN, AnalysisStatus.ERROR,
        ContentSource.CHROME_DOM, null, null, false);
    var blocked = new Run(5, at(300), true, Relation.PRIVACY_BLOCKED, AnalysisStatus.SKIPPED,
        ContentSource.APP_META, null, null, false);
    var result = SessionActivityProjection.project(T0, at(400), List.of(), List.of(
        run(1, 0, Relation.RELATED), stale, failed, blocked));
    assertEquals(200_000L, result.durations().get(Relation.RELATED));
    assertEquals(0L, result.durations().get(Relation.UNRELATED));
    // 보호한 시간은 합계에만 있고 타임라인에는 없다(#545).
    assertEquals(100_000L, result.durations().get(Relation.PRIVACY_BLOCKED));
    assertEquals(List.of(new Interval(T0, at(200), Relation.RELATED)), result.timeline());
  }

  @Test
  void metadataOnlyUnrelatedCountsAsUncertain() {
    var meta = new Run(1, T0, true, Relation.UNRELATED, AnalysisStatus.COMPLETED,
        ContentSource.APP_META, null, null, false);
    var result = SessionActivityProjection.project(T0, at(60), List.of(), List.of(meta));
    assertEquals(60_000L, result.durations().get(Relation.UNCERTAIN));
    assertEquals(0L, result.durations().get(Relation.UNRELATED));
  }

  @Test
  void unregisteredMessengerCountsAsOffTask() {
    var messenger = new Run(1, T0, true, Relation.PRIVACY_BLOCKED, AnalysisStatus.SKIPPED,
        ContentSource.APP_META, null, null, true);
    var result = SessionActivityProjection.project(T0, at(60), List.of(), List.of(messenger));
    assertEquals(60_000L, result.durations().get(Relation.UNRELATED));
    assertEquals(0L, result.durations().get(Relation.PRIVACY_BLOCKED));
  }

  @Test
  void adjacentSameVerdictsMergeAndMatchedTimeGoesToGoal() {
    var result = SessionActivityProjection.project(T0, at(300), List.of(), List.of(
        matched(1, 0, 10), matched(2, 100, 20), run(3, 200, Relation.RELATED)));
    assertEquals(List.of(new Interval(T0, at(300), Relation.RELATED)), result.timeline());
    assertEquals(Map.of(10L, 100_000L, 20L, 100_000L), result.matchedMsByGoal());
  }

  @Test
  void excludedTimeFollowsCurrentObservationsAndSkipsPauses() {
    var excluded = new Run(2, at(10), true, Relation.EXCLUDED, AnalysisStatus.SKIPPED,
        ContentSource.CHROME_DOM, null, null, false);
    var stale = new Run(3, at(15), false, Relation.UNRELATED, AnalysisStatus.COMPLETED,
        ContentSource.CHROME_DOM, null, null, false);
    var secondExcluded = new Run(4, at(30), true, Relation.EXCLUDED, AnalysisStatus.SKIPPED,
        ContentSource.TAB_META, null, null, false);
    var sensitive = new Run(5, at(40), true, Relation.PRIVACY_BLOCKED, AnalysisStatus.SKIPPED,
        ContentSource.CHROME_DOM, null, null, false);
    var result = SessionActivityProjection.project(T0, at(70),
        List.of(new Pause(at(20), at(25))),
        List.of(matched(1, 0, 42), excluded, stale, secondExcluded, sensitive,
            run(6, 50, Relation.RELATED)));

    assertEquals(25_000L, result.durations().get(Relation.EXCLUDED));
    assertEquals(10_000L, result.durations().get(Relation.PRIVACY_BLOCKED));
    assertEquals(30_000L, result.durations().get(Relation.RELATED));
    assertEquals(0L, result.durations().get(Relation.UNCERTAIN));
    assertEquals(0L, result.durations().get(Relation.UNRELATED));
    assertEquals(Map.of(42L, 10_000L), result.matchedMsByGoal());
    assertEquals(List.of(new Interval(T0, at(10), Relation.RELATED),
        new Interval(at(10), at(20), Relation.EXCLUDED),
        new Interval(at(25), at(40), Relation.EXCLUDED),
        new Interval(at(50), at(70), Relation.RELATED)), result.timeline());
  }
}
