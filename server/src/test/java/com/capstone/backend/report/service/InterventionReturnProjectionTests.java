package com.capstone.backend.report.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.report.service.InterventionReturnProjection.Alert;
import com.capstone.backend.report.service.SessionActivityProjection.Interval;
import com.capstone.backend.report.service.SessionActivityProjection.Pause;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class InterventionReturnProjectionTests {
  private static final Instant T0 = Instant.parse("2026-11-29T00:00:00Z");
  private static final List<Interval> TIMELINE = List.of(
      new Interval(T0, at(100), Relation.UNRELATED),
      new Interval(at(100), at(200), Relation.RELATED),
      new Interval(at(200), at(400), Relation.UNRELATED),
      new Interval(at(400), at(600), Relation.RELATED));

  private static Instant at(long seconds) {
    return T0.plusSeconds(seconds);
  }

  @Test
  void eachAlertGetsFirstRelatedBeforeNextAlert() {
    var result = InterventionReturnProjection.returns(List.of(new Alert(at(30), true),
        new Alert(at(250), true)), TIMELINE, List.of(), at(600));
    assertEquals(List.of(at(100), at(400)), result);
  }

  @Test
  void sameReturnIsNotSharedAndIneligibleAlertsGetNull() {
    var result = InterventionReturnProjection.returns(List.of(new Alert(at(10), true),
        new Alert(at(50), true), new Alert(at(60), false)), TIMELINE, List.of(), at(600));
    // 첫 알림은 다음 알림(50초) 전에 복귀하지 않았으므로 연결하지 않는다.
    assertEquals(Arrays.asList(null, at(100), null), result);
  }

  @Test
  void returnAcrossPauseIsNotLinked() {
    var result = InterventionReturnProjection.returns(List.of(new Alert(at(30), true)),
        TIMELINE, List.of(new Pause(at(50), at(80))), at(600));
    assertEquals(Arrays.asList((Instant) null), result);
  }

  @Test
  void alreadyRelatedAtDeliveryReturnsDeliveryTime() {
    var result = InterventionReturnProjection.returns(List.of(new Alert(at(150), true)),
        TIMELINE, List.of(), at(600));
    assertEquals(List.of(at(150)), result);
  }

  @ParameterizedTest
  @CsvSource({"0,true", "29999,true", "30000,true", "30001,false"})
  void promptReturnIncludesExactlyThirtySeconds(long elapsedMs, boolean expected) {
    assertEquals(expected,
        InterventionReturnProjection.returnedPromptly(T0, T0.plusMillis(elapsedMs)));
  }

  @Test
  void unverifiedReturnKeepsThePromptResultNull() {
    assertNull(InterventionReturnProjection.returnedPromptly(T0, null));
  }
}
