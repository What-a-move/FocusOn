package com.capstone.backend.report.service;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.report.service.SessionActivityProjection.Interval;
import com.capstone.backend.report.service.SessionActivityProjection.Pause;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * 전송된 이탈 알림마다 같은 실행 구간 안의 첫 RELATED 시각을 복귀로 연결한다(#418).
 * 버튼 확인을 복귀로 추정하지 않고, 다음 이탈 알림 전 복귀만 연결해 한 복귀를 두 알림에 쓰지
 * 않는다. 멈춤을 넘으면 같은 실행 구간이 아니므로 연결하지 않는다.
 */
public final class InterventionReturnProjection {
  private static final Duration PROMPT_RETURN_LIMIT = Duration.ofSeconds(30);

  private InterventionReturnProjection() {}

  /** 복귀를 찾을 이탈 알림이다. eligible=false면 복귀를 찾지 않는다(오판 신고 등). */
  public record Alert(Instant deliveredAt, boolean eligible) {}

  /** 알림 순서대로 복귀 시각(없으면 null)을 돌려준다. alerts는 전송 시각 오름차순이어야 한다. */
  public static List<Instant> returns(List<Alert> alerts, List<Interval> timeline,
      List<Pause> pauses, Instant end) {
    List<Instant> result = new ArrayList<>();
    for (int index = 0; index < alerts.size(); index++) {
      Alert alert = alerts.get(index);
      if (!alert.eligible()) {
        result.add(null);
        continue;
      }
      Instant limit = end;
      for (int next = index + 1; next < alerts.size(); next++) {
        if (alerts.get(next).eligible()) {
          limit = alerts.get(next).deliveredAt();
          break;
        }
      }
      Instant returned = firstRelated(alert.deliveredAt(), limit, timeline);
      result.add(returned != null && !paused(alert.deliveredAt(), returned, pauses, end)
          ? returned : null);
    }
    return result;
  }

  /** 복귀를 확인했을 때만 판단한다. 정확히 30초인 복귀도 포함한다. */
  static Boolean returnedPromptly(Instant deliveredAt, Instant returnedAt) {
    if (returnedAt == null) {
      return null;
    }
    return Duration.between(deliveredAt, returnedAt).compareTo(PROMPT_RETURN_LIMIT) <= 0;
  }

  private static Instant firstRelated(Instant from, Instant limit, List<Interval> timeline) {
    for (Interval interval : timeline) {
      if (interval.relation() != Relation.RELATED || !interval.endedAt().isAfter(from)) {
        continue;
      }
      Instant at = interval.startedAt().isAfter(from) ? interval.startedAt() : from;
      return at.isBefore(limit) ? at : null;
    }
    return null;
  }

  private static boolean paused(Instant from, Instant to, List<Pause> pauses, Instant end) {
    for (Pause pause : pauses) {
      Instant pauseEnd = pause.to() == null ? end : pause.to();
      if (pause.from().isBefore(to) && pauseEnd.isAfter(from)) {
        return true;
      }
    }
    return false;
  }
}
