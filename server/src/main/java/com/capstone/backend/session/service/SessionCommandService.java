package com.capstone.backend.session.service;

import com.capstone.backend.auth.persistence.UserDeviceEntity.DeviceType;
import com.capstone.backend.auth.persistence.UserRepository;
import com.capstone.backend.auth.security.FocusOnPrincipal;
import com.capstone.backend.common.api.ApiErrorCode;
import com.capstone.backend.common.api.ApiException;
import com.capstone.backend.session.dto.SessionDtos.EndRequest;
import com.capstone.backend.session.dto.SessionDtos.EndResponse;
import com.capstone.backend.session.dto.SessionDtos.ExtendRequest;
import com.capstone.backend.session.dto.SessionDtos.ExtendResponse;
import com.capstone.backend.session.dto.SessionDtos.PauseReason;
import com.capstone.backend.session.dto.SessionDtos.PauseRequest;
import com.capstone.backend.session.dto.SessionDtos.PauseResponse;
import com.capstone.backend.session.dto.SessionDtos.ResumeRequest;
import com.capstone.backend.session.dto.SessionDtos.ResumeResponse;
import com.capstone.backend.session.persistence.IdempotencyRecordEntity;
import com.capstone.backend.session.persistence.IdempotencyRecordRepository;
import com.capstone.backend.session.persistence.LearningSessionEntity;
import com.capstone.backend.session.persistence.LearningSessionRepository;
import com.capstone.backend.session.persistence.SessionExtensionEntity;
import com.capstone.backend.session.persistence.SessionExtensionRepository;
import com.capstone.backend.session.persistence.SessionStatus;
import com.capstone.backend.session.persistence.SessionTargetWaitEntity;
import com.capstone.backend.session.persistence.SessionTargetWaitRepository;
import com.capstone.backend.user.service.OnboardingReadinessService;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

/** 일시정지·재개 명령의 상태 전이와 멱등성을 처리한다. */
@Service
@RequiredArgsConstructor
public class SessionCommandService {
  private static final String RESUME_SCOPE = "RESUME_SESSION";
  private static final String PAUSE_SCOPE = "PAUSE_SESSION";
  private static final String EXTEND_SCOPE = "EXTEND_SESSION";
  private static final long MIN_EXTENSION_MS = 300_000L;
  private static final long MAX_EXTENSION_MS = 43_200_000L;
  private static final long MINUTE_MS = 60_000L;
  private static final Duration IDEMPOTENCY_RETENTION = Duration.ofHours(24);
  private static final long CLOCK_TOLERANCE_MS = 30_000L;

  private final UserRepository users;
  private final LearningSessionRepository sessions;
  private final IdempotencyRecordRepository records;
  private final SessionExtensionRepository extensions;
  private final SessionPauseRecorder pauses;
  private final SessionTargetWaitRepository targetWaits;
  private final OnboardingReadinessService onboarding;
  private final ObjectMapper mapper;
  private final com.capstone.backend.report.service.LearningSummaryWorker learningSummaries;

  /** 사용자 행 잠금 안에서 연장·이력·멱등 응답을 원자적으로 확정한다. */
  @Transactional
  public ExtendResponse extend(FocusOnPrincipal principal, String sessionId, String key,
      String versionHeader, ExtendRequest request) {
    requireDesktop(principal);
    UUID idempotencyKey = SessionService.parseKey(key);
    long expectedVersion = parseVersion(versionHeader);
    var user = users.findByIdForUpdate(principal.userId())
        .orElseThrow(() -> new ApiException(ApiErrorCode.AUTH_RELOGIN_REQUIRED));
    var session = findOwnedSession(principal, sessionId);
    String hash = SessionService.requestHash(principal.deviceId() + ":" + sessionId + ":"
        + expectedVersion + ":" + mapper.writeValueAsString(request));
    Instant now = Instant.now();
    var previous = records.findByUserIdAndScopeAndIdempotencyKey(user.getId(), EXTEND_SCOPE,
        idempotencyKey);
    if (previous.isPresent()) {
      var record = previous.get();
      if (record.getExpiresAt().isAfter(now)) {
        if (!record.getRequestHash().equals(hash)) {
          throw new ApiException(ApiErrorCode.IDEMPOTENCY_CONFLICT);
        }
        return mapper.readValue(record.getResponseBodyJson(), ExtendResponse.class);
      }
      records.delete(record);
      records.flush();
    }
    requireVersion(session, expectedVersion);
    if (session.getStatus() != SessionStatus.RUNNING
        && session.getStatus() != SessionStatus.PAUSED
        && session.getStatus() != SessionStatus.AUTO_PAUSED
        && session.getStatus() != SessionStatus.AWAITING_END_CONFIRMATION) {
      throw new ApiException(ApiErrorCode.SESSION_STATE_INVALID);
    }
    long additional;
    long newTarget;
    long previousTarget = session.getTargetDurationMs();
    try {
      additional = request.additionalDurationMs().longValueExact();
      if (additional < MIN_EXTENSION_MS || additional > MAX_EXTENSION_MS
          || additional % MINUTE_MS != 0) {
        throw new ArithmeticException();
      }
      newTarget = Math.addExact(previousTarget, additional);
    } catch (ArithmeticException exception) {
      throw new ApiException(ApiErrorCode.VALIDATION_ERROR);
    }
    closeTargetWait(session, now);
    session.extend(newTarget, now);
    sessions.flush();
    extensions.save(SessionExtensionEntity.create(session, additional, previousTarget, now));
    var response = new ExtendResponse(session.getStatus(), session.getVersion(), newTarget,
        session.getAccumulatedActiveMs(), session.getLastResumedAt());
    records.save(IdempotencyRecordEntity.create(user, EXTEND_SCOPE, idempotencyKey, hash,
        (short) 200, mapper.writeValueAsString(response), now, now.plus(IDEMPOTENCY_RETENTION)));
    return response;
  }

  /** 실행 구간의 검증된 누적 시간을 저장하고 일시정지한다. */
  @Transactional
  public PauseResponse pause(FocusOnPrincipal principal, String sessionId, String key,
      String versionHeader, PauseRequest request) {
    requireDesktop(principal);
    UUID idempotencyKey = SessionService.parseKey(key);
    long expectedVersion = parseVersion(versionHeader);
    var user = users.findByIdForUpdate(principal.userId())
        .orElseThrow(() -> new ApiException(ApiErrorCode.AUTH_RELOGIN_REQUIRED));
    var session = findOwnedSession(principal, sessionId);
    String hash = SessionService.requestHash(principal.deviceId() + ":" + sessionId + ":"
        + expectedVersion + ":" + mapper.writeValueAsString(request));
    Instant now = Instant.now();
    var previous = records.findByUserIdAndScopeAndIdempotencyKey(user.getId(), PAUSE_SCOPE,
        idempotencyKey);
    if (previous.isPresent()) {
      var record = previous.get();
      if (record.getExpiresAt().isAfter(now)) {
        if (!record.getRequestHash().equals(hash)) {
          throw new ApiException(ApiErrorCode.IDEMPOTENCY_CONFLICT);
        }
        return mapper.readValue(record.getResponseBodyJson(), PauseResponse.class);
      }
      records.delete(record);
      records.flush();
    }
    requireVersion(session, expectedVersion);
    if (session.getStatus() != SessionStatus.RUNNING) {
      throw new ApiException(ApiErrorCode.SESSION_STATE_INVALID);
    }
    long activeMs = validatedPauseTime(session, request, now);
    SessionStatus pausedStatus = request.pauseReason() == PauseReason.USER
        ? SessionStatus.PAUSED : SessionStatus.AUTO_PAUSED;
    session.pause(pausedStatus, request.pauseReason().name(), activeMs);
    sessions.flush();
    // 리포트 가로축용 일시정지 구간을 같은 트랜잭션에서 연다(#317).
    pauses.open(session.getId(), now, request.pauseReason().name());
    var response = new PauseResponse(session.getStatus(), session.getVersion(), activeMs);
    records.save(IdempotencyRecordEntity.create(user, PAUSE_SCOPE, idempotencyKey, hash,
        (short) 200, mapper.writeValueAsString(response), now, now.plus(IDEMPOTENCY_RETENTION)));
    return response;
  }

  /** 최종 누적값을 검증한 뒤 사용자 종료를 확정하고 동일 명령의 응답을 보존한다. */
  @Transactional
  public EndResponse end(FocusOnPrincipal principal, String sessionId, String key,
      String versionHeader, EndRequest request) {
    requireDesktop(principal);
    UUID idempotencyKey = SessionService.parseKey(key);
    long expectedVersion = parseVersion(versionHeader);
    var user = users.findByIdForUpdate(principal.userId())
        .orElseThrow(() -> new ApiException(ApiErrorCode.AUTH_RELOGIN_REQUIRED));
    // 원래 실행 기기가 폐기됐다면 같은 계정의 현재 Desktop이 대신 종료할 수 있다.
    var session = findOwnedSession(principal, sessionId, true);
    long finalActiveMs = request.accumulatedActiveMs().longValueExact();
    String scope = "END_SESSION";
    String hash = SessionService.requestHash(principal.deviceId() + ":" + sessionId + ":"
        + expectedVersion + ":" + finalActiveMs);
    Instant now = Instant.now();
    var previous = records.findByUserIdAndScopeAndIdempotencyKey(user.getId(), scope,
        idempotencyKey);
    if (previous.isPresent()) {
      var record = previous.get();
      if (record.getExpiresAt().isAfter(now)) {
        if (!record.getRequestHash().equals(hash)) {
          throw new ApiException(ApiErrorCode.IDEMPOTENCY_CONFLICT);
        }
        return mapper.readValue(record.getResponseBodyJson(), EndResponse.class);
      }
      records.delete(record);
      records.flush();
    }
    if (session.getStatus() == SessionStatus.ABANDONED) {
      // heartbeat·local-events와 같게 응답 없음으로 이미 끝난 세션은 별도 코드로 알려
      // 클라이언트가 최신 세션을 조회하게 한다. 버전 비교보다 먼저 판단해야 오래된 버전으로
      // 누른 종료도 같은 안내를 받는다. 종료 시간은 서버가 확정한 값만 남는다.
      throw ApiException.withDetails(ApiErrorCode.SESSION_ABANDONED,
          Map.of("currentStatus", SessionStatus.ABANDONED, "endReason", "HEARTBEAT_TIMEOUT"));
    }
    requireVersion(session, expectedVersion);
    if (session.getStatus() != SessionStatus.RUNNING
        && session.getStatus() != SessionStatus.PAUSED
        && session.getStatus() != SessionStatus.AUTO_PAUSED
        && session.getStatus() != SessionStatus.AWAITING_END_CONFIRMATION) {
      throw new ApiException(ApiErrorCode.SESSION_STATE_INVALID);
    }
    if (session.getStatus() == SessionStatus.RUNNING) {
      validatedActiveTime(session, finalActiveMs, now);
    } else if (finalActiveMs != session.getAccumulatedActiveMs()) {
      // 멈춘 구간은 시간이 증가하지 않는다. 재시작 복구 등도 저장 확정값만 사용한다.
      throw new ApiException(ApiErrorCode.VALIDATION_ERROR);
    }
    final Instant runningSince = session.getLastResumedAt();
    closeTargetWait(session, now);
    session.end(now, finalActiveMs);
    sessions.flush();
    // 종료와 같은 transaction에서 정리 작업만 등록한다. 생성은 worker가 비동기로 한다.
    learningSummaries.enqueue(session.getId(), now, runningSince);
    var response = new EndResponse(session.getStatus(), session.getVersion(),
        session.getAccumulatedActiveMs(), session.getTargetDurationMs(), session.getEndedAt());
    records.save(IdempotencyRecordEntity.create(user, scope, idempotencyKey, hash,
        (short) 200, mapper.writeValueAsString(response), now, now.plus(IDEMPOTENCY_RETENTION)));
    return response;
  }

  /** 확인 대기를 벗어나는 명령에서 대기 구간을 남긴다. 세션 값을 바꾸기 전에 호출한다. */
  private void closeTargetWait(LearningSessionEntity session, Instant now) {
    if (session.getStatus() == SessionStatus.AWAITING_END_CONFIRMATION
        && session.getLastResumedAt() != null) {
      targetWaits.save(SessionTargetWaitEntity.close(session, now));
    }
  }

  private long validatedPauseTime(LearningSessionEntity session, PauseRequest request,
      Instant now) {
    if (request.pauseReason() == PauseReason.APP_RESTART) {
      return session.getAccumulatedActiveMs();
    }
    return validatedActiveTime(session, request.accumulatedActiveMs(), now);
  }

  /** pause와 end가 같은 실행 구간 기준으로 누적값 감소·과다 증가를 거절한다. */
  private long validatedActiveTime(LearningSessionEntity session, long activeMs, Instant now) {
    if (session.getLastResumedAt() == null || activeMs < session.getAccumulatedActiveMs()) {
      throw new ApiException(ApiErrorCode.VALIDATION_ERROR);
    }
    long elapsed = Math.max(0, Duration.between(session.getLastResumedAt(), now).toMillis());
    long delta = activeMs - session.getAccumulatedAtResumeMs();
    if (delta > elapsed && delta - elapsed > CLOCK_TOLERANCE_MS) {
      throw new ApiException(ApiErrorCode.VALIDATION_ERROR);
    }
    return activeMs;
  }

  /** 인증된 실행 기기에서 명시적으로 요청할 때만 세션을 재개한다. */
  @Transactional
  public ResumeResponse resume(FocusOnPrincipal principal, String sessionId, String key,
      String versionHeader, ResumeRequest request) {
    requireDesktop(principal);
    UUID idempotencyKey = SessionService.parseKey(key);
    long expectedVersion = parseVersion(versionHeader);
    var user = users.findByIdForUpdate(principal.userId())
        .orElseThrow(() -> new ApiException(ApiErrorCode.AUTH_RELOGIN_REQUIRED));
    var session = findOwnedSession(principal, sessionId);
    String hash = SessionService.requestHash(principal.deviceId() + ":" + sessionId + ":"
        + expectedVersion + ":" + mapper.writeValueAsString(request));
    Instant now = Instant.now();
    var previous = records.findByUserIdAndScopeAndIdempotencyKey(user.getId(), RESUME_SCOPE,
        idempotencyKey);
    if (previous.isPresent()) {
      var record = previous.get();
      if (record.getExpiresAt().isAfter(now)) {
        if (!record.getRequestHash().equals(hash)) {
          throw new ApiException(ApiErrorCode.IDEMPOTENCY_CONFLICT);
        }
        return mapper.readValue(record.getResponseBodyJson(), ResumeResponse.class);
      }
      records.delete(record);
      records.flush();
    }
    requireVersion(session, expectedVersion);
    if (session.getStatus() != SessionStatus.PAUSED
        && session.getStatus() != SessionStatus.AUTO_PAUSED) {
      throw new ApiException(ApiErrorCode.SESSION_STATE_INVALID);
    }
    var steps = onboarding.get(principal, null).steps();
    if (!steps.extensionLinked() || !steps.requiredConsentsCompleted()
        || !request.readiness().screenAnalysisReady()) {
      throw ApiException.resumeRequirementMissing();
    }
    session.resume(now);
    sessions.flush();
    pauses.close(session.getId(), now);
    var response = new ResumeResponse(session.getStatus(), session.getVersion(), now);
    records.save(IdempotencyRecordEntity.create(user, RESUME_SCOPE, idempotencyKey, hash,
        (short) 200, mapper.writeValueAsString(response), now, now.plus(IDEMPOTENCY_RETENTION)));
    return response;
  }

  private void requireDesktop(FocusOnPrincipal principal) {
    if (principal.deviceType() != DeviceType.DESKTOP) {
      throw new ApiException(ApiErrorCode.AUTH_RELOGIN_REQUIRED);
    }
  }

  private LearningSessionEntity findOwnedSession(FocusOnPrincipal principal, String id) {
    return findOwnedSession(principal, id, false);
  }

  /**
   * allowRevokedRunner가 true이면 실행 기기가 더 이상 활성이 아닐 때(폐기·로그아웃) 같은 사용자의
   * 다른 Desktop도 세션을 다룰 수 있다. 실행 기기가 활성이면 기존처럼 404로 숨긴다.
   */
  private LearningSessionEntity findOwnedSession(FocusOnPrincipal principal, String id,
      boolean allowRevokedRunner) {
    long sessionId;
    try {
      sessionId = Long.parseLong(id);
      if (sessionId <= 0) {
        throw new NumberFormatException();
      }
    } catch (NumberFormatException exception) {
      throw new ApiException(ApiErrorCode.SESSION_NOT_FOUND);
    }
    var session = sessions.findByIdAndUserId(sessionId, principal.userId())
        .orElseThrow(() -> new ApiException(ApiErrorCode.SESSION_NOT_FOUND));
    var runner = session.getRunnerDevice();
    boolean runnerGone = allowRevokedRunner
        && runner.getStatus()
            != com.capstone.backend.auth.persistence.UserDeviceEntity.Status.ACTIVE;
    if (!runner.getId().equals(principal.deviceId()) && !runnerGone) {
      throw new ApiException(ApiErrorCode.SESSION_NOT_FOUND);
    }
    return session;
  }

  private long parseVersion(String value) {
    try {
      long version = Long.parseLong(value);
      if (version < 0) {
        throw new NumberFormatException();
      }
      return version;
    } catch (NumberFormatException exception) {
      throw new ApiException(ApiErrorCode.VALIDATION_ERROR);
    }
  }

  private void requireVersion(LearningSessionEntity session, long version) {
    if (session.getVersion() != version) {
      throw ApiException.withDetails(ApiErrorCode.SESSION_VERSION_CONFLICT,
          Map.of("currentStatus", session.getStatus(), "currentVersion", session.getVersion()));
    }
  }
}
