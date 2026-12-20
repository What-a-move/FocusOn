package com.capstone.backend.analysis.service;

import com.capstone.backend.analysis.dto.AnalysisDtos.GuardStatus;
import com.capstone.backend.analysis.dto.AnalysisDtos.MatchStatus;
import com.capstone.backend.analysis.dto.AnalysisDtos.Request;
import com.capstone.backend.analysis.dto.AnalysisDtos.Response;
import com.capstone.backend.analysis.persistence.AnalysisRunEntity;
import com.capstone.backend.analysis.persistence.AnalysisRunEntity.MessengerScope;
import com.capstone.backend.analysis.persistence.AnalysisRunRepository;
import com.capstone.backend.auth.persistence.TokenFamilyRepository;
import com.capstone.backend.auth.persistence.UserDeviceEntity;
import com.capstone.backend.auth.persistence.UserRepository;
import com.capstone.backend.auth.security.FocusOnPrincipal;
import com.capstone.backend.auth.security.TokenFamilyGuard;
import com.capstone.backend.auth.service.AuthRateLimiter;
import com.capstone.backend.common.api.ApiErrorCode;
import com.capstone.backend.common.api.ApiException;
import com.capstone.backend.goal.service.GoalProfile;
import com.capstone.backend.intervention.service.InterventionPolicyService;
import com.capstone.backend.report.service.LearningEvidenceRecorder;
import com.capstone.backend.session.persistence.LearningSessionEntity;
import com.capstone.backend.session.persistence.LearningSessionRepository;
import com.capstone.backend.session.persistence.SessionGoalRepository;
import com.capstone.backend.session.persistence.SessionStatus;
import com.capstone.backend.user.persistence.AnalysisExcludedDomainRepository;
import com.capstone.backend.user.persistence.UserConsentEntity.ConsentType;
import com.capstone.backend.user.persistence.UserConsentRepository;
import com.capstone.backend.user.persistence.UserFocusSettingsEntity;
import com.capstone.backend.user.persistence.UserFocusSettingsRepository;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

/** AI 호출 밖의 짧은 transaction 경계. 기존 사용자 잠금 순서를 유지한다. */
@Service
@RequiredArgsConstructor
public class AnalysisRunStore {
  private static final List<ConsentType> REQUIRED_CONSENTS = List.of(
      ConsentType.TERMS_OF_SERVICE, ConsentType.PRIVACY_POLICY, ConsentType.SCREEN_ANALYSIS);

  private final EntityManager entityManager;
  private final Clock clock;
  private final UserRepository users;
  private final TokenFamilyRepository families;
  private final TokenFamilyGuard familyGuard;
  private final LearningSessionRepository sessions;
  private final SessionGoalRepository sessionGoals;
  private final ObjectMapper json;
  private final AnalysisRunRepository runs;
  private final UserConsentRepository consents;
  private final UserFocusSettingsRepository focusSettings;
  private final AnalysisExcludedDomainRepository exclusions;
  private final AuthRateLimiter limits;
  private final InterventionPolicyService interventionPolicy;
  private final com.capstone.backend.intervention.service.ForegroundPolicyContext foreground;
  private final LearningEvidenceRecorder learningEvidence;

  /** 사용자가 소유한 세션의 보관 중인 관측 결과를 시각순으로 반환한다. */
  @Transactional(readOnly = true)
  public List<Response> history(long userId, long sessionId) {
    var session = sessions.findByIdAndUserId(sessionId, userId)
        .orElseThrow(() -> new ApiException(ApiErrorCode.SESSION_NOT_FOUND));
    if (AnalysisRunRetention.expired(session, AnalysisRunRetention.cutoff(clock.instant()))) {
      return List.of();
    }
    return runs.findAllBySessionIdOrderByObservedAtAscIdAsc(sessionId).stream()
        .map(AnalysisRunEntity::response)
        .toList();
  }

  /** 권한과 상태를 확인한 후 원문 없는 예약 행만 commit한다. */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public Prepared prepare(FocusOnPrincipal principal, long sessionId, Request request) {
    // These isolated transactions have no pending writes; discard any OSIV snapshot first.
    entityManager.clear();
    var device = lockAndValidate(principal);
    var session = ownedSession(principal, sessionId, device);
    if (session.getStatus() != SessionStatus.RUNNING) {
      throw new ApiException(ApiErrorCode.SESSION_STATE_INVALID);
    }
    final Instant now = Instant.now();
    // observedAt은 기기 시각이다. 서버 startedAt/lastResumedAt/now와 직접 비교하지 않는다.
    limits.check("analysis:" + sessionId + ":" + principal.deviceId(),
        AuthRateLimiter.ANALYSIS_PER_MINUTE, Duration.ofMinutes(1));
    if (runs.existsBySessionIdAndClientRunId(sessionId, request.runUuid())) {
      throw new ApiException(ApiErrorCode.IDEMPOTENCY_CONFLICT);
    }
    if (request.observationSequence() != null
        && runs.existsBySessionIdAndDeviceIdAndObservationSequence(sessionId, device.getId(),
            request.observationSequence().longValueExact())) {
      throw new ApiException(ApiErrorCode.IDEMPOTENCY_CONFLICT);
    }
    var current = runs.findCurrent(sessionId, device.getId()).orElse(null);
    var source = runs.findFirstBySessionIdAndDeviceIdAndContentSourceOrderBySequenceDescIdDesc(
        sessionId, device.getId(), request.contentSource()).orElse(null);
    var order = AnalysisObservationOrder.classify(request, current, source);
    var run = AnalysisRunEntity.reserve(session, device, request, now);
    run.bindContext(foreground.requireForRun(session, device.getId(),
        request.observationContextId(), now));
    run.order(order.eligible(), order.untrusted());
    var verifiedGoals = goalInputs(session);
    var consentAtReception = requiredConsentStamps(principal.userId());
    GuardStatus guard = guard(principal.userId(), request, verifiedGoals, consentAtReception);
    if (order.untrusted()) {
      guard = AnalysisObservationOrder.retainGuard(guard, current);
    }
    if (guard != null) {
      run.complete(AnalysisDecision.guarded(guard));
    }
    if (guard == GuardStatus.MESSENGER && !order.untrusted()) {
      run.classifyMessenger(messengerScope(principal.userId(), request.metadata().messengerId()));
    }
    runs.saveAndFlush(run);
    var selected = run.getObservationContextId() == null
        ? runs.findCurrent(sessionId, device.getId())
        : runs.findCurrent(sessionId, device.getId(), run.getObservationContextId());
    boolean policyCurrent = order.eligible()
        && selected.map(value -> value.getId().equals(run.getId())).orElse(false);
    boolean latest = policyCurrent && !order.untrusted();
    boolean countMessengerTime = latest && run.getMessengerScope() == MessengerScope.OTHER;
    interventionPolicy.prepared(session, run, policyCurrent, guard != null && !countMessengerTime,
        now);
    if (countMessengerTime) {
      interventionPolicy.completed(session, run, now);
    }
    // 1번 목표가 세션 중 교체되면 learning_sessions의 목표 사본이 낡으므로 검증된 goals[0]을 기준으로 맞춘다.
    long contextGoalId = verifiedGoals.isEmpty() ? session.getGoal().getId()
        : Long.parseLong(verifiedGoals.get(0).goalId());
    String contextGoalSnapshot = verifiedGoals.isEmpty() ? session.getGoalTextSnapshot()
        : verifiedGoals.get(0).goalText();
    return new Prepared(run.getId(), sessionId, contextGoalId,
        session.getVersion(), session.getLastResumedAt(), contextGoalSnapshot,
        session.getInterventionPolicyVersion(), guard, latest, run.response(),
        session.getGoalVersion(), verifiedGoals, consentAtReception);
  }

  /** 호출 중의 unlink·동의 철회·세션 전이를 다시 확인하고 해당 이력만 완료한다. */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public Completion complete(FocusOnPrincipal principal, Prepared prepared, Request request,
      AnalysisDecision decision) {
    // These isolated transactions have no pending writes; discard any OSIV snapshot first.
    entityManager.clear();
    var device = lockAndValidate(principal);
    var session = ownedSession(principal, prepared.sessionId(), device);
    var run = runs.findById(prepared.runId()).orElseThrow();
    var consentAtCompletion = requiredConsentStamps(principal.userId());
    var guardAtCompletion = guard(principal.userId(), request, prepared.goals(),
        consentAtCompletion);
    var finalized = finalDecision(prepared, run, session, guardAtCompletion, decision);
    run.complete(finalized.decision());
    if (run.getRelation() == com.capstone.backend.analysis.dto.AnalysisDtos.Relation.UNRELATED) {
      run.categorize(OffTaskClassifier.classify(request));
    }
    final Instant now = Instant.now();
    boolean evidenceConsentMatch = consentAtCompletion.equals(prepared.evidenceConsents());
    if (evidenceConsentMatch) {
      // 같은 문서 버전으로 다시 동의해도 이전 접수에 대한 저장 권한은 복구하지 않는다.
      var evidence = finalized.decision().reviewEvidence();
      if (evidence != null) {
        learningEvidence.record(session.getId(), evidence.conceptLabel(),
            evidence.evidenceType().name(), run.getObservedAt(), run.getContentSource().name(),
            now);
      } else if (guardAtCompletion == null && decision.reviewEvidence() != null) {
        recordLateEvidence(prepared, run, session, decision);
      }
    }
    interventionPolicy.completed(session, run, now);
    return new Completion(run.response(), finalized.overrideReason(), evidenceConsentMatch);
  }

  /** 공개 응답과 커밋 후 로그에 사용할 고정 메타데이터를 전달한다. */
  public record Completion(Response response, DecisionOverrideReason overrideReason,
                           boolean evidenceConsentMatch) {}

  /** 서버가 최종 판정을 바꾼 분기를 원문 없이 식별한다. */
  public enum DecisionOverrideReason {
    NONE, PREPARE_GUARD, COMPLETION_GUARD, SESSION_NOT_RUNNING, RUNNING_SEGMENT_CHANGED,
    ORDERING_UNTRUSTED, NOT_CURRENT_ELIGIBLE, NOT_LATEST, GOAL_VERSION_CHANGED, INVALID_MATCHED_GOAL
  }

  record FinalizedDecision(AnalysisDecision decision, DecisionOverrideReason overrideReason) {
    private static FinalizedDecision unavailable(DecisionOverrideReason reason) {
      return new FinalizedDecision(AnalysisDecision.unavailable(), reason);
    }
  }

  static FinalizedDecision finalDecision(Prepared prepared, AnalysisRunEntity run,
      LearningSessionEntity session, GuardStatus guard, AnalysisDecision decision) {
    if (guard != null) {
      return new FinalizedDecision(AnalysisDecision.guarded(guard),
          DecisionOverrideReason.COMPLETION_GUARD);
    }
    // pause/resume 동안 도착한 결과로 새 실행 구간을 판정하지 않는다.
    if (session.getStatus() != SessionStatus.RUNNING) {
      return FinalizedDecision.unavailable(DecisionOverrideReason.SESSION_NOT_RUNNING);
    }
    if (!java.util.Objects.equals(session.getLastResumedAt(), prepared.runningSince())) {
      return FinalizedDecision.unavailable(DecisionOverrideReason.RUNNING_SEGMENT_CHANGED);
    }
    return eligibleDecision(prepared, run, session, decision);
  }

  private void recordLateEvidence(Prepared prepared, AnalysisRunEntity run,
      LearningSessionEntity session, AnalysisDecision decision) {
    if (session.getStatus() != SessionStatus.ENDED || session.getEndedAt() == null
        || run.getReceivedAt().isAfter(session.getEndedAt())) {
      return;
    }
    var evidence = eligibleDecision(prepared, run, session, decision).decision().reviewEvidence();
    if (evidence == null || runs.findCurrent(session.getId(), run.getDevice().getId())
        .filter(current -> current.getId().equals(run.getId())).isEmpty()
        || !foreground.matchesEndingForeground(session.getId(), prepared.runningSince(),
            run.getObservationContextId())) {
      return;
    }
    learningEvidence.recordLate(session.getId(), evidence.conceptLabel(),
        evidence.evidenceType().name(), run.getObservedAt(), run.getContentSource().name(),
        prepared.runningSince());
  }

  private static FinalizedDecision eligibleDecision(Prepared prepared, AnalysisRunEntity run,
      LearningSessionEntity session, AnalysisDecision decision) {
    if (run.isOrderingUntrusted()) {
      return FinalizedDecision.unavailable(DecisionOverrideReason.ORDERING_UNTRUSTED);
    }
    if (!run.isCurrentEligible()) {
      return FinalizedDecision.unavailable(DecisionOverrideReason.NOT_CURRENT_ELIGIBLE);
    }
    if (!prepared.latest()) {
      return FinalizedDecision.unavailable(DecisionOverrideReason.NOT_LATEST);
    }
    if (session.getGoalVersion() != prepared.goalVersion()) {
      return FinalizedDecision.unavailable(DecisionOverrideReason.GOAL_VERSION_CHANGED);
    }
    Long matchedGoalId = decision.matchedGoalId();
    if (decision.matchStatus() == MatchStatus.MATCHED
        && (matchedGoalId == null || prepared.goals().stream()
            .noneMatch(goal -> goal.goalId().equals(matchedGoalId.toString())))) {
      return new FinalizedDecision(decision.withoutGoalAttribution(),
          DecisionOverrideReason.INVALID_MATCHED_GOAL);
    }
    return new FinalizedDecision(decision, DecisionOverrideReason.NONE);
  }

  /** AI 호출 중 기기·family가 폐기될 수 있어 필터 인증과 별도로 잠금 아래 재검증한다. */
  private UserDeviceEntity lockAndValidate(FocusOnPrincipal principal) {
    users.findByIdForUpdate(principal.userId())
        .orElseThrow(() -> new ApiException(ApiErrorCode.AUTH_RELOGIN_REQUIRED));
    var family = families.findById(principal.tokenFamilyId())
        .filter(f -> f.getUser().getId().equals(principal.userId())
            && f.getDevice().getId().equals(principal.deviceId())
            && f.getDevice().getDeviceType() == principal.deviceType()
            && familyGuard.isActive(f, Instant.now())
            && familyGuard.hasActiveLinkedDesktop(f.getDevice(), principal.userId(), Instant.now()))
        .orElseThrow(() -> new ApiException(principal.deviceType()
            == UserDeviceEntity.DeviceType.CHROME_EXTENSION
            ? ApiErrorCode.LINK_TOKEN_REVOKED : ApiErrorCode.AUTH_RELOGIN_REQUIRED));
    return family.getDevice();
  }

  /** 같은 계정의 다른 Desktop도 runner를 대신할 수 없으며 연결 Extension만 허용한다. */
  private LearningSessionEntity ownedSession(FocusOnPrincipal principal, long id,
      UserDeviceEntity device) {
    var session = sessions.findByIdAndUserId(id, principal.userId())
        .orElseThrow(() -> new ApiException(ApiErrorCode.SESSION_NOT_FOUND));
    Long desktopId = device.getDeviceType() == UserDeviceEntity.DeviceType.DESKTOP
        ? device.getId() : device.getLinkedDesktopDevice().getId();
    if (!session.getRunnerDevice().getId().equals(desktopId)) {
      throw new ApiException(ApiErrorCode.SESSION_NOT_FOUND);
    }
    return session;
  }

  private List<GoalInput> goalInputs(LearningSessionEntity session) {
    var snapshots = sessionGoals.findByIdSessionIdOrderByIdPositionAsc(session.getId());
    if (snapshots.isEmpty()) {
      return List.of(new GoalInput(session.getGoal().getId().toString(),
          session.getGoalTextSnapshot(), null));
    }
    return snapshots.stream().map(row -> new GoalInput(row.getGoalId().toString(),
        row.getGoalTextSnapshot(), row.getGoalProfileSnapshotJson() == null ? null
            : GoalProfile.fromDraft(json.readTree(row.getGoalProfileSnapshotJson())))).toList();
  }

  private List<ConsentStamp> requiredConsentStamps(long userId) {
    return consents.findAllByUserIdOrderByConsentType(userId).stream()
        .filter(consent -> consent.isGranted()
            && REQUIRED_CONSENTS.contains(consent.getConsentType()))
        .map(consent -> new ConsentStamp(consent.getConsentType(), consent.getGrantedAt(),
            consent.getConsentVersion()))
        .toList();
  }

  /** 동의 철회·제외 목록 변경을 AI 전후에 확인해 오래된 허용 상태를 사용하지 않는다. */
  private GuardStatus guard(long userId, Request request, List<GoalInput> goals,
      List<ConsentStamp> currentConsents) {
    if (request.guardStatus() == GuardStatus.PRIVACY_BLOCKED) {
      return GuardStatus.PRIVACY_BLOCKED;
    }
    if (currentConsents.size() != REQUIRED_CONSENTS.size()) {
      return GuardStatus.PRIVACY_BLOCKED;
    }
    if (request.guardStatus() != null) {
      return request.guardStatus();
    }
    String host = AnalysisPrivacy.host(request);
    boolean excluded = !host.isEmpty() && exclusions.findAllByUserIdOrderByHost(userId).stream()
        .anyMatch(domain -> host.equals(domain.getHost())
            || host.endsWith("." + domain.getHost()));
    if (excluded) {
      return GuardStatus.EXCLUDED;
    }
    return AnalysisPrivacy.containsSensitive(request, goals) ? GuardStatus.PRIVACY_BLOCKED : null;
  }

  private MessengerScope messengerScope(long userId, String messengerId) {
    return focusSettings.findById(userId).map(UserFocusSettingsEntity::getLearningMessengers)
        .filter(values -> List.of(values.split(",")).contains(messengerId)).isPresent()
        ? MessengerScope.LEARNING : MessengerScope.OTHER;
  }

  /** 화면 원문 없이 저장했던 목표 사본만 내부 AI로 전달한다. */
  public record GoalInput(String goalId, String goalText, GoalProfile goalProfile) {}

  /** 같은 사용자 동의의 문구 버전과 서버에서 수락한 시각이다. */
  public record ConsentStamp(ConsentType type, Instant grantedAt, String version) {}

  /** Entity나 화면 원문을 transaction 밖으로 유출하지 않는 서버 snapshot이다. */
  public record Prepared(long runId, long sessionId, long goalId, long sessionVersion,
      Instant runningSince,
      String goalSnapshot, String policyVersion, GuardStatus guard, boolean latest,
      Response initialResponse, long goalVersion, List<GoalInput> goals,
      List<ConsentStamp> evidenceConsents) {
    /** 기존 단일 목표 요청에 맞는 초기 목표 집합이다. */
    public Prepared(long runId, long sessionId, long goalId, long sessionVersion,
        Instant runningSince, String goalSnapshot, String policyVersion, GuardStatus guard,
        boolean latest, Response initialResponse) {
      this(runId, sessionId, goalId, sessionVersion, runningSince, goalSnapshot, policyVersion,
          guard, latest, initialResponse, 1,
          List.of(new GoalInput(Long.toString(goalId), goalSnapshot, null)), List.of());
    }

    @Override
    public String toString() {
      return "PreparedAnalysis[redacted]";
    }
  }
}
