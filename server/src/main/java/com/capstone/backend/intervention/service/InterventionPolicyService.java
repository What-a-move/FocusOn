package com.capstone.backend.intervention.service;

import com.capstone.backend.analysis.dto.AnalysisDtos.ContentSource;
import com.capstone.backend.analysis.dto.AnalysisDtos.MatchStatus;
import com.capstone.backend.analysis.dto.AnalysisDtos.Relation;
import com.capstone.backend.analysis.persistence.AnalysisRunEntity;
import com.capstone.backend.analysis.persistence.AnalysisRunRepository;
import com.capstone.backend.auth.persistence.TokenFamilyEntity;
import com.capstone.backend.auth.persistence.TokenFamilyRepository;
import com.capstone.backend.auth.persistence.UserDeviceEntity;
import com.capstone.backend.auth.persistence.UserDeviceRepository;
import com.capstone.backend.auth.security.TokenFamilyGuard;
import com.capstone.backend.intervention.dto.InterventionDtos.Type;
import com.capstone.backend.intervention.persistence.InterventionEventEntity;
import com.capstone.backend.intervention.persistence.InterventionEventRepository;
import com.capstone.backend.intervention.persistence.InterventionPolicyRepository;
import com.capstone.backend.intervention.persistence.InterventionPolicyState;
import com.capstone.backend.session.dto.SessionDtos.NotificationChannel;
import com.capstone.backend.session.dto.SessionDtos.SessionOptions;
import com.capstone.backend.session.persistence.LearningSessionEntity;
import com.capstone.backend.session.persistence.SessionGoalRepository;
import com.capstone.backend.session.persistence.SessionStatus;
import com.capstone.backend.user.persistence.UserConsentEntity.ConsentType;
import com.capstone.backend.user.persistence.UserConsentRepository;
import com.capstone.backend.user.persistence.UserFocusSettingsEntity;
import com.capstone.backend.user.persistence.UserFocusSettingsRepository;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

/** 호출자는 사용자→세션 잠금 순서로 최신 권한·세션을 확보한다. */
@Service
@RequiredArgsConstructor
@Transactional(propagation = Propagation.MANDATORY)
public class InterventionPolicyService {
  private final ForegroundPolicyContext contexts;
  private final InterventionPolicyRepository states;
  private final InterventionEventRepository events;
  private final AnalysisRunRepository runs;
  private final UserDeviceRepository devices;
  private final TokenFamilyRepository families;
  private final TokenFamilyGuard guard;
  private final UserConsentRepository consents;
  private final ObjectMapper json;
  private final UserFocusSettingsRepository focusSettings;
  private final SessionGoalRepository sessionGoals;
  private final OffTaskRatioRule offTaskRatio;

  /** 분석 예약의 processing과 이미 확정된 보호 결과를 구분한다. */
  public void prepared(LearningSessionEntity session, AnalysisRunEntity run, boolean current,
      boolean guarded, Instant now) {
    if (!current || run.getObservationContextId() == null) {
      return;
    }
    var binding = binding(session, now);
    if (binding.isEmpty()) {
      invalidate(session, now);
      return;
    }
    if (binding.get().deviceId() != run.getDevice().getId()) {
      return;
    }
    if (!contexts.contains(session.getId(), run.getId(), binding.get().context())) {
      invalidate(session, now);
      return;
    }
    var state = load(session, binding.get(), now);
    boolean blocked = guarded || run.isOrderingUntrusted();
    var before = read(state);
    var timeline = before.pending(run.getId(), now, session.getInterventionPolicyVersion());
    if (!blocked && state.getFarCheckpointAt() != null
        && canFinishDesktopFar(run, timeline.snapshot().latestRun())) {
      state.finishConfirmedFar(session.getGoalVersion(), now);
    } else {
      state.suspendFar();
    }
    if (blocked) {
      timeline = timeline.interrupt(now);
    } else {
      expireV3EpisodeChange(session, before, timeline);
    }
    state.transition(json.writeValueAsString(timeline.snapshot()));
    expirePending(session, now, blocked);
  }

  private boolean canFinishDesktopFar(AnalysisRunEntity next, Long latestRunId) {
    // Chrome can navigate within the same context before the Extension sends its next observation.
    if (latestRunId == null
        || next.getDevice().getDeviceType() != UserDeviceEntity.DeviceType.DESKTOP
        || (next.getContentSource() != ContentSource.APP_META
            && next.getContentSource() != ContentSource.DESKTOP_APP_OCR)) {
      return false;
    }
    return runs.findById(latestRunId).filter(previous ->
        previous.getContentSource() == ContentSource.DESKTOP_APP_OCR
        && previous.getDevice().getId().equals(next.getDevice().getId())).isPresent();
  }

  /** 늦은 결과는 findCurrent로 다시 확인하며 다른 기기/context의 보호 상태를 풀지 않는다. */
  public void completed(LearningSessionEntity session, AnalysisRunEntity run, Instant now) {
    if (run.getObservationContextId() == null
        || run.getGoalVersion() != session.getGoalVersion()) {
      return;
    }
    var binding = binding(session, now);
    if (binding.isEmpty()) {
      invalidate(session, now);
      return;
    }
    var selected = binding.get();
    if (selected.deviceId() != run.getDevice().getId()
        || !contexts.contains(session.getId(), run.getId(), selected.context())
        || run.isOrderingUntrusted()
        || !run.isCurrentEligible() || runs.findCurrent(session.getId(), selected.deviceId(),
            Long.parseLong(selected.context()))
            .map(current -> !current.getId().equals(run.getId())).orElse(true)) {
      return;
    }
    var state = load(session, selected, now);
    var timeline = read(state);
    if (!Objects.equals(timeline.snapshot().pendingRun(), run.getId())) {
      // 철회/보호/실행 전이가 이미 지운 pending을 이전 분석 완료로 복원하지 않는다.
      // 유효 관측은 prepare와 pending 상태를 같은 transaction에서 저장한다.
      return;
    }
    Instant observedAt = run.getObservedAt();
    if (isV3(session) && observedAt.isBefore(selected.validSince())) {
      observedAt = run.getReceivedAt();
    }
    var completed = timeline.completeEffective(run.getId(), run.effectiveRelation(), observedAt,
        run.getReceivedAt(), now, session.getInterventionPolicyVersion(), offTaskRatio.enabled());
    expireV3EpisodeChange(session, timeline, completed);
    timeline = completed;
    state.transition(json.writeValueAsString(timeline.snapshot()));
    if (timeline.onHold() && !isV3(session)) {
      // v2 판단 보류: 딴짓 시간은 멈춘 채 유지하지만, 보류 전에 만든 아직 표시되지 않은 알림은
      // 지금 화면이 딴짓인지 모르는 상태라 v1처럼 만료한다.
      expirePending(session, now, true);
    }
    evaluate(session, selected, state, timeline, run, now, false);
  }

  /** 신호 자체는 관측이 아니므로 최신 확정 상태의 경과 시간만 평가한다. */
  public void heartbeat(LearningSessionEntity session, Instant now) {
    var binding = binding(session, now);
    if (binding.isEmpty()) {
      invalidate(session, now);
      return;
    }
    var state = states.findById(session.getId()).orElse(null);
    if (state == null) {
      return;
    }
    var timeline = read(state);
    if (timeline.snapshot().goalVersion() != session.getGoalVersion()) {
      resetForGoalChange(session, binding.get(), state, now);
      return;
    }
    if (!Objects.equals(timeline.snapshot().runningSince(), session.getLastResumedAt())
        || !timeline.snapshot().context().equals(binding.get().context())) {
      invalidate(session, now);
      return;
    }
    timeline = expireV3Hold(session, state, timeline, now);
    var current = runs.findCurrent(session.getId(), binding.get().deviceId(),
        Long.parseLong(binding.get().context())).orElse(null);
    if (current != null && current.isOrderingUntrusted()) {
      invalidate(session, current.getReceivedAt());
      return;
    }
    if (current == null || current.getGoalVersion() != session.getGoalVersion()
        || !Objects.equals(current.getId(), timeline.snapshot().latestRun())) {
      state.suspendFar();
      return;
    }
    evaluate(session, binding.get(), state, timeline, current, now, false);
  }

  /**
   * 알림 조회 시점의 경과 시간 평가다(#487). 저장 상태가 지금 실행·목표·화면과 그대로 맞을 때만
   * 후보를 만든다. v3 타이머 만료를 반영하며 기존 알림 만료는 신호·분석 경로가 맡는다.
   */
  public void evaluateElapsed(LearningSessionEntity session, Instant now) {
    var binding = binding(session, now).orElse(null);
    var state = states.findById(session.getId()).orElse(null);
    if (binding == null || state == null) {
      return;
    }
    var timeline = read(state);
    var snapshot = timeline.snapshot();
    if (snapshot.goalVersion() != session.getGoalVersion()
        || !Objects.equals(snapshot.runningSince(), session.getLastResumedAt())
        || !snapshot.context().equals(binding.context())) {
      return;
    }
    timeline = expireV3Hold(session, state, timeline, now);
    var current = runs.findCurrent(session.getId(), binding.deviceId(),
        Long.parseLong(binding.context())).orElse(null);
    if (current == null || current.isOrderingUntrusted()
        || current.getGoalVersion() != session.getGoalVersion()
        || !Objects.equals(current.getId(), snapshot.latestRun())) {
      return;
    }
    evaluate(session, binding, state, timeline, current, now, true);
  }

  private OffTaskTimeline expireV3Hold(LearningSessionEntity session,
      InterventionPolicyState state, OffTaskTimeline timeline, Instant now) {
    if (!isV3(session)) {
      return timeline;
    }
    var advanced = timeline.expireV3Hold(now);
    if (advanced != timeline) {
      expireV3EpisodeChange(session, timeline, advanced);
      state.transition(json.writeValueAsString(advanced.snapshot()));
    }
    return advanced;
  }

  private void expireV3EpisodeChange(LearningSessionEntity session, OffTaskTimeline before,
      OffTaskTimeline after) {
    Long episode = before.snapshot().openEpisode();
    if (!isV3(session) || episode == null
        || Objects.equals(episode, after.snapshot().openEpisode())) {
      return;
    }
    events.findBySessionIdOrderByCreatedAtAscIdAsc(session.getId()).stream()
        .filter(event -> event.getType() != Type.GOAL_ADD_PROMPT)
        .forEach(InterventionEventEntity::expire);
    events.flush();
  }

  private static boolean isV3(LearningSessionEntity session) {
    return OffTaskTimeline.isV3(session.getInterventionPolicyVersion());
  }

  /** 실제 앱이 아직 보내지 않는 context를 기기별 번호/시각으로 만들어내지 않는다. */
  public Optional<ForegroundPolicyContext.Binding> binding(LearningSessionEntity session,
      Instant now) {
    if (session.getStatus() != SessionStatus.RUNNING || session.getLastResumedAt() == null) {
      return Optional.empty();
    }
    for (var consent : new ConsentType[] {ConsentType.TERMS_OF_SERVICE,
        ConsentType.PRIVACY_POLICY, ConsentType.SCREEN_ANALYSIS}) {
      if (!consents.findByUserIdAndConsentType(session.getUser().getId(), consent)
          .map(value -> value.isGranted()).orElse(false)) {
        return Optional.empty();
      }
    }
    return contexts.resolve(session.getId()).filter(value -> value.context() != null
        && !value.context().isBlank() && value.context().length() <= 128
        && value.validSince() != null && !value.validSince().isAfter(now)
        && value.validUntil() != null && value.validUntil().isAfter(now))
        .filter(value -> activeDevice(session, value.deviceId(), now));
  }

  private boolean activeDevice(LearningSessionEntity session, long deviceId, Instant now) {
    var device = devices.findById(deviceId).orElse(null);
    if (device == null || !device.getUser().getId().equals(session.getUser().getId())
        || device.getStatus() != UserDeviceEntity.Status.ACTIVE) {
      return false;
    }
    var runner = session.getRunnerDevice();
    boolean linked = device.getId().equals(runner.getId())
        || (device.getDeviceType() == UserDeviceEntity.DeviceType.CHROME_EXTENSION
            && device.getLinkedDesktopDevice() != null
            && device.getLinkedDesktopDevice().getId().equals(runner.getId()));
    return linked && guard.hasActiveLinkedDesktop(device, session.getUser().getId(), now)
        && families.findByDeviceAndStatus(deviceId, TokenFamilyEntity.Status.ACTIVE)
            .filter(family -> guard.isActive(family, now)).isPresent();
  }

  private InterventionPolicyState load(LearningSessionEntity session,
      ForegroundPolicyContext.Binding context, Instant now) {
    var empty = OffTaskTimeline.empty(session.getLastResumedAt(), context.context(), now,
        session.getGoalVersion());
    var state = states.findById(session.getId()).orElseGet(() -> states.save(
        InterventionPolicyState.create(session.getId(),
            json.writeValueAsString(empty.snapshot()))));
    var timeline = read(state);
    if (timeline.snapshot().goalVersion() != session.getGoalVersion()) {
      resetForGoalChange(session, context, state, now);
    } else if (!Objects.equals(timeline.snapshot().runningSince(), session.getLastResumedAt())) {
      state.suspendFar();
      state.transition(json.writeValueAsString(empty.snapshot()));
    } else if (!timeline.snapshot().context().equals(context.context())) {
      state.suspendFar();
      state.transition(json.writeValueAsString(
          timeline.switchContext(context.context(), now).snapshot()));
    }
    return state;
  }

  private void resetForGoalChange(LearningSessionEntity session,
      ForegroundPolicyContext.Binding context, InterventionPolicyState state, Instant now) {
    var reset = OffTaskTimeline.empty(session.getLastResumedAt(), context.context(), now,
        session.getGoalVersion());
    state.suspendFar();
    state.transition(json.writeValueAsString(reset.snapshot()));
    expirePending(session, now, true);
  }

  private OffTaskTimeline read(InterventionPolicyState state) {
    return new OffTaskTimeline(
        json.readValue(state.getTimelineJson(), OffTaskTimeline.Snapshot.class));
  }

  /** 동의 철회 저장 transaction에서 즉시 닫아 재동의가 중단 이력을 숨기지 못하게 한다. */
  public void consentWithdrawn(LearningSessionEntity session, Instant now) {
    invalidate(session, now);
  }

  private void invalidate(LearningSessionEntity session, Instant now) {
    states.findById(session.getId()).ifPresent(state -> {
      var timeline = read(state);
      Instant cutoff = contexts.expiry(timeline.snapshot().context())
          .filter(at -> at.isBefore(now)).orElse(now);
      state.suspendFar();
      state.transition(json.writeValueAsString(timeline.interrupt(cutoff).snapshot()));
    });
    expirePending(session, now, true);
  }

  private void expirePending(LearningSessionEntity session, Instant now, boolean blocked) {
    events.findBySessionIdOrderByCreatedAtAscIdAsc(session.getId()).stream()
        .filter(event -> blocked || !now.isBefore(event.getExpiresAt()))
        .forEach(InterventionEventEntity::expire);
    events.flush();
  }

  /**
   * 반복 이탈이면 이탈 알림 대신 휴식 제안을 만든다(#301). 설정이 꺼져 있거나 이번 실행 구간에서
   * 이미 제안했으면 만들지 않는다. 「잠시 쉬기」로 멈췄다 재개하면 실행 구간이 바뀌어 새로 센다.
   */
  private boolean suggestBreak(LearningSessionEntity session,
      ForegroundPolicyContext.Binding context, InterventionPolicyState state,
      OffTaskTimeline timeline, SessionOptions options, List<InterventionEventEntity> history,
      Instant now) {
    boolean enabled = focusSettings.findById(session.getUser().getId())
        .map(UserFocusSettingsEntity::isBreakSuggestionEnabled).orElse(true);
    boolean suggested = history.stream().anyMatch(event -> event.getType() == Type.BREAK_SUGGESTION
        && Objects.equals(event.getRunningSince(), session.getLastResumedAt()));
    if (!enabled || suggested) {
      return false;
    }
    var evidence = timeline.breakEvidence(session.getInterventionPolicyVersion(),
        options.interventionLevel(), now, context.cooldownUntil()).orElse(null);
    if (evidence == null || history.stream().anyMatch(event -> event.getType()
        == Type.BREAK_SUGGESTION && event.getCause() == state.getRevision())) {
      return false;
    }
    var event = InterventionEventEntity.breakSuggestion(session.getId(), state.getRevision(),
        json.writeValueAsString(options.notificationChannels()),
        session.getInterventionPolicyVersion(), session.getLastResumedAt(), now,
        evidence.repeatCount(), evidence.windowMinutes());
    event.bindContext(InterventionAccess.id(context.context(),
        com.capstone.backend.common.api.ApiErrorCode.VALIDATION_ERROR));
    event.bindAnalysisRun(timeline.snapshot().offTaskRun());
    events.saveAndFlush(event);
    return true;
  }

  static boolean confirmedFar(LearningSessionEntity session, AnalysisRunEntity run) {
    return OffTaskTimeline.isV2OrLater(session.getInterventionPolicyVersion())
        && !run.isOrderingUntrusted() && run.isCurrentEligible()
        && run.getGoalVersion() == session.getGoalVersion()
        && run.effectiveRelation() == Relation.RELATED && run.getMatchStatus() == MatchStatus.FAR
        && (run.getContentSource() == ContentSource.CHROME_DOM
            || run.getContentSource() == ContentSource.DESKTOP_APP_OCR);
  }

  private void evaluate(LearningSessionEntity session, ForegroundPolicyContext.Binding context,
      InterventionPolicyState state, OffTaskTimeline timeline, AnalysisRunEntity run, Instant now,
      boolean fromInterventionsRead) {
    var history = events.findBySessionIdOrderByCreatedAtAscIdAsc(session.getId());
    boolean promptReady = false;
    if (!fromInterventionsRead) {
      boolean far = timeline.snapshot().pendingRun() == null && confirmedFar(session, run);
      promptReady = far && state.countConfirmedFar(session.getGoalVersion(), now);
      if (!far) {
        state.suspendFar();
      }
      boolean offTaskEnded = timeline.snapshot().openEpisode() == null
          || (isV3(session) && timeline.snapshot().pendingRun() == null && timeline.onHold());
      history.stream().filter(event -> !now.isBefore(event.getExpiresAt())
          || (event.getType() == Type.GOAL_ADD_PROMPT ? !far : offTaskEnded))
          .forEach(InterventionEventEntity::expire);
      events.flush();
    }
    if (!context.deliveryContractReady() || context.deliveryUnconfirmed()
        || timeline.snapshot().pendingRun() != null) {
      return;
    }
    // NOT_SENT도 TTL 안에는 같은 후보를 재시도하며 별도 pending 후보를 생성하지 않는다.
    if (history.stream().anyMatch(event -> event.getStatus()
        == com.capstone.backend.intervention.dto.InterventionDtos.Status.PENDING
        && event.getDeliveryConfirmedAt() == null)) {
      return;
    }
    // receipt 미확인 이벤트는 ack/만료 뒤에도 재발송을 막는다. ack는 receipt가 아니다.
    if (history.stream().anyMatch(event -> event.getType() != Type.GOAL_ADD_PROMPT
        && event.getDeliveryConfirmedAt() == null && !contexts.definitelyNotSent(event.getId()))) {
      return;
    }
    if (promptReady && history.stream().noneMatch(event -> event.getType() == Type.GOAL_ADD_PROMPT)
        && sessionGoals.countByIdSessionId(session.getId()) < 3) {
      var event = InterventionEventEntity.goalAddPrompt(session.getId(), state.getRevision(),
          json.writeValueAsString(List.of(NotificationChannel.MOLE_UI)),
          session.getInterventionPolicyVersion(), session.getLastResumedAt(), now);
      event.bindContext(InterventionAccess.id(context.context(),
          com.capstone.backend.common.api.ApiErrorCode.VALIDATION_ERROR));
      event.bindAnalysisRun(run.getId());
      events.saveAndFlush(event);
      return;
    }
    var options = json.readValue(session.getSessionOptionsSnapshotJson(), SessionOptions.class);
    if (suggestBreak(session, context, state, timeline, options, history, now)) {
      return;
    }
    if (timeline.evaluate(session.getInterventionPolicyVersion(), options.interventionLevel(),
        now, context.cooldownUntil(), offTaskRatio).candidate()) {
      boolean duplicate = history.stream()
          .anyMatch(event -> event.getCause() == state.getRevision());
      if (!duplicate) {
        var event = InterventionEventEntity.offTask(session.getId(), state.getRevision(),
            json.writeValueAsString(options.notificationChannels()),
            session.getInterventionPolicyVersion(), session.getLastResumedAt(), now);
        event.bindContext(InterventionAccess.id(context.context(),
            com.capstone.backend.common.api.ApiErrorCode.VALIDATION_ERROR));
        // 판단 보류로 멈춘 뒤 생긴 알림도 마지막 판정이 아니라 구간을 만든 무관 판정을 근거로 남긴다.
        event.bindAnalysisRun(timeline.snapshot().offTaskRun());
        events.saveAndFlush(event);
      }
    }
  }
}
