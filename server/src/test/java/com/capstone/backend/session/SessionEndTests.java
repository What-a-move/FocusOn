package com.capstone.backend.session;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.capstone.backend.auth.dto.AuthDtos.DesktopDevice;
import com.capstone.backend.auth.dto.AuthDtos.GoogleExchangeRequest;
import com.capstone.backend.auth.dto.AuthDtos.LoginResponse;
import com.capstone.backend.auth.persistence.UserEntity.OnboardingStatus;
import com.capstone.backend.auth.service.GoogleOauthClient;
import com.capstone.backend.auth.service.LoginService;
import com.capstone.backend.common.api.RequestIdFilter;
import com.capstone.backend.report.dto.LearningSummaryResponse;
import com.capstone.backend.report.persistence.LearningReviewEvidenceEntity;
import com.capstone.backend.report.persistence.LearningReviewEvidenceRepository;
import com.capstone.backend.report.service.LearningSummaryAiClient;
import com.capstone.backend.report.service.LearningSummaryWorker;
import com.capstone.backend.session.persistence.LearningSessionRepository;
import com.capstone.backend.user.service.OnboardingReadinessService;
import com.capstone.backend.user.service.OnboardingReadinessService.Readiness;
import com.capstone.backend.user.service.OnboardingReadinessService.Steps;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.ObjectMapper;

/** HTTP 요청을 통해 시작, 재시도 및 사용자 분리를 확인한다. */
@SpringBootTest
@ActiveProfiles({"local", "test"})
class SessionEndTests {
  @Autowired private WebApplicationContext context;
  @Autowired private LoginService login;
  @Autowired private ObjectMapper json;
  @Autowired private LearningSessionRepository sessions;
  @Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;
  @Autowired private com.capstone.backend.session.service.SessionCommandService commands;
  @MockitoBean private GoogleOauthClient google;
  @MockitoBean private OnboardingReadinessService onboarding;
  @MockitoBean private LearningSummaryAiClient ai;
  @Autowired private LearningSummaryWorker worker;
  @Autowired private LearningReviewEvidenceRepository evidences;
  @Autowired private org.springframework.transaction.PlatformTransactionManager transactions;
  private MockMvc mvc;
  /** worker가 재는 경과 시간이다. 기본은 멈춰 있어 processDue에 넘긴 시각이 그대로 쓰인다. */
  private final java.util.concurrent.atomic.AtomicLong ticks =
      new java.util.concurrent.atomic.AtomicLong();

  @org.junit.jupiter.api.AfterEach
  void restoreTicker() {
    org.springframework.test.util.ReflectionTestUtils.setField(worker, "ticker",
        (java.util.function.LongSupplier) System::nanoTime);
  }

  @BeforeEach
  void setUp() {
    org.springframework.test.util.ReflectionTestUtils.setField(worker, "ticker",
        (java.util.function.LongSupplier) ticks::get);
    mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
        .addFilters(new RequestIdFilter()).build();
    when(google.exchange(any())).thenAnswer(invocation -> "session-" + UUID.randomUUID());
    when(onboarding.get(any(), isNull())).thenReturn(new Readiness(OnboardingStatus.COMPLETED,
        "COMPLETED", new Steps(true, true, true, true, true)));
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(strings = {
      "RUNNING", "PAUSED", "AUTO_PAUSED", "AWAITING_END_CONFIRMATION"
  })
  void endPreservesConfirmedTimeAndReleasesActiveSlot(String state) throws Exception {
    var fixture = started();
    jdbc.update("UPDATE learning_sessions SET status = ?, accumulated_active_ms = 1234"
        + " WHERE id = ?",
        state, Long.valueOf(fixture.id()));
    String key = UUID.randomUUID().toString();
    String first = end(fixture, key, fixture.version()).andExpect(status().isOk())
        .andExpect(jsonPath("$.data.status").value("ENDED"))
        .andExpect(jsonPath("$.data.accumulatedActiveMs").value(1234))
        .andExpect(jsonPath("$.data.targetDurationMs").value(1800000))
        .andExpect(jsonPath("$.data.version").value(fixture.version() + 1))
        .andExpect(jsonPath("$.data.endedAt").isString())
        .andReturn().getResponse().getContentAsString();
    String replay = end(fixture, key, fixture.version()).andExpect(status().isOk())
        .andReturn().getResponse().getContentAsString();
    org.junit.jupiter.api.Assertions.assertEquals(json.readTree(first), json.readTree(replay));
    var stored = sessions.findById(Long.valueOf(fixture.id())).orElseThrow();
    org.junit.jupiter.api.Assertions.assertEquals("USER_ACTION", stored.getEndReason());
    org.junit.jupiter.api.Assertions.assertNull(stored.getLastResumedAt());
    org.junit.jupiter.api.Assertions.assertNotNull(stored.getEndedAt());
    mvc.perform(get("/api/v1/sessions/active").header("Authorization", fixture.token()))
        .andExpect(status().isNoContent());
    end(fixture, key, fixture.version() + 1).andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_CONFLICT"));
    end(fixture, UUID.randomUUID().toString(), fixture.version()).andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("SESSION_VERSION_CONFLICT"));
    end(fixture, UUID.randomUUID().toString(), fixture.version() + 1)
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("SESSION_STATE_INVALID"));
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(strings = {"ENDED", "ENDING"})
  void terminalAndInProgressEndStatesCannotBeChanged(String state) throws Exception {
    var fixture = started();
    jdbc.update("UPDATE learning_sessions SET status = ? WHERE id = ?",
        state, Long.valueOf(fixture.id()));
    end(fixture, UUID.randomUUID().toString(), fixture.version())
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("SESSION_STATE_INVALID"));
    org.junit.jupiter.api.Assertions.assertEquals(state,
        sessions.findById(Long.valueOf(fixture.id())).orElseThrow().getStatus().name());
  }

  /** 서버가 이미 무신호로 끝낸 세션은 heartbeat와 같은 코드로 알리고 되살리지 않는다. */
  @Test
  void endingAbandonedSessionReturnsAbandonedAndKeepsServerState() throws Exception {
    var fixture = started();
    jdbc.update("UPDATE learning_sessions SET status='ABANDONED',end_reason='HEARTBEAT_TIMEOUT',"
        + "ended_at=now(),accumulated_active_ms=4321,last_resumed_at=NULL WHERE id=?",
        Long.valueOf(fixture.id()));
    long version = sessions.findById(Long.valueOf(fixture.id())).orElseThrow().getVersion();
    // 오래된 version으로 누른 종료도 같은 안내를 받는다.
    for (long sent : new long[] {version, fixture.version() + 7}) {
      end(fixture, UUID.randomUUID().toString(), sent).andExpect(status().isConflict())
          .andExpect(jsonPath("$.code").value("SESSION_ABANDONED"))
          .andExpect(jsonPath("$.retryable").value(false))
          .andExpect(jsonPath("$.details.currentStatus").value("ABANDONED"))
          .andExpect(jsonPath("$.details.endReason").value("HEARTBEAT_TIMEOUT"));
    }
    var stored = sessions.findById(Long.valueOf(fixture.id())).orElseThrow();
    org.junit.jupiter.api.Assertions.assertEquals("ABANDONED", stored.getStatus().name());
    org.junit.jupiter.api.Assertions.assertEquals("HEARTBEAT_TIMEOUT", stored.getEndReason());
    org.junit.jupiter.api.Assertions.assertEquals(4321, stored.getAccumulatedActiveMs());
    org.junit.jupiter.api.Assertions.assertEquals(version, stored.getVersion());
  }

  /** heartbeat가 저장한 누적값 이상으로만 종료할 수 있고 정상 값은 그 위로 확정된다. */
  @Test
  void endAfterHeartbeatKeepsSavedProgressAndAcceptsLaterFinalValue() throws Exception {
    var fixture = started();
    java.time.Instant resumed = java.time.Instant.now().minusSeconds(60);
    jdbc.update("UPDATE learning_sessions SET started_at=?,last_resumed_at=? WHERE id=?",
        java.sql.Timestamp.from(resumed), java.sql.Timestamp.from(resumed),
        Long.valueOf(fixture.id()));
    mvc.perform(post("/api/v1/sessions/" + fixture.id() + "/heartbeats")
            .header("Authorization", fixture.token()).header("X-Device-Id", fixture.deviceId())
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"clientObservedAt\":\"" + java.time.Instant.now()
                + "\",\"accumulatedActiveMs\":30000}"))
        .andExpect(status().isOk());
    var saved = sessions.findById(Long.valueOf(fixture.id())).orElseThrow();
    org.junit.jupiter.api.Assertions.assertEquals(30000, saved.getAccumulatedActiveMs());
    long version = saved.getVersion();
    // heartbeat가 이미 저장한 값보다 작은 최종값은 상태를 바꾸지 않고 거절한다.
    mvc.perform(post("/api/v1/sessions/" + fixture.id() + "/end")
            .header("Authorization", fixture.token())
            .header("Idempotency-Key", UUID.randomUUID()).header("If-Match-Version", version)
            .contentType(MediaType.APPLICATION_JSON).content("{\"accumulatedActiveMs\":29999}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    org.junit.jupiter.api.Assertions.assertEquals("RUNNING",
        sessions.findById(Long.valueOf(fixture.id())).orElseThrow().getStatus().name());
    mvc.perform(post("/api/v1/sessions/" + fixture.id() + "/end")
            .header("Authorization", fixture.token())
            .header("Idempotency-Key", UUID.randomUUID()).header("If-Match-Version", version)
            .contentType(MediaType.APPLICATION_JSON).content("{\"accumulatedActiveMs\":58000}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.data.status").value("ENDED"))
        .andExpect(jsonPath("$.data.accumulatedActiveMs").value(58000));
  }

  @Test
  void headersAuthenticationAndOwnershipAreRequired() throws Exception {
    var fixture = started();
    String path = "/api/v1/sessions/" + fixture.id() + "/end";
    mvc.perform(post(path)).andExpect(status().isUnauthorized());
    mvc.perform(post(path).header("Authorization", fixture.token()))
        .andExpect(status().isBadRequest());
    mvc.perform(post(path).header("Authorization", fixture.token())
            .header("Idempotency-Key", UUID.randomUUID()).header("If-Match-Version", "-1"))
        .andExpect(status().isBadRequest());
    var stranger = desktop("end-stranger-" + UUID.randomUUID());
    mvc.perform(post(path).header("Authorization", "Bearer " + stranger.accessToken())
            .header("Idempotency-Key", UUID.randomUUID()).header("If-Match-Version", 0)
            .contentType(MediaType.APPLICATION_JSON).content("{\"accumulatedActiveMs\":0}"))
        .andExpect(status().isNotFound());
    mvc.perform(post("/api/v1/sessions/missing/end").header("Authorization", fixture.token())
            .header("Idempotency-Key", UUID.randomUUID()).header("If-Match-Version", 0)
            .contentType(MediaType.APPLICATION_JSON).content("{\"accumulatedActiveMs\":0}"))
        .andExpect(status().isNotFound());
    org.junit.jupiter.api.Assertions.assertEquals("RUNNING",
        sessions.findById(Long.valueOf(fixture.id())).orElseThrow().getStatus().name());
  }

  @Test
  void extensionAndAnotherDesktopCannotEndRunnerSession() throws Exception {
    var fixture = started();
    var session = sessions.findById(Long.valueOf(fixture.id())).orElseThrow();
    long userId = session.getUser().getId();
    long deviceId = session.getRunnerDevice().getId();
    var extension = new com.capstone.backend.auth.security.FocusOnPrincipal(userId,
        deviceId, 1,
        com.capstone.backend.auth.persistence.UserDeviceEntity.DeviceType.CHROME_EXTENSION);
    var rejected = org.junit.jupiter.api.Assertions.assertThrows(
        com.capstone.backend.common.api.ApiException.class,
        () -> commands.end(extension, fixture.id(), UUID.randomUUID().toString(), "0",
            new com.capstone.backend.session.dto.SessionDtos.EndRequest(
                java.math.BigDecimal.ZERO)));
    org.junit.jupiter.api.Assertions.assertEquals(
        com.capstone.backend.common.api.ApiErrorCode.AUTH_RELOGIN_REQUIRED, rejected.code());
    var otherDesktop = new com.capstone.backend.auth.security.FocusOnPrincipal(userId,
        deviceId + 10000, 1,
        com.capstone.backend.auth.persistence.UserDeviceEntity.DeviceType.DESKTOP);
    var missing = org.junit.jupiter.api.Assertions.assertThrows(
        com.capstone.backend.common.api.ApiException.class,
        () -> commands.end(otherDesktop, fixture.id(), UUID.randomUUID().toString(), "0",
            new com.capstone.backend.session.dto.SessionDtos.EndRequest(
                java.math.BigDecimal.ZERO)));
    org.junit.jupiter.api.Assertions.assertEquals(
        com.capstone.backend.common.api.ApiErrorCode.SESSION_NOT_FOUND, missing.code());
  }

  /** 원래 실행 기기가 폐기됐다면 같은 계정의 다른 Desktop이 종료할 수 있고, 다른 사용자는 여전히 막는다. */
  @Test
  void anotherDesktopOfSameUserCanEndSessionWhenRunnerDeviceIsRevoked() throws Exception {
    var fixture = started();
    var session = sessions.findById(Long.valueOf(fixture.id())).orElseThrow();
    long userId = session.getUser().getId();
    long runnerId = session.getRunnerDevice().getId();
    var otherDesktop = new com.capstone.backend.auth.security.FocusOnPrincipal(userId,
        runnerId + 10000, 1,
        com.capstone.backend.auth.persistence.UserDeviceEntity.DeviceType.DESKTOP);
    var foreignUser = new com.capstone.backend.auth.security.FocusOnPrincipal(userId + 10000,
        runnerId + 10000, 1,
        com.capstone.backend.auth.persistence.UserDeviceEntity.DeviceType.DESKTOP);
    var body = new com.capstone.backend.session.dto.SessionDtos.EndRequest(
        java.math.BigDecimal.ZERO);
    // 실행 기기가 아직 활성이면 기존처럼 404다.
    org.junit.jupiter.api.Assertions.assertEquals(
        com.capstone.backend.common.api.ApiErrorCode.SESSION_NOT_FOUND,
        org.junit.jupiter.api.Assertions.assertThrows(
            com.capstone.backend.common.api.ApiException.class,
            () -> commands.end(otherDesktop, fixture.id(), UUID.randomUUID().toString(),
                Long.toString(fixture.version()), body)).code());
    jdbc.update("UPDATE user_devices SET status = 'REVOKED', revoked_at = CURRENT_TIMESTAMP"
        + " WHERE id = ?", runnerId);
    // 다른 사용자는 폐기된 실행 기기가 있어도 세션에 접근하지 못한다.
    org.junit.jupiter.api.Assertions.assertThrows(
            com.capstone.backend.common.api.ApiException.class,
            () -> commands.end(foreignUser, fixture.id(), UUID.randomUUID().toString(),
                Long.toString(fixture.version()), body));
    var ended = commands.end(otherDesktop, fixture.id(), UUID.randomUUID().toString(),
        Long.toString(fixture.version()), body);
    org.junit.jupiter.api.Assertions.assertEquals(
        com.capstone.backend.session.persistence.SessionStatus.ENDED, ended.status());
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(strings = {"different", "same", "resume"})
  void simultaneousCommandsMaintainOneTransition(String mode) throws Exception {
    var fixture = started();
    if (mode.equals("resume")) {
      jdbc.update("UPDATE learning_sessions SET status = 'PAUSED' WHERE id = ?",
          Long.valueOf(fixture.id()));
    }
    String sharedKey = UUID.randomUUID().toString();
    var ready = new CountDownLatch(2);
    var start = new CountDownLatch(1);
    try (var executor = Executors.newFixedThreadPool(2)) {
      var requests = java.util.stream.IntStream.range(0, 2).mapToObj(i -> executor.submit(() -> {
        ready.countDown();
        if (!start.await(10, TimeUnit.SECONDS)) {
          throw new AssertionError("start timeout");
        }
        if (mode.equals("resume") && i == 1) {
          return mvc.perform(post("/api/v1/sessions/" + fixture.id() + "/resume")
                  .header("Authorization", fixture.token())
                  .header("Idempotency-Key", UUID.randomUUID())
                  .header("If-Match-Version", fixture.version())
                  .contentType(MediaType.APPLICATION_JSON)
                  .content("{\"readiness\":{\"screenAnalysisReady\":true}}"))
              .andReturn().getResponse().getStatus();
        }
        if (mode.equals("resume")) {
          return mvc.perform(post("/api/v1/sessions/" + fixture.id() + "/end")
                  .header("Authorization", fixture.token())
                  .header("Idempotency-Key", sharedKey)
                  .header("If-Match-Version", fixture.version())
                  .contentType(MediaType.APPLICATION_JSON)
                  .content("{\"accumulatedActiveMs\":0}"))
              .andReturn().getResponse().getStatus();
        }
        return end(fixture, mode.equals("same") ? sharedKey : UUID.randomUUID().toString(),
            fixture.version())
            .andReturn().getResponse().getStatus();
      })).toList();
      org.junit.jupiter.api.Assertions.assertTrue(ready.await(10, TimeUnit.SECONDS));
      start.countDown();
      var results = new java.util.ArrayList<Integer>();
      for (var request : requests) {
        results.add(request.get(20, TimeUnit.SECONDS));
      }
      java.util.Collections.sort(results);
      org.junit.jupiter.api.Assertions.assertEquals(mode.equals("same")
          ? java.util.List.of(200, 200) : java.util.List.of(200, 409), results);
    }
    org.junit.jupiter.api.Assertions.assertEquals(fixture.version() + 1,
        sessions.findById(Long.valueOf(fixture.id())).orElseThrow().getVersion());
  }

  @Test
  void runningThirtyMinutesIsSavedAndReplayedWithoutTimeLoss() throws Exception {
    var fixture = started();
    jdbc.update("UPDATE learning_sessions SET last_resumed_at = ? WHERE id = ?",
        java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1800)),
        Long.valueOf(fixture.id()));
    String key = UUID.randomUUID().toString();
    for (int attempt = 0; attempt < 2; attempt++) {
      mvc.perform(post("/api/v1/sessions/" + fixture.id() + "/end")
              .header("Authorization", fixture.token()).header("Idempotency-Key", key)
              .header("If-Match-Version", fixture.version()).contentType(MediaType.APPLICATION_JSON)
              .content("{\"accumulatedActiveMs\":1800000}"))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.data.accumulatedActiveMs").value(1800000));
    }
    org.junit.jupiter.api.Assertions.assertEquals(1800000,
        sessions.findById(Long.valueOf(fixture.id())).orElseThrow().getAccumulatedActiveMs());
    mvc.perform(post("/api/v1/sessions/" + fixture.id() + "/end")
            .header("Authorization", fixture.token()).header("Idempotency-Key", key)
            .header("If-Match-Version", fixture.version()).contentType(MediaType.APPLICATION_JSON)
            .content("{\"accumulatedActiveMs\":1799999}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_CONFLICT"));
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(strings = {
      "", "{}", "{\"accumulatedActiveMs\":null}", "{\"accumulatedActiveMs\":-1}",
      "{\"accumulatedActiveMs\":1.5}", "{\"accumulatedActiveMs\":9223372036854775808}",
      "{\"accumulatedActiveMs\":1800000}"
  })
  void invalidFinalTimeCannotCommitEnd(String body) throws Exception {
    var fixture = started();
    mvc.perform(post("/api/v1/sessions/" + fixture.id() + "/end")
            .header("Authorization", fixture.token()).header("Idempotency-Key", UUID.randomUUID())
            .header("If-Match-Version", fixture.version()).contentType(MediaType.APPLICATION_JSON)
            .content(body)).andExpect(status().isBadRequest());
    var stored = sessions.findById(Long.valueOf(fixture.id())).orElseThrow();
    org.junit.jupiter.api.Assertions.assertEquals("RUNNING", stored.getStatus().name());
    org.junit.jupiter.api.Assertions.assertNull(stored.getEndedAt());
    org.junit.jupiter.api.Assertions.assertEquals(0, stored.getAccumulatedActiveMs());
    org.junit.jupiter.api.Assertions.assertEquals(fixture.version(), stored.getVersion());
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(strings = {"RUNNING", "PAUSED", "AUTO_PAUSED"})
  void finalTimeCannotDecreaseOrIncreaseWhilePaused(String state) throws Exception {
    var fixture = started();
    jdbc.update("UPDATE learning_sessions SET status = ?, accumulated_active_ms = 2000"
        + " WHERE id = ?", state, Long.valueOf(fixture.id()));
    end(fixture, UUID.randomUUID().toString(), fixture.version())
        .andExpect(status().isBadRequest());
    if (!state.equals("RUNNING")) {
      jdbc.update("UPDATE learning_sessions SET accumulated_active_ms = 1000 WHERE id = ?",
          Long.valueOf(fixture.id()));
      end(fixture, UUID.randomUUID().toString(), fixture.version())
          .andExpect(status().isBadRequest());
    }
    org.junit.jupiter.api.Assertions.assertEquals(state,
        sessions.findById(Long.valueOf(fixture.id())).orElseThrow().getStatus().name());
  }

  @Test
  void endQueuesSummaryAndWorkerFinishesInsufficientWithoutCallingAi() throws Exception {
    var ended = ended();
    String path = "/api/v1/sessions/" + ended.fixture().id() + "/learning-summary";
    mvc.perform(get(path).header("Authorization", ended.fixture().token()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.learningSummaryStatus").value("QUEUED"));
    // 입력 마감(종료 30초) 전에는 점유하지 않는다.
    worker.processDue(ended.endedAt().plusSeconds(29));
    assertSummary(ended, "QUEUED", 0);
    insertEvidence(ended, "트랜잭션 격리 수준", "a");
    worker.processDue(ended.endedAt().plusSeconds(31));
    assertSummary(ended, "INSUFFICIENT_DATA", 1);
    org.mockito.Mockito.verify(ai, org.mockito.Mockito.never()).submit(
        org.mockito.ArgumentMatchers.eq(Long.parseLong(ended.fixture().id())), any(), any(), any());
    mvc.perform(get(path).header("Authorization", ended.fixture().token()))
        .andExpect(jsonPath("$.data.learningSummaryStatus").value("INSUFFICIENT_DATA"))
        .andExpect(jsonPath("$.data.overview").isEmpty());
  }

  /** AI 호출 중 동의를 철회하면 그 시도는 READY를 저장하지 못하고 근거도 지워진다(#415). */
  @Test
  void withdrawalDuringAiCallPreventsReady() throws Exception {
    var ended = ended();
    insertEvidence(ended, "트랜잭션 격리 수준", "a");
    insertEvidence(ended, "MVCC 스냅샷", "b");
    when(ai.submit(org.mockito.ArgumentMatchers.anyLong(), any(), any(), any()))
        .thenReturn(pending(() -> {
          org.junit.jupiter.api.Assertions.assertFalse(
              TransactionSynchronizationManager.isActualTransactionActive());
          updateConsent(ended.fixture(), "SCREEN_ANALYSIS", false);
          return new LearningSummaryAiClient.Draft("격리 수준을 살펴봤어요.",
              java.util.List.of(new LearningSummaryResponse.KeyConcept("MVCC",
                  "버전으로 동시 읽기를 처리합니다.", "스냅샷 동작을 확인")),
              "다시 살펴보세요.", "summary-v1");
        }));
    worker.processDue(ended.endedAt().plusSeconds(31));
    assertSummary(ended, "INSUFFICIENT_DATA", 1);
    org.junit.jupiter.api.Assertions.assertEquals(0, jdbc.queryForObject(
        "SELECT count(*) FROM learning_review_evidences WHERE session_id = ?", Integer.class,
        Long.valueOf(ended.fixture().id())));
  }

  @Test
  void twoDistinctEvidencesProduceReadySummaryFromAiDraft() throws Exception {
    var ended = ended();
    insertEvidence(ended, "트랜잭션 격리 수준", "a");
    insertEvidence(ended, "MVCC 스냅샷", "b");
    when(ai.submit(org.mockito.ArgumentMatchers.anyLong(), any(), any(), any()))
        .thenReturn(pending(() -> new LearningSummaryAiClient.Draft("격리 수준과 스냅샷을 살펴봤어요.",
            java.util.List.of(new LearningSummaryResponse.KeyConcept("MVCC",
                "버전으로 동시 읽기를 처리합니다.", "스냅샷 동작을 확인")),
            "MVCC 스냅샷부터 다시 살펴보세요.", "summary-v1")));
    worker.processDue(ended.endedAt().plusSeconds(31));
    assertSummary(ended, "READY", 1);
    var input = org.mockito.ArgumentCaptor.forClass(java.util.List.class);
    org.mockito.Mockito.verify(ai).submit(
        org.mockito.ArgumentMatchers.eq(Long.parseLong(ended.fixture().id())),
        org.mockito.ArgumentMatchers.eq("종료 검증"), input.capture(), any());
    org.junit.jupiter.api.Assertions.assertEquals(2, input.getValue().size());
    mvc.perform(get("/api/v1/sessions/" + ended.fixture().id() + "/learning-summary")
            .header("Authorization", ended.fixture().token()))
        .andExpect(jsonPath("$.data.learningSummaryStatus").value("READY"))
        .andExpect(jsonPath("$.data.overview").value("격리 수준과 스냅샷을 살펴봤어요."))
        .andExpect(jsonPath("$.data.keyConcepts[0].name").value("MVCC"));
    // 끝난 작업은 다시 점유하지 않는다.
    worker.processDue(ended.endedAt().plusSeconds(600));
    org.mockito.Mockito.verify(ai, org.mockito.Mockito.times(1)).submit(
        org.mockito.ArgumentMatchers.eq(Long.parseLong(ended.fixture().id())), any(), any(), any());
  }

  @Test
  void aiFailuresRetryAfterOneAndFiveMinutesThenFail() throws Exception {
    var ended = ended();
    insertEvidence(ended, "인덱스 범위 스캔", "a");
    insertEvidence(ended, "커버링 인덱스", "b");
    when(ai.submit(org.mockito.ArgumentMatchers.anyLong(), any(), any(), any()))
        .thenReturn(pending(() -> {
          throw new LearningSummaryAiClient.AiFailure("AI_TIMEOUT");
        }));
    java.time.Instant first = ended.endedAt().plusSeconds(31);
    worker.processDue(first);
    assertSummary(ended, "QUEUED", 1);
    // 1분이 지나기 전에는 다시 부르지 않는다.
    worker.processDue(first.plusSeconds(59));
    assertSummary(ended, "QUEUED", 1);
    worker.processDue(first.plusSeconds(60));
    assertSummary(ended, "QUEUED", 2);
    worker.processDue(first.plusSeconds(60 + 299));
    assertSummary(ended, "QUEUED", 2);
    worker.processDue(first.plusSeconds(60 + 300));
    assertSummary(ended, "FAILED", 3);
    org.junit.jupiter.api.Assertions.assertEquals("AI_TIMEOUT", jdbc.queryForObject(
        "SELECT error_code FROM learning_summaries WHERE session_id = ?", String.class,
        Long.valueOf(ended.fixture().id())));
    worker.processDue(first.plusSeconds(3600));
    org.mockito.Mockito.verify(ai, org.mockito.Mockito.times(3)).submit(
        org.mockito.ArgumentMatchers.eq(Long.parseLong(ended.fixture().id())), any(), any(), any());
  }

  /** AI 근거 부족은 INSUFFICIENT_DATA로, 입력 거절(422)은 재시도 없이 FAILED로 끝난다(#416). */
  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.CsvSource({
      "AI_INSUFFICIENT_DATA, INSUFFICIENT_DATA", "AI_INVALID_INPUT, FAILED"})
  void aiTerminalOutcomesAreNotRetried(String code, String expected) throws Exception {
    var ended = ended();
    insertEvidence(ended, "인덱스 범위 스캔", "a");
    insertEvidence(ended, "커버링 인덱스", "b");
    when(ai.submit(org.mockito.ArgumentMatchers.anyLong(), any(), any(), any()))
        .thenReturn(pending(() -> {
          throw new LearningSummaryAiClient.AiFailure(code);
        }));
    java.time.Instant first = ended.endedAt().plusSeconds(31);
    worker.processDue(first);
    assertSummary(ended, expected, 1);
    worker.processDue(first.plusSeconds(3600));
    org.mockito.Mockito.verify(ai, org.mockito.Mockito.times(1)).submit(
        org.mockito.ArgumentMatchers.eq(Long.parseLong(ended.fixture().id())), any(), any(), any());
  }

  /** AI 호출이 21초 걸려 실패하면 1분 재시도는 실패 시각부터 센다. */
  @Test
  void retryDelayStartsWhenAttemptFails() throws Exception {
    var ended = ended();
    long id = Long.parseLong(ended.fixture().id());
    insertEvidence(ended, "인덱스 범위 스캔", "a");
    insertEvidence(ended, "커버링 인덱스", "b");
    when(ai.submit(org.mockito.ArgumentMatchers.anyLong(), any(), any(), any()))
        .thenAnswer(invocation -> pending(() -> {
          if (invocation.<Long>getArgument(0) == id) {
            ticks.addAndGet(TimeUnit.SECONDS.toNanos(21));
          }
          throw new LearningSummaryAiClient.AiFailure("AI_TIMEOUT");
        }));
    java.time.Instant first = ended.endedAt().plusSeconds(31);
    worker.processDue(first);
    assertSummary(ended, "QUEUED", 1);
    org.junit.jupiter.api.Assertions.assertEquals(first.plusSeconds(21 + 60),
        jdbc.queryForObject("SELECT next_attempt_at FROM learning_summaries WHERE session_id = ?",
            java.sql.Timestamp.class, id).toInstant());
    worker.processDue(first.plusSeconds(80));
    assertSummary(ended, "QUEUED", 1);
    worker.processDue(first.plusSeconds(81));
    assertSummary(ended, "QUEUED", 2);
  }

  /** 앞선 작업의 AI 호출이 길어져도 뒤 작업은 자기 점유 시각부터 lease 60초를 받는다. */
  @Test
  void laterJobGetsFullLeaseFromItsClaimTime() throws Exception {
    var slow = ended();
    var later = ended();
    long slowId = Long.parseLong(slow.fixture().id());
    long laterId = Long.parseLong(later.fixture().id());
    for (var each : java.util.List.of(slow, later)) {
      insertEvidence(each, "트랜잭션 격리 수준", "a");
      insertEvidence(each, "MVCC 스냅샷", "b");
    }
    var leases = new java.util.concurrent.ConcurrentHashMap<Long, java.time.Instant>();
    var offsets = new java.util.concurrent.ConcurrentHashMap<Long, Long>();
    when(ai.submit(org.mockito.ArgumentMatchers.anyLong(), any(), any(), any()))
        .thenAnswer(invocation -> pending(() -> {
          long session = invocation.getArgument(0);
          if (session == slowId || session == laterId) {
            leases.put(session, jdbc.queryForObject(
                "SELECT lease_until FROM learning_summaries WHERE session_id = ?",
                java.sql.Timestamp.class, session).toInstant());
            offsets.put(session, ticks.get());
          }
          if (session == slowId) {
            ticks.addAndGet(TimeUnit.SECONDS.toNanos(63));
          }
          throw new LearningSummaryAiClient.AiFailure("AI_TIMEOUT");
        }));
    java.time.Instant now = later.endedAt().plusSeconds(31);
    worker.processDue(now);
    org.junit.jupiter.api.Assertions.assertEquals(2, leases.size());
    for (long session : java.util.List.of(slowId, laterId)) {
      // 각 작업의 lease는 그 작업을 점유한 시각(now + 그때까지 흐른 시간) + 60초다.
      org.junit.jupiter.api.Assertions.assertEquals(
          now.plusNanos(offsets.get(session)).plusSeconds(60), leases.get(session));
    }
    org.junit.jupiter.api.Assertions.assertTrue(leases.values().stream()
        .anyMatch(lease -> lease.equals(now.plusSeconds(63 + 60))));
  }

  @Test
  void sensitiveOrOversizedDraftIsDiscardedAndRetried() throws Exception {
    var ended = ended();
    insertEvidence(ended, "OAuth 인가 코드 흐름", "a");
    insertEvidence(ended, "PKCE 검증", "b");
    when(ai.submit(org.mockito.ArgumentMatchers.anyLong(), any(), any(), any()))
        .thenReturn(pending(() -> new LearningSummaryAiClient.Draft("자세한 내용은 https://example.com 참고",
            java.util.List.of(), "다시 보기", "summary-v1")));
    worker.processDue(ended.endedAt().plusSeconds(31));
    assertSummary(ended, "QUEUED", 1);
    org.junit.jupiter.api.Assertions.assertEquals("OUTPUT_SENSITIVE", jdbc.queryForObject(
        "SELECT error_code FROM learning_summaries WHERE session_id = ?", String.class,
        Long.valueOf(ended.fixture().id())));
    org.junit.jupiter.api.Assertions.assertNull(jdbc.queryForObject(
        "SELECT overview FROM learning_summaries WHERE session_id = ?", String.class,
        Long.valueOf(ended.fixture().id())));
  }

  @Test
  void expiredLeaseIsReclaimedOnceAndLastAttemptLeaseFails() throws Exception {
    var ended = ended();
    long id = Long.parseLong(ended.fixture().id());
    java.time.Instant now = ended.endedAt().plusSeconds(120);
    // worker가 GENERATING 중에 멈춘 상황: lease가 끝나면 다음 시도로 다시 점유한다.
    jdbc.update("UPDATE learning_summaries SET summary_status = 'GENERATING', attempt_count = 1, "
        + "lease_until = ? WHERE session_id = ?", java.sql.Timestamp.from(now.minusSeconds(1)), id);
    worker.processDue(now);
    assertSummary(ended, "INSUFFICIENT_DATA", 2);
    var other = ended();
    jdbc.update("UPDATE learning_summaries SET summary_status = 'GENERATING', attempt_count = 3, "
        + "lease_until = ? WHERE session_id = ?", java.sql.Timestamp.from(now.minusSeconds(1)),
        Long.valueOf(other.fixture().id()));
    worker.processDue(now);
    assertSummary(other, "FAILED", 3);
  }

  @Test
  void targetWaitIsStoredOnExtendAndEndAndLeftOutOfActivity() throws Exception {
    var fixture = started();
    long id = Long.parseLong(fixture.id());
    // 40분 전에 시작해 목표 30분에 닿은 뒤 10분을 기다린 세션이다.
    var runningSince = java.time.Instant.now().minusSeconds(2400)
        .truncatedTo(java.time.temporal.ChronoUnit.MICROS);
    jdbc.update("UPDATE learning_sessions SET status = 'AWAITING_END_CONFIRMATION', "
        + "accumulated_active_ms = 1800000, last_resumed_at = ?, started_at = ? WHERE id = ?",
        java.sql.Timestamp.from(runningSince), java.sql.Timestamp.from(runningSince), id);
    mvc.perform(post("/api/v1/sessions/" + id + "/extend")
            .header("Authorization", fixture.token())
            .header("Idempotency-Key", UUID.randomUUID())
            .header("If-Match-Version", fixture.version())
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"additionalDurationMs\":600000}"))
        .andExpect(status().isOk());
    var first = jdbc.queryForMap(
        "SELECT started_at, ended_at FROM session_target_waits WHERE session_id = ?", id);
    org.junit.jupiter.api.Assertions.assertEquals(runningSince.plusSeconds(1800),
        ((java.time.OffsetDateTime) toOffset(first.get("started_at"))).toInstant());

    // 연장 뒤 10분을 더 진행해 새 목표 40분에 닿고, 기다리다가 끝낸다.
    var secondRunning = java.time.Instant.now().minusSeconds(900)
        .truncatedTo(java.time.temporal.ChronoUnit.MICROS);
    jdbc.update("UPDATE learning_sessions SET status = 'AWAITING_END_CONFIRMATION', "
        + "accumulated_active_ms = 2400000, last_resumed_at = ? WHERE id = ?",
        java.sql.Timestamp.from(secondRunning), id);
    long version = sessions.findById(id).orElseThrow().getVersion();
    mvc.perform(post("/api/v1/sessions/" + id + "/end")
            .header("Authorization", fixture.token())
            .header("Idempotency-Key", UUID.randomUUID())
            .header("If-Match-Version", version).contentType(MediaType.APPLICATION_JSON)
            .content("{\"accumulatedActiveMs\":2400000}"))
        .andExpect(status().isOk());
    // 두 번째 대기는 이번 실행 구간에서 늘어난 10분이 끝난 시각에 시작한다.
    var second = jdbc.queryForMap("SELECT started_at FROM session_target_waits "
        + "WHERE session_id = ? ORDER BY id DESC LIMIT 1", id);
    org.junit.jupiter.api.Assertions.assertEquals(secondRunning.plusSeconds(600),
        ((java.time.OffsetDateTime) toOffset(second.get("started_at"))).toInstant());
    mvc.perform(get("/api/v1/sessions/" + id + "/summary")
            .header("Authorization", fixture.token())
            .header("X-Device-Id", fixture.deviceId()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.waitingIntervals.length()").value(2));
    // 일시정지 목록과 멈춤 횟수에는 넣지 않는다.
    org.junit.jupiter.api.Assertions.assertEquals(0, jdbc.queryForObject(
        "SELECT count(*) FROM session_pauses WHERE session_id = ?", Integer.class, id));
  }

  private static Object toOffset(Object value) {
    return value instanceof java.sql.Timestamp stamp
        ? stamp.toInstant().atOffset(java.time.ZoneOffset.UTC) : value;
  }

  private Ended ended() throws Exception {
    var fixture = started();
    for (String type : java.util.List.of("TERMS_OF_SERVICE", "PRIVACY_POLICY", "SCREEN_ANALYSIS")) {
      updateConsent(fixture, type, true);
    }
    jdbc.update("UPDATE learning_sessions SET status = 'PAUSED', accumulated_active_ms = 1234"
        + " WHERE id = ?", Long.valueOf(fixture.id()));
    String key = UUID.randomUUID().toString();
    end(fixture, key, fixture.version()).andExpect(status().isOk());
    // 같은 멱등 키 재전송은 정리 행을 하나만 유지한다.
    end(fixture, key, fixture.version()).andExpect(status().isOk());
    org.junit.jupiter.api.Assertions.assertEquals(1, jdbc.queryForObject(
        "SELECT count(*) FROM learning_summaries WHERE session_id = ?", Integer.class,
        Long.valueOf(fixture.id())));
    var endedAt = sessions.findById(Long.valueOf(fixture.id())).orElseThrow().getEndedAt();
    return new Ended(fixture, endedAt);
  }

  private void insertEvidence(Ended ended, String label, String hashSeed) {
    evidences.saveAndFlush(LearningReviewEvidenceEntity.of(Long.parseLong(ended.fixture().id()),
        label, "CONCEPT", ended.endedAt().minusSeconds(60), "CHROME_DOM",
        hashSeed.repeat(64), ended.endedAt().minusSeconds(30)));
  }

  private void assertSummary(Ended ended, String status, int attempts) {
    var row = jdbc.queryForMap("SELECT summary_status, attempt_count FROM learning_summaries "
        + "WHERE session_id = ?", Long.valueOf(ended.fixture().id()));
    org.junit.jupiter.api.Assertions.assertEquals(status, row.get("summary_status"));
    org.junit.jupiter.api.Assertions.assertEquals(attempts,
        ((Number) row.get("attempt_count")).intValue());
  }

  private record Ended(Fixture fixture, java.time.Instant endedAt) {}

  private org.springframework.test.web.servlet.ResultActions end(
      Fixture fixture, String key, long version) throws Exception {
    return mvc.perform(post("/api/v1/sessions/" + fixture.id() + "/end")
        .header("Authorization", fixture.token()).header("Idempotency-Key", key)
        .header("If-Match-Version", version).contentType(MediaType.APPLICATION_JSON)
        .content("{\"accumulatedActiveMs\":1234}"));
  }

  private Fixture started() throws Exception {
    var owner = desktop("end-" + UUID.randomUUID());
    String token = "Bearer " + owner.accessToken();
    String goal = mvc.perform(post("/api/v1/goals").header("Authorization", token)
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"goalText\":\"종료 검증\",\"confirmationSource\":\"MANUAL_CONFIRMED\"}"))
        .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    String goalId = json.readTree(goal).path("data").path("goalId").asText();
    var response = mvc.perform(post("/api/v1/sessions").header("Authorization", token)
            .header("X-Device-Id", owner.device().deviceId())
            .header("Idempotency-Key", UUID.randomUUID())
            .contentType(MediaType.APPLICATION_JSON).content(request(goalId, 1800000)))
        .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    var data = json.readTree(response).path("data");
    return new Fixture(data.path("sessionId").asText(), data.path("version").asLong(), token,
        owner.device().deviceId());
  }

  private record Fixture(String id, long version, String token, String deviceId) {}

  private String request(String goalId, long duration) {
    return "{\"goalId\":\"" + goalId + "\",\"targetDurationMs\":" + duration
        + ",\"timeZone\":\"Asia/Seoul\",\"sessionOptions\":{\"interventionLevel\":\"GENTLE\","
        + "\"notificationChannels\":[\"MOLE_UI\"],\"cameraAnalysisEnabled\":false},"
        + "\"startReadiness\":{\"screenAnalysisReady\":true}}";
  }

  private LoginResponse desktop(String installationId) {
    return login.exchange(new GoogleExchangeRequest("code", "a".repeat(43), installationId,
        "http://127.0.0.1:49152", new DesktopDevice(installationId, "QA", "MACOS")));
  }

  @Test
  void withdrawalAfterClaimPreventsOutboundRequest() throws Exception {
    var ended = ended();
    long id = Long.parseLong(ended.fixture().id());
    insertEvidence(ended, "트랜잭션 격리 수준", "a");
    insertEvidence(ended, "MVCC 스냅샷", "b");

    try (var executor = Executors.newSingleThreadExecutor()) {
      var task = new org.springframework.transaction.support.TransactionTemplate(transactions)
          .execute(status -> {
            // 사용자 잠금만 먼저 잡는다. Worker는 근거를 읽고 점유를 커밋한 뒤 이 잠금을 기다린다.
            jdbc.queryForObject("SELECT id FROM users WHERE id = "
                + "(SELECT user_id FROM learning_sessions WHERE id = ?) FOR UPDATE", Long.class,
                id);
            var workerTask = executor.submit(
                () -> worker.processDue(ended.endedAt().plusSeconds(31)));
            awaitSummaryClaim(id);
            updateConsent(ended.fixture(), "SCREEN_ANALYSIS", false);
            return workerTask;
          });
      task.get(5, TimeUnit.SECONDS);
    }

    assertSummary(ended, "INSUFFICIENT_DATA", 1);
    org.mockito.Mockito.verifyNoInteractions(ai);
  }

  @Test
  void delayedDispatchGetsFullLeaseWhileAwaitingAi() throws Exception {
    var ended = ended();
    long id = Long.parseLong(ended.fixture().id());
    insertEvidence(ended, "트랜잭션 격리 수준", "a");
    insertEvidence(ended, "MVCC 스냅샷", "b");
    var claimedAt = ended.endedAt().plusSeconds(31);
    var leaseAtDispatch = new java.util.concurrent.atomic.AtomicReference<java.time.Instant>();
    when(ai.submit(org.mockito.ArgumentMatchers.anyLong(), any(), any(), any()))
        .thenReturn(pending(() -> {
          leaseAtDispatch.set(jdbc.queryForObject(
              "SELECT lease_until FROM learning_summaries WHERE session_id = ?",
              java.sql.Timestamp.class, id).toInstant());
          throw new LearningSummaryAiClient.AiFailure("AI_TIMEOUT");
        }));

    try (var executor = Executors.newSingleThreadExecutor()) {
      var task = new org.springframework.transaction.support.TransactionTemplate(transactions)
          .execute(status -> {
            jdbc.queryForObject("SELECT id FROM users WHERE id = "
                + "(SELECT user_id FROM learning_sessions WHERE id = ?) FOR UPDATE", Long.class,
                id);
            var workerTask = executor.submit(() -> worker.processDue(claimedAt));
            awaitSummaryClaim(id);
            ticks.addAndGet(TimeUnit.SECONDS.toNanos(55));
            return workerTask;
          });
      task.get(5, TimeUnit.SECONDS);
    }

    org.junit.jupiter.api.Assertions.assertEquals(claimedAt.plusSeconds(115),
        leaseAtDispatch.get());
  }

  @Test
  void missingRequiredConsentWithLegacyEvidencePreventsOutboundRequest() throws Exception {
    var ended = ended();
    long id = Long.parseLong(ended.fixture().id());
    insertEvidence(ended, "트랜잭션 격리 수준", "a");
    insertEvidence(ended, "MVCC 스냅샷", "b");
    jdbc.update("DELETE FROM user_consents WHERE consent_type = 'PRIVACY_POLICY' AND user_id = "
        + "(SELECT user_id FROM learning_sessions WHERE id = ?)", id);

    worker.processDue(ended.endedAt().plusSeconds(31));

    assertSummary(ended, "INSUFFICIENT_DATA", 1);
    org.mockito.Mockito.verifyNoInteractions(ai);
  }

  private void awaitSummaryClaim(long id) {
    long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
    while (System.nanoTime() < deadline) {
      if ("GENERATING".equals(jdbc.queryForObject(
          "SELECT summary_status FROM learning_summaries WHERE session_id = ?", String.class,
          id))) {
        return;
      }
      java.util.concurrent.locks.LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(10));
    }
    throw new AssertionError("학습 정리 작업을 점유하지 못했습니다.");
  }

  private void updateConsent(Fixture fixture, String type, boolean granted) {
    try {
      mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
              .put("/api/v1/users/me/consents/" + type)
              .header("Authorization", fixture.token())
              .contentType(MediaType.APPLICATION_JSON)
              .content("{\"isGranted\":" + granted + ",\"consentVersion\":\"2026-12-19\","
                  + "\"consentSource\":\"DESKTOP_SETTINGS\"}"))
          .andExpect(status().isOk());
    } catch (Exception exception) {
      throw new AssertionError("테스트 동의 변경에 실패했습니다.", exception);
    }
  }

  @Test
  void failedDispatchTransactionCancelsPendingResponse() throws Exception {
    var ended = ended();
    insertEvidence(ended, "트랜잭션 격리 수준", "a");
    insertEvidence(ended, "MVCC 스냅샷", "b");
    var canceled = new java.util.concurrent.atomic.AtomicBoolean();
    when(ai.submit(org.mockito.ArgumentMatchers.anyLong(), any(), any(), any()))
        .thenAnswer(invocation -> {
          TransactionSynchronizationManager.registerSynchronization(
              new org.springframework.transaction.support.TransactionSynchronization() {
                @Override
                public void beforeCommit(boolean readOnly) {
                  throw new IllegalStateException("synthetic commit failure");
                }
              });
          return new LearningSummaryAiClient.PendingDraft(() -> {
            throw new AssertionError("확정되지 않은 요청의 응답을 기다렸습니다.");
          }, () -> canceled.set(true));
        });

    worker.processDue(ended.endedAt().plusSeconds(31));

    org.junit.jupiter.api.Assertions.assertTrue(canceled.get());
    assertSummary(ended, "GENERATING", 1);
  }

  private static LearningSummaryAiClient.PendingDraft pending(
      Supplier<LearningSummaryAiClient.Draft> reader) {
    return new LearningSummaryAiClient.PendingDraft(reader, () -> {});
  }
}
