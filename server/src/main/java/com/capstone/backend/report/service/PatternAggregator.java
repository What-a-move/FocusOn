package com.capstone.backend.report.service;

import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.report.dto.PatternResponse.TimeSlot;
import com.capstone.backend.report.service.SessionActivityProjection.Interval;
import com.capstone.backend.report.service.SessionActivityProjection.Pause;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** 회차 판정 구간을 요일·시간대 칸과 첫 이탈 활성 경과로 바꾸는 순수 계산이다(#420). */
final class PatternAggregator {
  /** 각 칸의 시작 시각이다. 마지막 칸은 다음 날 0시에 끝난다. */
  private static final int[] SLOT_START = {0, 6, 9, 12, 15, 18, 21};

  private final Map<Integer, long[]> slots = new TreeMap<>();

  private PatternAggregator() {}

  static PatternAggregator create() {
    return new PatternAggregator();
  }

  /** 관련·무관 구간만 현지 칸 경계에서 나눠 더한다. */
  void add(List<Interval> timeline, ZoneId zone) {
    for (Interval interval : timeline) {
      boolean related = interval.relation() == Relation.RELATED;
      if (!related && interval.relation() != Relation.UNRELATED) {
        continue;
      }
      Instant cursor = interval.startedAt();
      while (cursor.isBefore(interval.endedAt())) {
        ZonedDateTime local = cursor.atZone(zone);
        int slot = slotOf(local.getHour());
        Instant boundary = slot == SLOT_START.length - 1
            ? local.toLocalDate().plusDays(1).atStartOfDay(zone).toInstant()
            : local.toLocalDate().atTime(SLOT_START[slot + 1], 0).atZone(zone).toInstant();
        Instant to = boundary.isBefore(interval.endedAt()) ? boundary : interval.endedAt();
        if (!to.isAfter(cursor)) {
          // 시간대 전환으로 경계가 앞서면 남은 구간을 현재 칸에 둔다.
          to = interval.endedAt();
        }
        long ms = Duration.between(cursor, to).toMillis();
        long[] sums = slots.computeIfAbsent(
            (local.getDayOfWeek().getValue() - 1) * SLOT_START.length + slot,
            key -> new long[2]);
        sums[1] += ms;
        if (related) {
          sums[0] += ms;
        }
        cursor = to;
      }
    }
  }

  List<TimeSlot> timeSlots() {
    var rows = new ArrayList<TimeSlot>();
    slots.forEach((key, sums) -> rows.add(new TimeSlot(key / SLOT_START.length + 1,
        key % SLOT_START.length, sums[0], sums[1])));
    return List.copyOf(rows);
  }

  /**
   * 첫 무관 구간이 시작될 때까지의 활성 경과다. 멈춤 시간은 빼고, 무관 판정이 없으면 null이다.
   */
  static Long firstOffTaskMs(Instant startedAt, List<Interval> timeline, List<Pause> pauses) {
    var first = timeline.stream().filter(value -> value.relation() == Relation.UNRELATED)
        .findFirst().orElse(null);
    if (first == null) {
      return null;
    }
    Instant at = first.startedAt();
    // 저장된 멈춤이 겹쳐도 같은 시각은 한 번만 뺀다.
    var spans = pauses.stream().filter(pause -> pause.from() != null
            && pause.from().isBefore(at))
        .map(pause -> new Instant[] {pause.from(),
            pause.to() == null || pause.to().isAfter(at) ? at : pause.to()})
        .sorted(java.util.Comparator.comparing((Instant[] span) -> span[0])).toList();
    long paused = 0;
    Instant covered = null;
    for (Instant[] span : spans) {
      Instant from = covered != null && covered.isAfter(span[0]) ? covered : span[0];
      if (span[1].isAfter(from)) {
        paused += Duration.between(from, span[1]).toMillis();
        covered = span[1];
      }
    }
    return Math.max(0, Duration.between(startedAt, at).toMillis() - paused);
  }

  private static int slotOf(int hour) {
    for (int index = SLOT_START.length - 1; index > 0; index--) {
      if (hour >= SLOT_START[index]) {
        return index;
      }
    }
    return 0;
  }
}
