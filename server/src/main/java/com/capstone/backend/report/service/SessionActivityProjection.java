package com.capstone.backend.report.service;

import com.capstone.backend.analysis.dto.AnalysisDtos.AnalysisStatus;
import com.capstone.backend.analysis.dto.AnalysisDtos.ContentSource;
import com.capstone.backend.analysis.dto.AnalysisDtos.MatchStatus;
import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 종료 회차의 분석 판정을 시간 구간으로 펼치는 순수 계산이다(#417).
 *
 * <p>클라이언트는 화면이 바뀔 때만 관측을 보내므로, 한 판정은 다음 관측·멈춤·종료까지 이어진다
 * (실시간 이탈 정책과 같은 전제). 순서가 밀린 관측(current_eligible=false)은 쓰지 않는다.
 * 제외 관측은 별도 시간으로 센다. 보호·분석 실패·처리 중은 "분석 안 됨"인 빈 구간이다.
 * 보호한 시간은 합계에만 따로 더하고 타임라인에는 넣지 않는다(#545).
 * 제목·앱 이름만 본 무관 판정은 실시간 정책처럼 판단 보류(UNCERTAIN)로 센다. 보호한 미등록
 * 메신저(#383)는 실시간 정책처럼 이탈(UNRELATED)로 센다.
 */
public final class SessionActivityProjection {
  private SessionActivityProjection() {}

  /** 계산에 필요한 분석 기록 값만 담는다. */
  public record Run(long id, Instant observedAt, boolean currentEligible, Relation relation,
      AnalysisStatus status, ContentSource source, MatchStatus matchStatus, Long matchedGoalId,
      boolean messengerOffTask) {}

  /** 멈춘 구간이다. 끝이 없으면 회차 종료까지 멈춘 것으로 본다. */
  public record Pause(Instant from, Instant to) {}

  /** 판정이 확정된 시간 구간이다. */
  public record Interval(Instant startedAt, Instant endedAt, Relation relation) {}

  /** 계산 결과다. 분석 기록이 하나도 없으면 null을 돌려준다. */
  public record Result(Map<Relation, Long> durations, List<Interval> timeline,
      Map<Long, Long> matchedMsByGoal) {}

  /** 회차 시작·종료 시각 안에서 판정 구간과 합계를 만든다. */
  public static Result project(Instant start, Instant end, List<Pause> pauses, List<Run> runs) {
    if (runs.isEmpty() || end == null || !end.isAfter(start)) {
      return null;
    }
    var ordered = runs.stream().filter(Run::currentEligible)
        .sorted(Comparator.comparing(Run::observedAt).thenComparingLong(Run::id)).toList();
    Map<Relation, Long> durations = new EnumMap<>(Relation.class);
    for (Relation relation : List.of(Relation.RELATED, Relation.UNRELATED, Relation.UNCERTAIN,
        Relation.EXCLUDED, Relation.PRIVACY_BLOCKED)) {
      durations.put(relation, 0L);
    }
    Map<Long, Long> matched = new LinkedHashMap<>();
    List<Interval> timeline = new ArrayList<>();
    for (int index = 0; index < ordered.size(); index++) {
      Run run = ordered.get(index);
      boolean blocked = isBlocked(run);
      Relation relation = blocked ? Relation.PRIVACY_BLOCKED : effective(run);
      if (relation == null) {
        continue;
      }
      Instant from = max(run.observedAt(), start);
      Instant to = index + 1 < ordered.size() ? min(ordered.get(index + 1).observedAt(), end) : end;
      for (Interval piece : withoutPauses(from, to, relation, pauses, end)) {
        long ms = Duration.between(piece.startedAt(), piece.endedAt()).toMillis();
        durations.merge(relation, ms, Long::sum);
        if (blocked) {
          continue;
        }
        if (relation == Relation.RELATED && run.matchStatus() == MatchStatus.MATCHED
            && run.matchedGoalId() != null) {
          matched.merge(run.matchedGoalId(), ms, Long::sum);
        }
        append(timeline, piece);
      }
    }
    return new Result(durations, List.copyOf(timeline), matched);
  }

  /** 이탈로 세는 미등록 메신저를 뺀 보호 관측이다. */
  private static boolean isBlocked(Run run) {
    return !run.messengerOffTask() && run.relation() == Relation.PRIVACY_BLOCKED
        && run.status() == AnalysisStatus.SKIPPED;
  }

  private static Relation effective(Run run) {
    if (run.messengerOffTask()) {
      return Relation.UNRELATED;
    }
    if (run.relation() == Relation.EXCLUDED && run.status() == AnalysisStatus.SKIPPED) {
      return Relation.EXCLUDED;
    }
    if (run.status() != AnalysisStatus.COMPLETED
        && run.status() != AnalysisStatus.NEEDS_CONFIRMATION) {
      return null;
    }
    return switch (run.relation()) {
      case RELATED, UNCERTAIN -> run.relation();
      case UNRELATED -> run.source() == ContentSource.APP_META
          || run.source() == ContentSource.TAB_META ? Relation.UNCERTAIN : Relation.UNRELATED;
      default -> null;
    };
  }

  private static List<Interval> withoutPauses(Instant from, Instant to, Relation relation,
      List<Pause> pauses, Instant end) {
    List<Interval> pieces = new ArrayList<>();
    Instant cursor = from;
    var sorted = pauses.stream().sorted(Comparator.comparing(Pause::from)).toList();
    for (Pause pause : sorted) {
      Instant pauseEnd = pause.to() == null ? end : pause.to();
      if (!pauseEnd.isAfter(cursor) || !pause.from().isBefore(to)) {
        continue;
      }
      if (pause.from().isAfter(cursor)) {
        pieces.add(new Interval(cursor, pause.from(), relation));
      }
      cursor = max(cursor, pauseEnd);
    }
    if (to.isAfter(cursor)) {
      pieces.add(new Interval(cursor, to, relation));
    }
    return pieces;
  }

  /** 맞닿은 같은 판정은 하나로 잇는다. */
  private static void append(List<Interval> timeline, Interval piece) {
    if (!timeline.isEmpty()) {
      Interval last = timeline.getLast();
      if (last.relation() == piece.relation() && last.endedAt().equals(piece.startedAt())) {
        timeline.set(timeline.size() - 1,
            new Interval(last.startedAt(), piece.endedAt(), piece.relation()));
        return;
      }
    }
    timeline.add(piece);
  }

  private static Instant max(Instant left, Instant right) {
    return left.isAfter(right) ? left : right;
  }

  private static Instant min(Instant left, Instant right) {
    return left.isBefore(right) ? left : right;
  }
}
