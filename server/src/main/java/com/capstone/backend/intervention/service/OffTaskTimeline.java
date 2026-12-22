package com.capstone.backend.intervention.service;

import com.capstone.backend.analysis.dto.AnalysisDtos.ContentSource;
import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.user.persistence.UserFocusSettingsEntity.InterventionLevel;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/** 서버 확정 시간만 세며 처리 중과 확정 UNCERTAIN을 분리하는 순수 정책 상태다. */
public final class OffTaskTimeline {
  private static final Duration WINDOW = Duration.ofMinutes(10);
  private static final Duration MIN_OFF_TASK_EPISODE = Duration.ofSeconds(15);
  /** 판단 보류·분석 장애가 딴짓 구간을 끊지 않고 멈추게 하는 정책 버전이다(#296). */
  public static final String POLICY_V2 = "v2";
  /** 짧은 전경 전환과 공부 복귀 후에도 확정 이탈 시간을 이어 계산한다. */
  public static final String POLICY_V3 = "v3";
  private static final Duration V3_BRIDGE_WINDOW = Duration.ofSeconds(20);
  private static final Duration V3_SAME_CONTEXT_BRIDGE_MAX = Duration.ofSeconds(5);
  private static final Duration V3_RECOVER_WINDOW = Duration.ofSeconds(15);
  private static final Duration V3_HOLD_MAX = Duration.ofSeconds(60);
  /** 휴식 제안: 이탈 시작 사이 최대 간격과 최소 반복 횟수(설계서 8.1). */
  private static final Duration BREAK_GAP = Duration.ofMinutes(5);
  private static final int BREAK_REPEATS = 3;
  /**
   * 닫힌 구간 보관 기간. 10분 반복 평가보다 길게 둬서, 최대 약 11분에 걸치는 휴식 제안 사슬
   * (5분 간격 이탈 3회 + 반복 기준)의 첫 이탈이 판정 지연 중에 지워지지 않게 한다.
   */
  private static final Duration RETENTION = Duration.ofMinutes(15);
  private final Snapshot state;

  /** DB snapshot 또는 새 실행/context의 빈 상태로 시작한다. */
  public OffTaskTimeline(Snapshot state) {
    this.state = Objects.requireNonNull(state);
  }

  /** v2 기능을 공유하는 지원 버전인지 확인한다. */
  public static boolean isV2OrLater(String version) {
    return POLICY_V2.equals(version) || isV3(version);
  }

  /** 전경 전환 및 복귀 유예를 적용하는 버전인지 확인한다. */
  public static boolean isV3(String version) {
    return POLICY_V3.equals(version);
  }

  /** 세션 시작 설정과 평가가 지원하는 정책인지 확인한다. */
  public static boolean isKnownPolicy(String version) {
    return "v1".equals(version) || isV2OrLater(version);
  }

  /** 실행 세대와 명시적으로 선택한 context는 외부 권한 검증 후 제공한다. */
  public static OffTaskTimeline empty(Instant runningSince, String context, Instant now,
      long goalVersion) {
    return new OffTaskTimeline(new Snapshot(runningSince, context, now, 0, null,
        null, null, null, null, List.of(), null, null, goalVersion, null, null, null, null));
  }

  /** 최신 요청만 호출한다. 재분석 대기는 같은 구간을 보존하고 누적/발송만 멈춘다. */
  public OffTaskTimeline pending(long runId, Instant at) {
    return pending(runId, at, "v1");
  }

  /** v3는 첫 대기 시각을 저장해 중복 관측이 대기 기한을 밀지 못하게 한다. */
  public OffTaskTimeline pending(long runId, Instant at, String policyVersion) {
    if (Objects.equals(state.pendingRun(), runId)) {
      return this;
    }
    Instant now = monotonic(at);
    if (isV3(policyVersion)) {
      return expireV3Hold(now).pauseV3ForRun(runId, now);
    }
    return copy(now, state.episode(), runId, state.latestRun(), state.completedAt(),
        state.latestReceivedAt(), state.openEpisode(), closeSpan(now));
  }

  private OffTaskTimeline pauseV3ForRun(long runId, Instant now) {
    Hold hold = state.openEpisode() == null ? Hold.NONE : hold().suspend(now, false, false);
    return copy(state.context(), now, state.episode(), runId, state.latestRun(),
        state.completedAt(), state.latestReceivedAt(), state.openEpisode(), closeSpan(now),
        state.offTaskRun(), closeRelatedTime(now), hold);
  }

  /** 처리 중인 최신 요청의 확정 결과만 반영한다. 늦은 완료는 무시한다. */
  public OffTaskTimeline complete(long runId, Relation relation, ContentSource source,
      Instant at) {
    return complete(runId, relation, source, at, at);
  }

  /** 완료 시각과 실제 서버 접수 시각을 분리해 cooldown 이후 새 관측을 검증한다(v1 규칙). */
  public OffTaskTimeline complete(long runId, Relation relation, ContentSource source,
      Instant receivedAt, Instant at) {
    return complete(runId, relation, source, receivedAt, at, "v1", false);
  }

  /**
   * 세션 정책 버전에 맞춰 확정 결과를 반영한다. v2에서는 판단 보류(분석 장애·제목만 본 무관 판정
   * 포함)가 열린 딴짓 구간을 닫지 않고 멈춘다. 그 시간은 쌓지도 빼지도 않고, 다음 무관 판정이
   * 같은 구간을 이어 센다. 관련 판정과 보호 상태는 지금처럼 구간을 끊는다.
   */
  public OffTaskTimeline complete(long runId, Relation relation, ContentSource source,
      Instant receivedAt, Instant at, String policyVersion, boolean trackRatio) {
    Relation effective = relation == Relation.UNRELATED
        && (source == ContentSource.APP_META || source == ContentSource.TAB_META)
        ? Relation.UNCERTAIN : relation;
    return completeEffective(runId, effective, receivedAt, at, policyVersion, trackRatio);
  }

  OffTaskTimeline completeEffective(long runId, Relation effective, Instant receivedAt, Instant at,
      String policyVersion, boolean trackRatio) {
    return completeEffective(runId, effective, at, receivedAt, at, policyVersion, trackRatio);
  }

  /**
   * 무관 판정의 딴짓 시간은 화면을 보기 시작한 시각(observedAt)부터 센다(#487). 분석이 걸린 시간도
   * 그 화면을 보고 있었기 때문이다. 실행 구간 시작과 이미 센 이탈 구간 뒤부터 서버 시각까지만 센다.
   */
  OffTaskTimeline completeEffective(long runId, Relation effective, Instant observedAt,
      Instant receivedAt, Instant at, String policyVersion, boolean trackRatio) {
    if (!Objects.equals(state.pendingRun(), runId)) {
      return this;
    }
    Instant now = monotonic(at);
    RelatedTime related = null;
    if (trackRatio && isV2OrLater(policyVersion)) {
      related = closeRelatedTime(now);
      if (related == null) {
        related = new RelatedTime(now, List.of());
      }
      if (effective == Relation.RELATED) {
        var spans = new ArrayList<>(related.spans());
        spans.add(new RelatedSpan(now, null));
        related = new RelatedTime(related.since(), spans);
      }
    }
    if (isV3(policyVersion)) {
      return expireV3Hold(now).completeV3(runId, effective, observedAt, receivedAt, now, related);
    }
    if (effective != Relation.UNRELATED) {
      Long paused = POLICY_V2.equals(policyVersion) && effective == Relation.UNCERTAIN
          ? state.openEpisode() : null;
      return copy(now, state.episode(), null, runId, now, receivedAt, paused, closeSpan(now),
          paused == null ? null : state.offTaskRun(), related);
    }
    long episode = state.openEpisode() == null ? state.episode() + 1 : state.openEpisode();
    var spans = new ArrayList<>(state.spans());
    // A fresh result cannot turn an earlier confirmed UNCERTAIN gap into off-task time.
    boolean predatesHold = state.openEpisode() != null && state.completedAt() != null
        && !Objects.equals(state.latestRun(), state.offTaskRun())
        && observedAt.isBefore(state.completedAt());
    Instant observedStart = predatesHold ? receivedAt : observedAt;
    Instant start = spanStart(observedStart, now, spans);
    spans.add(new Span(episode, start, null));
    return copy(now, episode, null, runId, now, receivedAt, episode, spans, runId,
        trimRelatedTime(related, start));
  }

  /** v3 holds prior confirmed spans while a newer observation or study recovery is pending. */
  private OffTaskTimeline completeV3(long runId, Relation relation, Instant observedAt,
      Instant receivedAt, Instant now, RelatedTime related) {
    Long open = state.openEpisode();
    Hold hold = hold();
    if (relation != Relation.UNRELATED) {
      Hold next = switch (relation) {
        case UNCERTAIN -> hold.suspend(now, false, true).endRecovery();
        case RELATED -> hold.recover(now);
        default -> Hold.NONE;
      };
      if (open == null || next == Hold.NONE) {
        open = null;
        next = Hold.NONE;
      }
      return copy(state.context(), now, state.episode(), null, runId, now, receivedAt, open,
          closeSpan(now), open == null ? null : state.offTaskRun(), related, next);
    }

    long episode = open == null ? state.episode() + 1 : open;
    var spans = new ArrayList<>(state.spans());
    Instant start = v3SpanStart(observedAt, receivedAt, now, spans);
    spans.add(new Span(episode, start, null));
    return copy(state.context(), now, episode, null, runId, now, receivedAt, episode, spans,
        runId, trimRelatedTime(related, start), Hold.NONE);
  }

  private Instant v3SpanStart(Instant observedAt, Instant receivedAt, Instant now,
      List<Span> spans) {
    Hold hold = hold();
    if (state.openEpisode() != null && !hold.contextSwitch() && !hold.uncertain()
        && hold.recoveringSince() == null) {
      Instant previousEnd = spans.stream()
          .filter(span -> Objects.equals(span.episode(), state.openEpisode()))
          .map(Span::end).filter(Objects::nonNull).max(Instant::compareTo).orElse(now);
      return Duration.between(previousEnd, now).compareTo(V3_SAME_CONTEXT_BRIDGE_MAX) <= 0
          ? previousEnd : now;
    }
    // Only time from the new confirmed observation can count across a protected or held gap.
    boolean predatesHold = hold.since() != null && observedAt.isBefore(hold.since());
    boolean predatesLatest = state.completedAt() != null
        && observedAt.isBefore(state.completedAt());
    boolean restartsClosedEpisode = state.openEpisode() == null && !spans.isEmpty();
    Instant start = predatesHold || predatesLatest || restartsClosedEpisode
        ? receivedAt : observedAt;
    return spanStart(start, now, spans);
  }

  private static RelatedTime trimRelatedTime(RelatedTime related, Instant start) {
    if (related == null) {
      return null;
    }
    var disjoint = related.spans().stream().filter(span -> span.start().isBefore(start))
        .map(span -> span.end().isAfter(start) ? new RelatedSpan(span.start(), start) : span)
        .toList();
    return new RelatedTime(related.since(), disjoint);
  }

  /** Active foreground changes can preserve a held episode, with no time counted in between. */
  public OffTaskTimeline suspendForContextSwitch(String context, Instant cutoff, Instant at) {
    Instant now = monotonic(at);
    Instant end = monotonic(cutoff);
    var timeline = expireV3Hold(now);
    if (timeline.state.openEpisode() == null) {
      return switchContext(context, end, now);
    }
    var next = copy(context, now, state.episode(), null, null, null, null,
        state.openEpisode(), closeSpan(end), state.offTaskRun(), closeRelatedTime(end),
        hold().suspend(end, true, false));
    return next.expireV3Hold(now);
  }

  /** Expires the retained episode without resetting the latest analysis or a pending request. */
  public OffTaskTimeline expireV3Hold(Instant at) {
    Instant now = monotonic(at);
    if (state.openEpisode() == null || !hold().expired(now)) {
      return this;
    }
    return copy(state.context(), now, state.episode(), state.pendingRun(), state.latestRun(),
        state.completedAt(), state.latestReceivedAt(), null, closeSpan(now), null,
        state.relatedTime(), Hold.NONE);
  }

  private Hold hold() {
    return new Hold(state.suspendedAt(), state.recoveringSince(),
        Boolean.TRUE.equals(state.suspendedByContextSwitch()),
        Boolean.TRUE.equals(state.suspendedByUncertain()));
  }

  private record Hold(Instant since, Instant recoveringSince, boolean contextSwitch,
      boolean uncertain) {
    private static final Hold NONE = new Hold(null, null, false, false);

    Hold suspend(Instant now, boolean switched, boolean uncertain) {
      return new Hold(since == null ? now : since, recoveringSince, contextSwitch || switched,
          this.uncertain || uncertain);
    }

    Hold recover(Instant now) {
      return new Hold(since, recoveringSince == null ? now : recoveringSince, contextSwitch,
          uncertain);
    }

    Hold endRecovery() {
      return new Hold(since, null, contextSwitch, uncertain);
    }

    boolean expired(Instant now) {
      if (recoveringSince != null) {
        return !now.isBefore(recoveringSince.plus(V3_RECOVER_WINDOW));
      }
      return since != null
          && now.isAfter(since.plus(uncertain ? V3_HOLD_MAX : V3_BRIDGE_WINDOW));
    }
  }

  private Instant spanStart(Instant observedAt, Instant now, List<Span> counted) {
    Instant start = observedAt.isAfter(now) ? now : observedAt;
    if (start.isBefore(state.runningSince())) {
      start = state.runningSince();
    }
    for (Span span : counted) {
      if (span.end() != null && start.isBefore(span.end())) {
        start = span.end();
      }
    }
    return start;
  }

  /** 보호/미관찰/실행 또는 context 전이는 처리 중 여부와 무관하게 구간을 끊는다. */
  public OffTaskTimeline interrupt(Instant at) {
    Instant now = monotonic(at);
    return copy(now, state.episode(), null, null, null, null, null, closeSpan(now));
  }

  /** 명시적 전경 전환은 현재 구간을 끊되 지난 반복 구간은 보존한다. */
  public OffTaskTimeline switchContext(String context, Instant at) {
    var closed = interrupt(at);
    var snapshot = closed.snapshot();
    return closed.copy(context, snapshot.changedAt(), snapshot.episode(), null, null, null, null,
        null, snapshot.spans(), null, snapshot.relatedTime(), Hold.NONE);
  }

  /** Closes the old foreground at its cutoff and records the switch at the server time. */
  private OffTaskTimeline switchContext(String context, Instant cutoff, Instant at) {
    Instant end = monotonic(cutoff);
    return copy(context, monotonic(at), state.episode(), null, null, null, null, null,
        closeSpan(end), null, closeRelatedTime(end), Hold.NONE);
  }

  /** 같은 서버 시각에서 반복 호출해도 구간 횟수가 늘지 않는 정책 평가다. */
  public Evaluation evaluate(String policyVersion, InterventionLevel level, Instant at,
      Instant cooldownUntil) {
    return evaluate(policyVersion, level, at, cooldownUntil, OffTaskRatioRule.DISABLED);
  }

  /** Adds the optional v2 ratio to the existing thresholds under the same delivery gate. */
  public Evaluation evaluate(String policyVersion, InterventionLevel level, Instant at,
      Instant cooldownUntil, OffTaskRatioRule ratio) {
    boolean known = isKnownPolicy(policyVersion);
    if (!known || level == null || state.pendingRun() != null
        || state.openEpisode() == null) {
      return new Evaluation(false, Duration.ZERO, 0);
    }
    Instant now = monotonic(at);
    Duration continuous = duration(state.openEpisode(), Instant.MIN, now);
    long[] thresholds = thresholds(level);
    Instant left = now.minus(WINDOW);
    long repeats = state.spans().stream().map(Span::episode).distinct()
        .filter(episode -> duration(episode, left, now)
            .compareTo(Duration.ofSeconds(thresholds[1])) > 0).count();
    int continuousComparison = continuous.compareTo(Duration.ofSeconds(thresholds[0]));
    boolean continuousReached = isV2OrLater(policyVersion)
        ? continuousComparison >= 0 : continuousComparison > 0;
    boolean matches = continuousReached
        || repeats >= thresholds[2]
        || (isV2OrLater(policyVersion) && ratio.enabled() && matchesRatio(left, now, ratio));
    // 판단 보류로 멈춘 동안은 지금 화면이 딴짓인지 모르므로 시간은 보고하되 알림 후보는 아니다.
    boolean eligibleEpisode = !isV3(policyVersion)
        || continuous.compareTo(MIN_OFF_TASK_EPISODE) >= 0;
    return new Evaluation(cooled(now, cooldownUntil) && matches && eligibleEpisode && !onHold(),
        continuous, repeats);
  }

  /**
   * 휴식 제안 근거를 계산한다(설계서 「학습 세션 · 타이머 · 휴식 제안」 8.1, #301). 강도별 반복
   * 기준을 넘긴 딴짓 구간을 이탈 1회로 보고, 지금 이탈까지 시작 시각이 서로 5분 이내로 이어진 이탈이
   * 3회 이상이며 알림 간격이 지났을 때만 근거를 돌려준다. 판단 보류·보호 화면 시간은 구간
   * 시간에 들어가지 않으므로 근거로 쓰이지 않는다.
   */
  public java.util.Optional<BreakEvidence> breakEvidence(String policyVersion,
      InterventionLevel level, Instant at, Instant cooldownUntil) {
    boolean known = isKnownPolicy(policyVersion);
    // 판단 보류로 멈춘 동안(onHold)에는 지금 딴짓 중인지 모르므로 휴식 제안도 만들지 않는다.
    if (!known || level == null || state.pendingRun() != null || state.openEpisode() == null
        || onHold()) {
      return java.util.Optional.empty();
    }
    Instant now = monotonic(at);
    if (!cooled(now, cooldownUntil)) {
      return java.util.Optional.empty();
    }
    Duration repeat = Duration.ofSeconds(thresholds(level)[1]);
    // 사슬은 지금 이탈에서 끝나야 한다. 지금 이탈이 아직 짧으면 몇 분 전에 끝난 이탈들만으로
    // 새 화면을 본 직후 바로 제안하게 되므로, 지금 이탈이 반복 기준을 넘길 때까지 기다린다.
    if (duration(state.openEpisode(), Instant.MIN, now).compareTo(repeat) <= 0) {
      return java.util.Optional.empty();
    }
    List<Instant> starts = state.spans().stream().map(Span::episode).distinct()
        .filter(episode -> duration(episode, Instant.MIN, now).compareTo(repeat) > 0)
        .map(episode -> state.spans().stream().filter(span -> span.episode() == episode)
            .map(Span::start).min(Instant::compareTo).orElseThrow())
        .sorted().toList();
    if (starts.isEmpty()) {
      return java.util.Optional.empty();
    }
    int chain = 1;
    for (int index = starts.size() - 1; index > 0; index--) {
      if (Duration.between(starts.get(index - 1), starts.get(index)).compareTo(BREAK_GAP) > 0) {
        break;
      }
      chain++;
    }
    if (chain < BREAK_REPEATS) {
      return java.util.Optional.empty();
    }
    Instant first = starts.get(starts.size() - chain);
    long minutes = Math.max(1, (Duration.between(first, now).toSeconds() + 59) / 60);
    return java.util.Optional.of(new BreakEvidence(chain, (int) minutes));
  }

  private static long[] thresholds(InterventionLevel level) {
    return switch (level) {
      case GENTLE -> new long[] {180, 60, 3};
      case NORMAL -> new long[] {60, 30, 2};
      case ACTIVE -> new long[] {30, 20, 2};
    };
  }

  private boolean cooled(Instant now, Instant cooldownUntil) {
    return cooldownUntil == null || (!now.isBefore(cooldownUntil)
        && state.latestReceivedAt() != null && !state.latestReceivedAt().isBefore(cooldownUntil));
  }

  /**
   * 열린 딴짓 구간은 있지만 지금 흐르는 시간 조각이 없는 상태다. v2에서 판단 보류로 멈췄거나
   * 재분석을 기다리는 중이다. 지금 화면이 딴짓인지 모르므로 새 알림을 만들지 않는다.
   */
  public boolean onHold() {
    return state.openEpisode() != null && (state.recoveringSince() != null
        || state.spans().stream().noneMatch(span -> span.end() == null));
  }

  /** 원문 없는 영속화용 snapshot이다. */
  public Snapshot snapshot() {
    return state;
  }

  private Instant monotonic(Instant now) {
    return now.isBefore(state.changedAt()) ? state.changedAt() : now;
  }

  private Duration duration(long episode, Instant from, Instant to) {
    Duration total = Duration.ZERO;
    for (var span : state.spans()) {
      if (span.episode() == episode) {
        total = total.plus(overlap(span.start(), span.end(), from, to));
      }
    }
    return total;
  }

  private boolean matchesRatio(Instant left, Instant now, OffTaskRatioRule rule) {
    var related = state.relatedTime();
    if (related == null) {
      return false;
    }
    // Old snapshots have unrelated spans but no related time before tracking started.
    Instant from = left.isBefore(related.since()) ? related.since() : left;
    if (duration(state.openEpisode(), related.since(), now).compareTo(MIN_OFF_TASK_EPISODE) < 0) {
      return false;
    }
    long unrelatedNanos = state.spans().stream().map(Span::episode).distinct()
        .filter(episode -> duration(episode, related.since(), now)
            .compareTo(MIN_OFF_TASK_EPISODE) >= 0)
        .mapToLong(episode -> duration(episode, from, now).toNanos()).sum();
    long observedNanos = unrelatedNanos + related.spans().stream()
        .mapToLong(span -> overlap(span.start(), span.end(), from, now).toNanos()).sum();
    return rule.matches(unrelatedNanos, observedNanos);
  }

  private static Duration overlap(Instant start, Instant end, Instant from, Instant to) {
    Instant left = start.isBefore(from) ? from : start;
    Instant right = end == null || end.isAfter(to) ? to : end;
    return right.isAfter(left) ? Duration.between(left, right) : Duration.ZERO;
  }

  private RelatedTime closeRelatedTime(Instant now) {
    var related = state.relatedTime();
    if (related == null) {
      return null;
    }
    Instant cutoff = now.minus(WINDOW);
    var retained = related.spans().stream()
        .filter(span -> span.end() == null || span.end().isAfter(cutoff))
        .map(span -> span.end() == null ? new RelatedSpan(span.start(), now) : span)
        .toList();
    return new RelatedTime(related.since(), retained);
  }

  private List<Span> closeSpan(Instant now) {
    return state.spans().stream().map(span -> span.end() == null
        ? new Span(span.episode(), span.start(), now) : span).toList();
  }

  /** 열린 구간이 이어지면 그 구간의 마지막 무관 판정 id를 유지하고, 끝나면 지운다. */
  private OffTaskTimeline copy(Instant now, long episode, Long pending, Long latest,
      Instant completed, Instant received, Long open, List<Span> spans) {
    return copy(now, episode, pending, latest, completed, received, open, spans,
        open == null ? null : state.offTaskRun(), closeRelatedTime(now));
  }

  private OffTaskTimeline copy(Instant now, long episode, Long pending, Long latest,
      Instant completed, Instant received, Long open, List<Span> spans, Long offTaskRun,
      RelatedTime relatedTime) {
    return copy(state.context(), now, episode, pending, latest, completed, received, open, spans,
        offTaskRun, relatedTime, Hold.NONE);
  }

  private OffTaskTimeline copy(String context, Instant now, long episode, Long pending, Long latest,
      Instant completed, Instant received, Long open, List<Span> spans, Long offTaskRun,
      RelatedTime relatedTime, Hold hold) {
    // 10분 평가는 창으로 잘라 세므로 더 오래 보관해도 결과가 같다. 휴식 제안 사슬을 위해 15분 보관하고,
    // 열린 구간의 연속 누적은 기간과 무관하게 보존한다.
    var retained = spans.stream().filter(span -> span.end() == null
        || Objects.equals(span.episode(), open) || span.end().isAfter(now.minus(RETENTION)))
        .toList();
    return new OffTaskTimeline(new Snapshot(state.runningSince(), context, now,
        episode, pending, latest, completed, received, open, retained, offTaskRun, relatedTime,
        state.goalVersion(), hold.since(), hold.recoveringSince(),
        hold.contextSwitch() ? Boolean.TRUE : null, hold.uncertain() ? Boolean.TRUE : null));
  }

  /** 같은 구간의 분석 대기 전후 확정 시간 조각을 구간 ID로 묶는다. */
  public record Span(long episode, Instant start, Instant end) {}

  /**
   * 식별자와 서버 시각만 보존한다. request/metadata/content는 포함하지 않는다.
   * offTaskRun은 열린 딴짓 구간을 마지막으로 이어 준 무관 판정 id다. 판단 보류로 멈춘 동안에도
   * 유지돼 알림의 근거 판정이 된다. 이전에 저장된 snapshot에는 없으므로 null일 수 있다.
   */
  public record Snapshot(Instant runningSince, String context, Instant changedAt,
      long episode, Long pendingRun, Long latestRun, Instant completedAt, Instant latestReceivedAt,
      Long openEpisode,
      List<Span> spans, Long offTaskRun, RelatedTime relatedTime, Long goalVersion,
      @JsonInclude(JsonInclude.Include.NON_NULL) Instant suspendedAt,
      @JsonInclude(JsonInclude.Include.NON_NULL) Instant recoveringSince,
      @JsonInclude(JsonInclude.Include.NON_NULL) Boolean suspendedByContextSwitch,
      @JsonInclude(JsonInclude.Include.NON_NULL) Boolean suspendedByUncertain) {
    /** snapshot은 변경 가능한 목록 참조를 보유하지 않는다. */
    public Snapshot {
      Objects.requireNonNull(runningSince);
      Objects.requireNonNull(context);
      Objects.requireNonNull(changedAt);
      spans = List.copyOf(spans);
      // Snapshots from before goal-version tracking are only safe to reuse at version one.
      goalVersion = goalVersion == null ? 1L : goalVersion;
    }
  }

  /** Server timestamps for confirmed related observations; pending time has no span. */
  public record RelatedSpan(Instant start, Instant end) {}

  /** The tracking start avoids comparing incomplete legacy history with newly measured time. */
  public record RelatedTime(Instant since, List<RelatedSpan> spans) {
    /** Keeps the persisted span list immutable. */
    public RelatedTime {
      Objects.requireNonNull(since);
      spans = List.copyOf(spans);
    }
  }

  /** 휴식 제안 근거: 이어진 이탈 횟수와 첫 이탈부터 지금까지의 분(올림). 민감값은 없다. */
  public record BreakEvidence(int repeatCount, int windowMinutes) {}

  /** 확정된 시간과 서로 다른 구간 수를 후보 여부와 함께 반환한다. */
  public record Evaluation(boolean candidate, Duration continuous, long repeatedIntervals) {}
}
