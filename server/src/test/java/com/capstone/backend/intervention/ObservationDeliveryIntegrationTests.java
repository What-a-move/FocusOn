package com.capstone.backend.intervention;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.capstone.backend.analysis.dto.AnalysisDtos;
import com.capstone.backend.analysis.persistence.AnalysisRunEntity;
import com.capstone.backend.analysis.persistence.AnalysisRunRepository;
import com.capstone.backend.analysis.service.AnalysisDecision;
import com.capstone.backend.analysis.service.AnalysisRunStore;
import com.capstone.backend.auth.dto.AuthDtos.DesktopDevice;
import com.capstone.backend.auth.dto.AuthDtos.GoogleExchangeRequest;
import com.capstone.backend.auth.dto.AuthDtos.LoginResponse;
import com.capstone.backend.auth.dto.PairingDtos.ClaimRequest;
import com.capstone.backend.auth.persistence.TokenFamilyEntity;
import com.capstone.backend.auth.persistence.TokenFamilyRepository;
import com.capstone.backend.auth.persistence.UserDeviceEntity;
import com.capstone.backend.auth.persistence.UserDeviceRepository;
import com.capstone.backend.auth.persistence.UserRepository;
import com.capstone.backend.auth.security.FocusOnPrincipal;
import com.capstone.backend.auth.service.GoogleOauthClient;
import com.capstone.backend.auth.service.LoginService;
import com.capstone.backend.auth.service.PairingService;
import com.capstone.backend.common.api.ApiException;
import com.capstone.backend.common.api.RequestIdFilter;
import com.capstone.backend.goal.persistence.GoalEntity;
import com.capstone.backend.goal.persistence.GoalRepository;
import com.capstone.backend.intervention.dto.InterventionDtos;
import com.capstone.backend.intervention.dto.ObservationContextDtos;
import com.capstone.backend.intervention.dto.ObservationContextDtos.Observer;
import com.capstone.backend.intervention.persistence.InterventionEventEntity;
import com.capstone.backend.intervention.persistence.InterventionEventRepository;
import com.capstone.backend.intervention.persistence.InterventionPolicyRepository;
import com.capstone.backend.intervention.persistence.ObservationContextRepository;
import com.capstone.backend.intervention.service.ForegroundPolicyContext;
import com.capstone.backend.intervention.service.HeartbeatPolicyEvaluator;
import com.capstone.backend.intervention.service.InterventionDeliveryService;
import com.capstone.backend.intervention.service.InterventionPolicyService;
import com.capstone.backend.intervention.service.InterventionService;
import com.capstone.backend.intervention.service.ObservationContextService;
import com.capstone.backend.intervention.service.OffTaskTimeline;
import com.capstone.backend.session.dto.SessionDtos;
import com.capstone.backend.session.persistence.LearningSessionEntity;
import com.capstone.backend.session.persistence.LearningSessionRepository;
import com.capstone.backend.session.service.SessionHeartbeatService;
import com.capstone.backend.user.dto.UserConfigurationDtos.UpdateFocusSettingsRequest;
import com.capstone.backend.user.persistence.UserConsentEntity;
import com.capstone.backend.user.persistence.UserConsentEntity.ConsentType;
import com.capstone.backend.user.persistence.UserConsentRepository;
import com.capstone.backend.user.persistence.UserFocusSettingsEntity.InterventionLevel;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.ObjectMapper;

/** 전경과 receipt는 실제 저장/인증 경로를 사용하며 외부 AI/학교 모델은 호출하지 않는다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class ObservationDeliveryIntegrationTests {
  @Autowired private WebApplicationContext web;
  @Autowired private LoginService login;
  @Autowired private PairingService pairing;
  @Autowired private TransactionTemplate tx;
  @Autowired private UserRepository users;
  @Autowired private UserDeviceRepository devices;
  @Autowired private TokenFamilyRepository families;
  @Autowired private GoalRepository goals;
  @Autowired private LearningSessionRepository sessions;
  @Autowired private UserConsentRepository consents;
  @Autowired private com.capstone.backend.user.service.UserConfigurationService configuration;
  @Autowired private ObservationContextService contexts;
  @Autowired private ObservationContextRepository contextRows;
  @Autowired private ForegroundPolicyContext foreground;
  @Autowired private AnalysisRunRepository runs;
  @Autowired private AnalysisRunStore store;
  @Autowired private InterventionPolicyService policy;
  @Autowired private InterventionPolicyRepository states;
  @Autowired private InterventionEventRepository events;
  @Autowired private InterventionService interventions;
  @Autowired private InterventionDeliveryService deliveries;
  @Autowired private SessionHeartbeatService heartbeat;
  @Autowired private HeartbeatPolicyEvaluator evaluator;
  @Autowired private JdbcTemplate jdbc;
  @Autowired private com.capstone.backend.user.service.DeletedAccountPurge purge;
  @Autowired private com.capstone.backend.session.service.SessionRetention retention;
  @Autowired private ObjectMapper json;
  @MockitoBean private GoogleOauthClient google;
  private MockMvc mvc;
  @org.springframework.boot.test.web.server.LocalServerPort private int port;

  @BeforeEach
  void setUp() {
    when(google.exchange(any())).thenAnswer(invocation -> "context-" + UUID.randomUUID());
    mvc = MockMvcBuilders.webAppContextSetup(web).apply(springSecurity())
        .addFilters(new RequestIdFilter()).build();
  }

  @Test
  void httpPutGetAndRetryPreserveIdentityAndDoNotRenew() throws Exception {
    var f = fixture();
    var input = contextRequest(1, Observer.DESKTOP);
    var response = mvc.perform(auth(put(contextPath(f)), f).contentType(MediaType.APPLICATION_JSON)
            .content(json.writeValueAsString(input)))
        .andExpect(status().isOk()).andExpect(jsonPath("$.data.observer").value("DESKTOP"))
        .andExpect(jsonPath("$.data.observerDeviceId").value(f.device()))
        .andExpect(jsonPath("$.data.leaseRemainingMs").value(30000)).andReturn();
    String id = json.readTree(response.getResponse().getContentAsString())
        .path("data").path("observationContextId").asString();
    Instant until = contextRows.findById(Long.parseLong(id)).orElseThrow().getValidUntil();
    var retry = contexts.put(f.principal(), f.device(), f.sessionString(), input);
    assertEquals(id, retry.observationContextId());
    mvc.perform(auth(get(contextPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data.observationContextId").value(id));
    assertEquals(until, contextRows.findById(Long.parseLong(id)).orElseThrow().getValidUntil());
    var conflict = new ObservationContextDtos.Put(input.clientContextId(), BigDecimal.ONE,
        Observer.NONE);
    mvc.perform(auth(put(contextPath(f)), f).contentType(MediaType.APPLICATION_JSON)
        .content(json.writeValueAsString(conflict))).andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_CONFLICT"));
    mvc.perform(auth(put(contextPath(f)), f).contentType(MediaType.APPLICATION_JSON)
        .content(json.writeValueAsString(contextRequest(1, Observer.NONE))))
        .andExpect(status().isConflict());
  }

  @Test
  void headersOwnershipAndCounterBoundariesUseCommonErrors() throws Exception {
    var f = fixture();
    var other = fixture();
    mvc.perform(get(contextPath(f)).header("Authorization", "Bearer " + f.account().accessToken()))
        .andExpect(status().isBadRequest());
    mvc.perform(auth(get(contextPath(f)), other)).andExpect(status().isNotFound());
    mvc.perform(auth(get(contextPath(f)), f)).andExpect(status().isNoContent());
    for (String sequence : List.of("0", "-1", "1.5", "9007199254740992")) {
      String body = "{\"clientContextId\":\"" + UUID.randomUUID()
          + "\",\"observer\":\"DESKTOP\",\"foregroundSequence\":" + sequence + "}";
      mvc.perform(auth(put(contextPath(f)), f).contentType(MediaType.APPLICATION_JSON)
          .content(body))
          .andExpect(status().isBadRequest());
    }
    contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(9007199254740991L, Observer.NONE));
    mvc.perform(auth(get(contextPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data.observer").value("NONE"))
        .andExpect(jsonPath("$.data.observerDeviceId").doesNotExist());
    tx.executeWithoutResult(ignored -> assertTrue(foreground.resolve(f.session()).isEmpty()));
  }

  @Test
  void extensionIsInferredAndUnlinkRemovesUsability() throws Exception {
    var f = fixture();
    var linked = pairing.claim(new ClaimRequest(pairing.issue(f.principal()).codeDisplay(),
        UUID.randomUUID().toString()), "127.0.0.182");
    var item = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.EXTENSION));
    assertEquals(linked.device().deviceId(), item.observerDeviceId());
    mvc.perform(get(contextPath(f)).header("Authorization", "Bearer " + linked.accessToken())
        .header("X-Device-Id", linked.device().deviceId())).andExpect(status().isOk());
    tx.executeWithoutResult(ignored -> devices.findById(Long.parseLong(linked.device().deviceId()))
        .orElseThrow().setStatus(
            com.capstone.backend.auth.persistence.UserDeviceEntity.Status.REVOKED));
    mvc.perform(auth(get(contextPath(f)), f)).andExpect(status().isNoContent());
  }

  @Test
  void chromeNavigationWithSameContextDoesNotCreditUnobservedPageTime() {
    var f = fixture();
    jdbc.update("UPDATE learning_sessions SET intervention_policy_version='v2' WHERE id=?",
        f.session());
    var linked = pairing.claim(new ClaimRequest(pairing.issue(f.principal()).codeDisplay(),
        UUID.randomUUID().toString()), "127.0.0.182");
    long deviceId = Long.parseLong(linked.device().deviceId());
    var family = families.findByDeviceAndStatus(deviceId, TokenFamilyEntity.Status.ACTIVE)
        .orElseThrow();
    var extension = new FocusOnPrincipal(f.principal().userId(), deviceId, family.getId(),
        UserDeviceEntity.DeviceType.CHROME_EXTENSION);
    String context = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.EXTENSION)).observationContextId();
    var far = new AnalysisDecision(AnalysisDtos.Relation.RELATED, .9,
        AnalysisDtos.ReasonCode.SEMANTIC_GOAL_MATCH, AnalysisDtos.AnalysisStatus.COMPLETED,
        "synthetic-test", "synthetic-test", AnalysisDtos.MatchStatus.FAR);

    var first = chromeObservation(context, AnalysisDtos.ContentSource.CHROME_DOM, 1);
    store.complete(extension, store.prepare(extension, f.session(), first), first, far);
    // Simulate 15 seconds between the last checkpoint and the next page's TAB_META.
    jdbc.update("UPDATE intervention_policy_states SET far_duration_ms=590000, "
            + "far_checkpoint_at=? WHERE session_id=?",
        java.sql.Timestamp.from(Instant.now().minusSeconds(15)), f.session());

    var tab = chromeObservation(context, AnalysisDtos.ContentSource.TAB_META, 2);
    var reservedTab = store.prepare(extension, f.session(), tab);
    var uncertain = AnalysisDecision.unavailable();
    store.complete(extension, reservedTab, tab, uncertain);
    var next = chromeObservation(context, AnalysisDtos.ContentSource.CHROME_DOM, 3);
    store.complete(extension, store.prepare(extension, f.session(), next), next, far);

    assertEquals(590000L, states.findById(f.session()).orElseThrow().getFarDurationMs());
    assertTrue(events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).isEmpty());
  }

  /** Extension 전경에서만 현재 관측의 보호 상태를 내려주고 Desktop 전경은 null이다(#421). */
  @Test
  void chromeGuardFollowsCurrentExtensionObservation() throws Exception {
    var f = fixture();
    var linked = pairing.claim(new ClaimRequest(pairing.issue(f.principal()).codeDisplay(),
        UUID.randomUUID().toString()), "127.0.0.182");
    long deviceId = Long.parseLong(linked.device().deviceId());
    var family = families.findByDeviceAndStatus(deviceId, TokenFamilyEntity.Status.ACTIVE)
        .orElseThrow();
    var extension = new FocusOnPrincipal(f.principal().userId(), deviceId, family.getId(),
        UserDeviceEntity.DeviceType.CHROME_EXTENSION);
    var first = contextRequest(1, Observer.EXTENSION);
    String context = contexts.put(f.principal(), f.device(), f.sessionString(), first)
        .observationContextId();
    mvc.perform(auth(get(contextPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data.chromeGuard").isEmpty());

    int sequence = 0;
    for (var guard : List.of(AnalysisDtos.GuardStatus.EXCLUDED,
        AnalysisDtos.GuardStatus.PRIVACY_BLOCKED)) {
      sequence++;
      var order = BigDecimal.valueOf(sequence);
      var guarded = new AnalysisDtos.Request(UUID.randomUUID().toString(),
          AnalysisDtos.ContentSource.TAB_META, Instant.now(), order, guard, null, null, order,
          context);
      store.complete(extension, store.prepare(extension, f.session(), guarded), guarded,
          AnalysisDecision.guarded(guard));
      mvc.perform(auth(get(contextPath(f)), f)).andExpect(status().isOk())
          .andExpect(jsonPath("$.data.chromeGuard.status").value(
              guard == AnalysisDtos.GuardStatus.EXCLUDED ? "EXCLUDED_SITE" : "PRIVACY_BLOCKED"))
          .andExpect(jsonPath("$.data.chromeGuard.remainingMs").isNumber());
    }
    var page = chromeObservation(context, AnalysisDtos.ContentSource.CHROME_DOM, 3);
    store.complete(extension, store.prepare(extension, f.session(), page), page,
        new AnalysisDecision(AnalysisDtos.Relation.RELATED, .9,
            AnalysisDtos.ReasonCode.SEMANTIC_GOAL_MATCH, AnalysisDtos.AnalysisStatus.COMPLETED,
            "synthetic-test", "synthetic-test"));
    String body = mvc.perform(auth(get(contextPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data.chromeGuard.status").value("CLEAR"))
        .andReturn().getResponse().getContentAsString();
    assertFalse(body.contains("example.com"));

    contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(2, Observer.DESKTOP));
    mvc.perform(auth(get(contextPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data.chromeGuard").isEmpty());
    // 이전 Extension context의 nonce 재시도는 같은 context를 돌려주되 지난 보호 상태는 숨긴다.
    var retry = contexts.put(f.principal(), f.device(), f.sessionString(), first);
    assertEquals(context, retry.observationContextId());
    assertNull(retry.chromeGuard());
  }

  private AnalysisDtos.Request chromeObservation(String context,
      AnalysisDtos.ContentSource source, int sequence) {
    var order = BigDecimal.valueOf(sequence);
    var metadata = new AnalysisDtos.Metadata("Google Chrome", null, "Same title", "example.com");
    return new AnalysisDtos.Request(UUID.randomUUID().toString(), source, Instant.now(), order,
        null, metadata, null, order, context);
  }

  @Test
  void expiredLeaseIsNotResurrectedByHeartbeatAndNewContextRecovers() {
    var f = fixture();
    var first = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.DESKTOP));
    jdbc.update("UPDATE session_observation_contexts SET created_at=?,valid_until=? WHERE id=?",
        java.sql.Timestamp.from(Instant.now().minusSeconds(40)),
        java.sql.Timestamp.from(Instant.now().minusSeconds(10)),
        Long.parseLong(first.observationContextId()));
    Instant expired = contextRows.findById(Long.parseLong(first.observationContextId()))
        .orElseThrow().getValidUntil();
    var response = heartbeat.heartbeat(f.principal(), f.device(), f.sessionString(),
        new SessionDtos.HeartbeatRequest(Instant.now(), 100L, first.observationContextId()));
    assertEquals(100L, response.accumulatedActiveMs());
    assertEquals(expired, contextRows.findById(Long.parseLong(first.observationContextId()))
        .orElseThrow().getValidUntil());
    assertTrue(contexts.get(f.principal(), f.device(), f.sessionString()).isEmpty());
    var next = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(2, Observer.DESKTOP));
    assertFalse(first.observationContextId().equals(next.observationContextId()));
    assertTrue(contexts.get(f.principal(), f.device(), f.sessionString()).isPresent());
  }

  @Test
  void onlyAcceptedHeartbeatRenewsAndReplayDoesNot() {
    var f = fixture();
    var item = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.DESKTOP));
    jdbc.update("UPDATE session_observation_contexts SET valid_until=? WHERE id=?",
        java.sql.Timestamp.from(Instant.now().plusSeconds(5)),
        Long.parseLong(item.observationContextId()));
    var observed = Instant.now();
    heartbeat.heartbeat(f.principal(), f.device(), f.sessionString(),
        new SessionDtos.HeartbeatRequest(observed, 100L, item.observationContextId()));
    Instant until = contextRows.findById(Long.parseLong(item.observationContextId()))
        .orElseThrow().getValidUntil();
    assertTrue(until.isAfter(observed.plusSeconds(25)));
    heartbeat.heartbeat(f.principal(), f.device(), f.sessionString(),
        new SessionDtos.HeartbeatRequest(observed, 100L, item.observationContextId()));
    assertEquals(until, contextRows.findById(Long.parseLong(item.observationContextId()))
        .orElseThrow().getValidUntil());
    assertThrows(ApiException.class, () -> heartbeat.heartbeat(f.principal(), f.device(),
        f.sessionString(), new SessionDtos.HeartbeatRequest(Instant.now().plusSeconds(90),
            101L, item.observationContextId())));
    assertEquals(until, contextRows.findById(Long.parseLong(item.observationContextId()))
        .orElseThrow().getValidUntil());
  }

  @Test
  void oldAnalysisCompletionCannotOverrideNewNoneContext() {
    var f = fixture();
    var item = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.DESKTOP));
    var input = analysis(item.observationContextId(), 1);
    final var prepared = store.prepare(f.principal(), f.session(), input);
    contexts.put(f.principal(), f.device(), f.sessionString(), contextRequest(2, Observer.NONE));
    store.complete(f.principal(), prepared, input, unrelated());
    evaluator.evaluate(f.principal().userId(), f.session());
    assertTrue(events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).isEmpty());
    var snapshot = json.readValue(states.findById(f.session()).orElseThrow().getTimelineJson(),
        OffTaskTimeline.Snapshot.class);
    assertEquals(null, snapshot.openEpisode());
    assertThrows(ApiException.class, () -> store.prepare(f.principal(), f.session(),
        analysis(item.observationContextId(), 2)));
  }

  @Test
  void liveContextAndHeartbeatProduceEventThenSentReceiptStopsRedisplay() throws Exception {
    var f = fixture();
    var event = generate(f);
    // 알림 이벤트는 자신을 만든 무관 판정 id를 근거로 남긴다(#297).
    assertEquals(jdbc.queryForObject("SELECT id FROM analysis_runs WHERE session_id=? "
        + "ORDER BY id DESC LIMIT 1", Long.class, f.session()),
        jdbc.queryForObject("SELECT analysis_run_id FROM intervention_events WHERE id=?",
            Long.class, event));
    mvc.perform(auth(get(interventionsPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data[0].observationContextId").isString())
        .andExpect(jsonPath("$.data[0].remainingTtlMs").isNumber());
    String nonce = UUID.randomUUID().toString();
    var sent = delivery(nonce, InterventionDtos.DispatchStatus.SENT);
    var response = mvc.perform(auth(post(deliveryPath(event)), f)
            .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(sent)))
        .andExpect(status().isOk()).andExpect(jsonPath("$.data.dispatchStatus").value("SENT"))
        .andExpect(jsonPath("$.data.cooldownUntil").isString()).andReturn();
    var receipt = deliveries.receive(f.principal(), f.device(), Long.toString(event), sent);
    assertEquals(json.readTree(response.getResponse().getContentAsString())
        .path("data").path("acceptedAt").asString(), receipt.acceptedAt().toString());
    assertEquals(receipt.acceptedAt().plusSeconds(300), receipt.cooldownUntil());
    mvc.perform(auth(get(interventionsPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data").isEmpty());
    var duplicate = deliveries.receive(f.principal(), f.device(), Long.toString(event),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.SENT));
    assertEquals(receipt.cooldownUntil(), duplicate.cooldownUntil());
    jdbc.update("UPDATE intervention_events SET expires_at=created_at WHERE id=?", event);
    var ack = interventions.acknowledge(f.principal(), f.device(), Long.toString(event),
        new InterventionDtos.Acknowledge(InterventionDtos.Action.ACKNOWLEDGED));
    assertEquals(InterventionDtos.Status.ACKNOWLEDGED, ack.status());
    assertNotNull(ack.actedAt());
    assertEquals(receipt, deliveries.receive(f.principal(), f.device(),
        Long.toString(event), sent));
  }

  @Test
  void unboundCompatibilityHistoryDoesNotChangeCurrentContextOrPending() {
    var f = fixture();
    final long event = generate(f);
    var before = states.findById(f.session()).orElseThrow().getTimelineJson();
    var input = analysis(null, 2);
    final var prepared = store.prepare(f.principal(), f.session(), input);
    store.complete(f.principal(), prepared, input, unrelated());
    evaluator.evaluate(f.principal().userId(), f.session());
    assertEquals(before, states.findById(f.session()).orElseThrow().getTimelineJson());
    assertEquals(InterventionDtos.Status.PENDING, events.findById(event).orElseThrow().getStatus());
    assertEquals(1, events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).size());
  }

  @Test
  void firstLateSentDoesNotTurnElapsedPendingBackIntoLiveNotification() {
    var f = fixture();
    final long event = generate(f);
    jdbc.update("UPDATE intervention_events SET expires_at=created_at WHERE id=?", event);
    deliveries.receive(f.principal(), f.device(), Long.toString(event),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.SENT));
    var saved = events.findById(event).orElseThrow();
    assertEquals(InterventionDtos.Status.EXPIRED, saved.getStatus());
    assertNotNull(saved.getDeliveryConfirmedAt());
    assertEquals(null, saved.getActedAt());
  }

  @Test
  void actualHttpContextAndDeliveryUseTraceAndPublicEnvelope() throws Exception {
    var f = fixture();
    var response = http(f, "PUT", contextPath(f),
        json.writeValueAsString(contextRequest(1, Observer.DESKTOP)));
    assertEquals(200, response.statusCode());
    assertTrue(response.headers().firstValue("X-Trace-Id").isPresent());
    String contextId = json.readTree(response.body()).path("data")
        .path("observationContextId").asString();
    var current = http(f, "GET", contextPath(f), null);
    assertEquals(200, current.statusCode());
    assertEquals(contextId, json.readTree(current.body()).path("data")
        .path("observationContextId").asString());
    long event = generateWithContext(f, contextId);
    var pending = http(f, "GET", interventionsPath(f), null);
    assertEquals(200, pending.statusCode());
    assertEquals(Long.toString(event), json.readTree(pending.body()).path("data").get(0)
        .path("interventionId").asString());
    var sent = http(f, "POST", deliveryPath(event), json.writeValueAsString(
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.SENT)));
    assertEquals(200, sent.statusCode());
    assertEquals("SENT", json.readTree(sent.body()).path("data").path("dispatchStatus").asString());
    assertEquals(0, json.readTree(http(f, "GET", interventionsPath(f), null).body())
        .path("data").size());
  }

  @Test
  void notSentCanRetryButUnknownSurvivesLaterNotSent() {
    var f = fixture();
    final long event = generate(f);
    var notSent = delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.NOT_SENT);
    deliveries.receive(f.principal(), f.device(), Long.toString(event), notSent);
    tx.executeWithoutResult(ignored -> assertTrue(foreground.definitelyNotSent(event)));
    assertEquals(1, interventions.list(f.principal(), f.sessionString()).size());
    assertThrows(ApiException.class, () -> deliveries.receive(f.principal(), f.device(),
        Long.toString(event),
        delivery(notSent.clientDeliveryId(), InterventionDtos.DispatchStatus.SENT)));
    deliveries.receive(f.principal(), f.device(), Long.toString(event),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.UNKNOWN));
    deliveries.receive(f.principal(), f.device(), Long.toString(event),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.NOT_SENT));
    tx.executeWithoutResult(ignored -> assertFalse(foreground.definitelyNotSent(event)));
    jdbc.update("UPDATE intervention_events SET expires_at=created_at WHERE id=?", event);
    evaluator.evaluate(f.principal().userId(), f.session());
    assertEquals(1, events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).size());
  }

  @Test
  void receiptValidationOwnershipAndLateSentPreserveExpiredState() throws Exception {
    var f = fixture();
    var other = fixture();
    final long event = generate(f);
    mvc.perform(auth(post(deliveryPath(event)), other).contentType(MediaType.APPLICATION_JSON)
        .content(json.writeValueAsString(delivery(UUID.randomUUID().toString(),
            InterventionDtos.DispatchStatus.SENT)))).andExpect(status().isNotFound());
    for (String body : List.of(
        "{\"clientDeliveryId\":\"" + UUID.randomUUID()
            + "\",\"dispatchStatus\":\"SENT\",\"channels\":[]}",
        "{\"clientDeliveryId\":\"" + UUID.randomUUID()
            + "\",\"dispatchStatus\":\"SENT\",\"channels\":[\"MACOS_NOTIFICATION\"]}",
        "{\"clientDeliveryId\":\"" + UUID.randomUUID()
            + "\",\"dispatchStatus\":\"UNKNOWN\",\"channels\":[\"MOLE_UI\"]}")) {
      mvc.perform(auth(post(deliveryPath(event)), f).contentType(MediaType.APPLICATION_JSON)
          .content(body)).andExpect(status().isBadRequest());
    }
    jdbc.update("UPDATE intervention_events SET expires_at=created_at WHERE id=?", event);
    interventions.acknowledge(f.principal(), f.device(), Long.toString(event),
        new InterventionDtos.Acknowledge(InterventionDtos.Action.DISMISSED));
    deliveries.receive(f.principal(), f.device(), Long.toString(event),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.SENT));
    var saved = events.findById(event).orElseThrow();
    assertEquals(InterventionDtos.Status.EXPIRED, saved.getStatus());
    assertEquals(null, saved.getActedAt());
    assertNotNull(saved.getDeliveryConfirmedAt());
  }

  @Test
  void concurrentContextAndReceiptRetriesHaveOneIdentityAndCooldown() throws Exception {
    var f = fixture();
    var input = contextRequest(1, Observer.DESKTOP);
    try (var executor = Executors.newFixedThreadPool(2)) {
      var first = executor.submit(() -> contexts.put(f.principal(), f.device(), f.sessionString(),
          input));
      var second = executor.submit(() -> contexts.put(f.principal(), f.device(), f.sessionString(),
          input));
      assertEquals(first.get().observationContextId(), second.get().observationContextId());
    }
    long event = generateWithContext(f, contexts.get(f.principal(), f.device(), f.sessionString())
        .orElseThrow().observationContextId());
    var inputDelivery = delivery(UUID.randomUUID().toString(),
        InterventionDtos.DispatchStatus.SENT);
    try (var executor = Executors.newFixedThreadPool(2)) {
      var first = executor.submit(() -> deliveries.receive(f.principal(), f.device(),
          Long.toString(event), inputDelivery));
      var second = executor.submit(() -> deliveries.receive(f.principal(), f.device(),
          Long.toString(event), inputDelivery));
      assertEquals(first.get(), second.get());
    }
  }

  @Test
  void leaseExpiryClosesSpanAtExpiryNotAtLateHeartbeat() {
    var f = fixture();
    var item = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.DESKTOP));
    final long event = generateWithContext(f, item.observationContextId());
    Instant expired = Instant.now().minusSeconds(20)
        .truncatedTo(java.time.temporal.ChronoUnit.MICROS);
    jdbc.update("UPDATE session_observation_contexts SET valid_until=? WHERE id=?",
        java.sql.Timestamp.from(expired),
        Long.parseLong(item.observationContextId()));
    evaluator.evaluate(f.principal().userId(), f.session());
    var snapshot = json.readValue(states.findById(f.session()).orElseThrow().getTimelineJson(),
        OffTaskTimeline.Snapshot.class);
    assertEquals(null, snapshot.openEpisode());
    assertEquals(expired.truncatedTo(java.time.temporal.ChronoUnit.MICROS),
        snapshot.spans().getLast().end());
    assertEquals(InterventionDtos.Status.EXPIRED, events.findById(event).orElseThrow().getStatus());
  }

  @Test
  void contextProtectedRunIsCurrentEvenAfterHigherUnboundObservation() {
    var f = fixture();
    final long event = generate(f);
    String contextId = contexts.get(f.principal(), f.device(), f.sessionString())
        .orElseThrow().observationContextId();
    store.prepare(f.principal(), f.session(), analysis(null, 3));
    var input = new AnalysisDtos.Request(UUID.randomUUID().toString(),
        AnalysisDtos.ContentSource.DESKTOP_APP_OCR, Instant.now(), BigDecimal.valueOf(2),
        AnalysisDtos.GuardStatus.EXCLUDED, null, null, BigDecimal.valueOf(2), contextId);
    store.prepare(f.principal(), f.session(), input);
    assertEquals(null, snapshot(f).openEpisode());
    assertEquals(InterventionDtos.Status.EXPIRED, events.findById(event).orElseThrow().getStatus());
    tx.executeWithoutResult(ignored -> assertEquals(AnalysisDtos.Relation.EXCLUDED,
        runs.findCurrent(f.session(), f.principal().deviceId(), Long.parseLong(contextId))
            .orElseThrow().getRelation()));
  }

  @Test
  void onlyCurrentUnregisteredMessengerContinuesTheOffTaskTimeline() {
    var f = fixture();
    jdbc.update("UPDATE learning_sessions SET intervention_policy_version='v2' WHERE id=?",
        f.session());
    configuration.updateFocusSettings(f.principal(), new UpdateFocusSettingsRequest(
        InterventionLevel.NORMAL, List.of("MOLE_UI"), true, false, List.of("SLACK"),
        null, null, null, null));
    var context = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.DESKTOP)).observationContextId();

    var other = store.prepare(f.principal(), f.session(), messengerObservation(context, 2,
        "DISCORD"));
    assertEquals(AnalysisDtos.Relation.PRIVACY_BLOCKED, other.initialResponse().relation());
    var active = snapshot(f);
    assertNotNull(active.openEpisode());
    assertNull(active.pendingRun());
    assertEquals(other.runId(), active.offTaskRun());
    assertNull(active.spans().getLast().end());

    store.prepare(f.principal(), f.session(), messengerObservation(context, 1, "SLACK"));
    assertEquals(active, snapshot(f));

    var learning = store.prepare(f.principal(), f.session(), messengerObservation(context, 3,
        "SLACK"));
    assertEquals(AnalysisDtos.Relation.PRIVACY_BLOCKED, learning.initialResponse().relation());
    var closed = snapshot(f);
    assertNull(closed.openEpisode());
    assertNull(closed.offTaskRun());
    assertNotNull(closed.spans().getLast().end());

    store.prepare(f.principal(), f.session(), messengerObservation(null, 4, "DISCORD"));
    assertEquals(closed, snapshot(f));
  }

  @Test
  void ordinaryReanalysisHidesButPreservesCandidateAndNotSentRetry() {
    var f = fixture();
    final long event = generate(f);
    String contextId = contexts.get(f.principal(), f.device(), f.sessionString())
        .orElseThrow().observationContextId();
    var input = analysis(contextId, 2);
    final var prepared = store.prepare(f.principal(), f.session(), input);
    assertEquals(InterventionDtos.Status.PENDING, events.findById(event).orElseThrow().getStatus());
    assertTrue(interventions.list(f.principal(), f.sessionString()).isEmpty());
    deliveries.receive(f.principal(), f.device(), Long.toString(event),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.NOT_SENT));
    assertEquals(InterventionDtos.Status.PENDING, events.findById(event).orElseThrow().getStatus());
    store.complete(f.principal(), prepared, input, unrelated());
    assertEquals(1, events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).size());
    assertEquals(Long.toString(event), interventions.list(f.principal(), f.sessionString())
        .getFirst().interventionId());
  }

  @Test
  void lateSentForEarlierEventSuppressesNewPendingDuringCooldown() {
    var f = fixture();
    long first = generate(f);
    String contextId = contexts.get(f.principal(), f.device(), f.sessionString())
        .orElseThrow().observationContextId();
    deliveries.receive(f.principal(), f.device(), Long.toString(first),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.NOT_SENT));
    jdbc.update("UPDATE intervention_events SET expires_at=created_at WHERE id=?", first);
    var input = analysis(contextId, 2);
    final var prepared = store.prepare(f.principal(), f.session(), input);
    store.complete(f.principal(), prepared, input, unrelated());
    assertEquals(2, events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).size());
    assertTrue(interventions.list(f.principal(), f.sessionString()).stream()
        .anyMatch(item -> item.status() == InterventionDtos.Status.PENDING));
    deliveries.receive(f.principal(), f.device(), Long.toString(first),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.SENT));
    assertFalse(interventions.list(f.principal(), f.sessionString()).stream()
        .anyMatch(item -> item.status() == InterventionDtos.Status.PENDING));
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.EnumSource(value = ConsentType.class,
      names = {"TERMS_OF_SERVICE", "PRIVACY_POLICY", "SCREEN_ANALYSIS"})
  void withdrawalAndRegrantBetweenHeartbeatsCannotAccrueOrRestoreCandidates(ConsentType type) {
    for (boolean pending : List.of(false, true)) {
      var f = fixture();
      String contextId = contexts.put(f.principal(), f.device(), f.sessionString(),
          contextRequest(1, Observer.DESKTOP)).observationContextId();
      seedUnrelatedContext(f, contextId);
      if (pending) {
        evaluator.evaluate(f.principal().userId(), f.session());
      }
      assertEquals(pending ? 1 : 0,
          events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).size());
      final Instant generation = sessions.findById(f.session()).orElseThrow().getLastResumedAt();
      configuration.updateConsent(f.principal(), type,
          new com.capstone.backend.user.dto.UserConfigurationDtos.UpdateConsentRequest(
              false, "2026-12-19", "QA"));
      assertEquals(null, snapshot(f).openEpisode());
      assertFalse(interventions.list(f.principal(), f.sessionString()).stream()
          .anyMatch(item -> item.status() == InterventionDtos.Status.PENDING));
      configuration.updateConsent(f.principal(), type,
          new com.capstone.backend.user.dto.UserConfigurationDtos.UpdateConsentRequest(
              true, "2026-12-19", "QA"));
      evaluator.evaluate(f.principal().userId(), f.session());
      assertEquals(null, snapshot(f).openEpisode());
      assertEquals(generation, sessions.findById(f.session()).orElseThrow().getLastResumedAt());
      assertEquals(pending ? 1 : 0,
          events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).size());
    }
  }

  @Test
  void optionalCameraWithdrawalDoesNotInterruptScreenCandidate() {
    var f = fixture();
    final long event = generate(f);
    var before = snapshot(f);
    configuration.updateConsent(f.principal(), ConsentType.CAMERA_ANALYSIS,
        new com.capstone.backend.user.dto.UserConfigurationDtos.UpdateConsentRequest(
            false, "2026-12-19", "QA"));
    assertEquals(before, snapshot(f));
    assertEquals(InterventionDtos.Status.PENDING, events.findById(event).orElseThrow().getStatus());
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.EnumSource(value = ConsentType.class,
      names = {"TERMS_OF_SERVICE", "PRIVACY_POLICY", "SCREEN_ANALYSIS"})
  void preWithdrawalCompletionCannotReopenButNewObservationCan(ConsentType type) {
    var f = fixture();
    String contextId = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.DESKTOP)).observationContextId();
    var old = analysis(contextId, 1);
    final var prepared = store.prepare(f.principal(), f.session(), old);
    configuration.updateConsent(f.principal(), type,
        new com.capstone.backend.user.dto.UserConfigurationDtos.UpdateConsentRequest(
            false, "2026-12-19", "QA"));
    configuration.updateConsent(f.principal(), type,
        new com.capstone.backend.user.dto.UserConfigurationDtos.UpdateConsentRequest(
            true, "2026-12-19", "QA"));
    store.complete(f.principal(), prepared, old, unrelated());
    evaluator.evaluate(f.principal().userId(), f.session());
    assertEquals(null, snapshot(f).openEpisode());
    assertEquals(null, snapshot(f).pendingRun());
    assertTrue(events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).isEmpty());
    var fresh = analysis(contextId, 2);
    var next = store.prepare(f.principal(), f.session(), fresh);
    store.complete(f.principal(), next, fresh, unrelated());
    assertNotNull(snapshot(f).openEpisode());
    assertNotNull(snapshot(f).latestReceivedAt());
  }

  private OffTaskTimeline.Snapshot snapshot(Fixture f) {
    return json.readValue(states.findById(f.session()).orElseThrow().getTimelineJson(),
        OffTaskTimeline.Snapshot.class);
  }

  private long generate(Fixture f) {
    return generateWithContext(f, contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.DESKTOP)).observationContextId());
  }

  private long generateWithContext(Fixture f, String contextId) {
    seedUnrelatedContext(f, contextId);
    heartbeat.heartbeat(f.principal(), f.device(), f.sessionString(),
        new SessionDtos.HeartbeatRequest(Instant.now(), 100L, contextId));
    return events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).getFirst().getId();
  }

  @ParameterizedTest
  @ValueSource(strings = {"v1", "v3"})
  void listingEvaluatesElapsedOffTaskTimeWithoutWaitingForHeartbeat(String policy)
      throws Exception {
    var f = fixture(policy);
    String context = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.DESKTOP)).observationContextId();
    seedUnrelatedContext(f, context);
    assertTrue(events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).isEmpty());
    mvc.perform(auth(get(interventionsPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data.length()").value(1))
        .andExpect(jsonPath("$.data[0].observationContextId").value(context));
    // 다시 조회해도 같은 근거로 알림을 하나 더 만들지 않는다.
    mvc.perform(auth(get(interventionsPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data.length()").value(1));
    assertEquals(1, events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).size());
  }

  @Test
  void v3ForegroundChangeWaitsForNewDecisionAndNoneClosesTheEpisode() throws Exception {
    var f = fixture("v3");
    String first = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.DESKTOP)).observationContextId();
    seedUnrelatedContext(f, first);

    var moved = mvc.perform(auth(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
            .put(contextPath(f)), f).contentType(MediaType.APPLICATION_JSON)
        .content(json.writeValueAsString(contextRequest(2, Observer.DESKTOP))))
        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    final String next = json.readTree(moved).at("/data/observationContextId").asString();
    assertEquals(1L, snapshot(f).openEpisode());
    assertNull(snapshot(f).latestRun());
    mvc.perform(auth(get(interventionsPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data.length()").value(0));

    var observation = analysis(next, 2);
    var prepared = store.prepare(f.principal(), f.session(), observation);
    store.complete(f.principal(), prepared, observation, unrelated());
    mvc.perform(auth(get(interventionsPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data.length()").value(1))
        .andExpect(jsonPath("$.data[0].observationContextId").value(next))
        .andExpect(jsonPath("$.data[0].policyVersion").value("v3"));

    contexts.put(f.principal(), f.device(), f.sessionString(), contextRequest(3, Observer.NONE));
    assertNull(snapshot(f).openEpisode());
    assertEquals(InterventionDtos.Status.EXPIRED,
        events.findBySessionIdOrderByCreatedAtAscIdAsc(f.session()).getFirst().getStatus());
  }

  @Test
  void v3ExpiredForegroundLeaseEndsEpisodeEvenWithoutHeartbeat() {
    var f = fixture("v3");
    String first = contexts.put(f.principal(), f.device(), f.sessionString(),
        contextRequest(1, Observer.DESKTOP)).observationContextId();
    seedUnrelatedContext(f, first);
    jdbc.update("UPDATE session_observation_contexts SET valid_until=? WHERE id=?",
        java.sql.Timestamp.from(Instant.now().minusSeconds(1)), Long.parseLong(first));

    contexts.put(f.principal(), f.device(), f.sessionString(), contextRequest(2, Observer.DESKTOP));
    assertNull(snapshot(f).openEpisode());
  }

  @Test
  void listingPresentsExpiredStatusWithoutUpdatingTheStoredIntervention() throws Exception {
    var f = fixture();
    long event = generate(f);
    Instant expired = Instant.now().minusSeconds(1);
    jdbc.update("UPDATE intervention_events SET created_at=?,expires_at=? WHERE id=?",
        java.sql.Timestamp.from(expired.minusSeconds(30)), java.sql.Timestamp.from(expired), event);
    mvc.perform(auth(get(interventionsPath(f)), f)).andExpect(status().isOk())
        .andExpect(jsonPath("$.data[0].status").value("EXPIRED"));
    assertEquals("PENDING", jdbc.queryForObject(
        "SELECT status FROM intervention_events WHERE id=?", String.class, event));
  }

  /** 종료 요약은 SENT가 확인된 알림만 전송 순서로 돌려준다(#418). */
  @Test
  void summaryListsOnlySentInterventions() throws Exception {
    var f = fixture();
    long event = generate(f);
    String path = "/api/v1/sessions/" + f.session() + "/summary";
    tx.executeWithoutResult(ignored -> sessions.findById(f.session()).orElseThrow()
        .end(Instant.now(), 1000));
    mvc.perform(get(path).header("Authorization", "Bearer " + f.account().accessToken()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.interventionHistory.length()").value(0));

    deliveries.receive(f.principal(), f.device(), Long.toString(event),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.SENT));
    mvc.perform(get(path).header("Authorization", "Bearer " + f.account().accessToken()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.interventionHistory.length()").value(1))
        .andExpect(jsonPath("$.data.interventionHistory[0].interventionId")
            .value(Long.toString(event)))
        .andExpect(jsonPath("$.data.interventionHistory[0].type").value("OFF_TASK"))
        .andExpect(jsonPath("$.data.interventionHistory[0].deliveredAt").isNotEmpty())
        .andExpect(jsonPath("$.data.interventionHistory[0].returnedPromptly").hasJsonPath())
        .andExpect(jsonPath("$.data.interventionHistory[0].returnedPromptly").isEmpty());
  }

  @ParameterizedTest
  @CsvSource({"0,true", "30000,true", "30001,false"})
  void summaryReportsPromptlyReturnedFromFirstSentTime(long elapsedMs, boolean expected)
      throws Exception {
    var f = fixture();
    tx.executeWithoutResult(status -> {
      var session = sessions.findById(f.session()).orElseThrow();
      var sentAt = session.getStartedAt().plusSeconds(90);
      var returnAt = sentAt.plusMillis(elapsedMs);
      var event = InterventionEventEntity.offTask(f.session(), 1, "[\"MOLE_UI\"]",
          session.getInterventionPolicyVersion(), session.getLastResumedAt(),
          sentAt.minusSeconds(5));
      event.confirmDelivery(sentAt);
      events.save(event);
      var request = new AnalysisDtos.Request(UUID.randomUUID().toString(),
          AnalysisDtos.ContentSource.DESKTOP_APP_OCR, returnAt, BigDecimal.ONE,
          null, null, null);
      var run = AnalysisRunEntity.reserve(session,
          devices.getReferenceById(f.principal().deviceId()), request, returnAt);
      run.complete(new AnalysisDecision(AnalysisDtos.Relation.RELATED, .9,
          AnalysisDtos.ReasonCode.SEMANTIC_GOAL_MATCH, AnalysisDtos.AnalysisStatus.COMPLETED,
          "synthetic-test", "synthetic-test"));
      runs.save(run);
      session.end(session.getStartedAt().plusSeconds(140), 140_000);
    });
    mvc.perform(get("/api/v1/sessions/" + f.session() + "/summary")
            .header("Authorization", "Bearer " + f.account().accessToken()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.interventionHistory[0].returnedAt").isNotEmpty())
        .andExpect(jsonPath("$.data.interventionHistory[0].returnedPromptly").value(expected));
  }

  /** 유예가 지난 삭제 계정의 학습 기록만 지우고, 동의 이력과 다른 사용자 기록은 남긴다(#299). */
  @Test
  void deletedAccountLearningDataIsPurgedAfterGraceOnly() {
    var deleted = fixture();
    long event = generate(deleted);
    deliveries.receive(deleted.principal(), deleted.device(), Long.toString(event),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.SENT));
    jdbc.update("INSERT INTO learning_summaries(session_id,summary_status,key_concepts,"
        + "attempt_count) VALUES(?,'QUEUED','[]',0)", deleted.session());
    jdbc.update("INSERT INTO learning_review_evidences(session_id,concept_label,evidence_type,"
        + "observed_at,content_source,dedupe_hash,created_at) VALUES(?,?,?,?,?,?,?)",
        deleted.session(), "트랜잭션", "CONCEPT", java.sql.Timestamp.from(Instant.now()),
        "CHROME_DOM", "a".repeat(64), java.sql.Timestamp.from(Instant.now()));
    var kept = fixture();
    generate(kept);
    var recent = fixture();
    long deletedUser = deleted.principal().userId();
    jdbc.update("UPDATE users SET deleted_at=? WHERE id=?",
        java.sql.Timestamp.from(Instant.now().minus(java.time.Duration.ofDays(2))), deletedUser);
    jdbc.update("UPDATE users SET deleted_at=? WHERE id=?",
        java.sql.Timestamp.from(Instant.now().minusSeconds(3600)), recent.principal().userId());

    jdbc.update("INSERT INTO session_goals(session_id,position,goal_id,goal_text_snapshot) "
        + "SELECT id,1,goal_id,'목표' FROM learning_sessions WHERE id=?", deleted.session());
    jdbc.update("INSERT INTO session_retrospectives(session_id,rating,reason_codes_json,created_at,"
        + "updated_at) VALUES (?,'GOOD','[]',?,?)", deleted.session(),
        java.sql.Timestamp.from(Instant.now()), java.sql.Timestamp.from(Instant.now()));
    jdbc.update("INSERT INTO session_pauses(session_id,paused_at,pause_reason) VALUES (?,?,'USER')",
        deleted.session(), java.sql.Timestamp.from(Instant.now().minusSeconds(60)));

    assertTrue(purge.purgeDue(Instant.now()) >= 1);

    for (String table : List.of("session_goals", "session_retrospectives", "session_pauses",
        "intervention_events",
        "intervention_policy_states",
        "learning_review_evidences", "learning_summaries", "analysis_runs",
        "session_observation_contexts")) {
      assertEquals(0, count("SELECT count(*) FROM " + table + " WHERE session_id=?",
          deleted.session()), table);
    }
    assertEquals(0, count("SELECT count(*) FROM intervention_deliveries WHERE intervention_id=?",
        event));
    for (String table : List.of("learning_sessions", "goals", "goal_clarification_sessions",
        "idempotency_records", "user_focus_settings", "user_analysis_excluded_domains")) {
      assertEquals(0, count("SELECT count(*) FROM " + table + " WHERE user_id=?", deletedUser),
          table);
    }
    // 동의 이력(3년 보관)과 익명화된 계정 행은 남긴다.
    assertEquals(3, count("SELECT count(*) FROM user_consents WHERE user_id=?", deletedUser));
    assertEquals(1, count("SELECT count(*) FROM users WHERE id=?", deletedUser));
    // 다른 사용자와 유예 중인 삭제 계정은 그대로다.
    assertEquals(1, count("SELECT count(*) FROM intervention_events WHERE session_id=?",
        kept.session()));
    assertEquals(1, count("SELECT count(*) FROM learning_sessions WHERE id=?", recent.session()));
    assertEquals(0, purge.purgeDue(Instant.now()));
  }

  /** 종료 후 1년이 지난 세션만 하위 기록과 함께 지우고 목표·다른 세션은 남긴다(#389). */
  @Test
  void sessionDataIsPurgedOneYearAfterEnd() {
    var expired = fixture();
    long event = generate(expired);
    deliveries.receive(expired.principal(), expired.device(), Long.toString(event),
        delivery(UUID.randomUUID().toString(), InterventionDtos.DispatchStatus.SENT));
    jdbc.update("INSERT INTO learning_summaries(session_id,summary_status,key_concepts,"
        + "attempt_count) VALUES(?,'QUEUED','[]',0)", expired.session());
    jdbc.update("INSERT INTO learning_review_evidences(session_id,concept_label,evidence_type,"
        + "observed_at,content_source,dedupe_hash,created_at) VALUES(?,?,?,?,?,?,?)",
        expired.session(), "트랜잭션", "CONCEPT", java.sql.Timestamp.from(Instant.now()),
        "CHROME_DOM", "b".repeat(64), java.sql.Timestamp.from(Instant.now()));
    jdbc.update("INSERT INTO session_goals(session_id,position,goal_id,goal_text_snapshot) "
        + "SELECT id,1,goal_id,'목표' FROM learning_sessions WHERE id=?", expired.session());
    jdbc.update("INSERT INTO session_retrospectives(session_id,rating,reason_codes_json,created_at,"
        + "updated_at) VALUES (?,'GOOD','[]',?,?)", expired.session(),
        java.sql.Timestamp.from(Instant.now()), java.sql.Timestamp.from(Instant.now()));
    jdbc.update("INSERT INTO session_pauses(session_id,paused_at,pause_reason) VALUES (?,?,'USER')",
        expired.session(), java.sql.Timestamp.from(Instant.now().minusSeconds(60)));
    var recent = fixture();
    generate(recent);
    final var running = fixture();
    Instant end = Instant.now().minus(java.time.Duration.ofDays(365))
        .truncatedTo(java.time.temporal.ChronoUnit.MICROS);
    tx.executeWithoutResult(ignored -> {
      sessions.findById(expired.session()).orElseThrow().end(end, 1000);
      sessions.findById(recent.session()).orElseThrow().end(end.plusSeconds(1), 1000);
    });

    assertEquals(0, retention.purgeDue(end.plus(java.time.Duration.ofDays(365)).minusSeconds(1)));
    assertEquals(1, count("SELECT count(*) FROM learning_sessions WHERE id=?", expired.session()));

    assertEquals(1, retention.purgeDue(end.plus(java.time.Duration.ofDays(365))));
    for (String table : List.of("session_goals", "session_retrospectives", "session_pauses",
        "intervention_events", "intervention_policy_states", "learning_review_evidences",
        "learning_summaries", "analysis_runs", "session_observation_contexts")) {
      assertEquals(0, count("SELECT count(*) FROM " + table + " WHERE session_id=?",
          expired.session()), table);
    }
    assertEquals(0, count("SELECT count(*) FROM intervention_deliveries WHERE intervention_id=?",
        event));
    assertEquals(0, count("SELECT count(*) FROM learning_sessions WHERE id=?", expired.session()));
    // 목표는 세션 데이터가 아니므로 남는다. 1년 미만 세션과 진행 중 세션도 그대로다.
    assertTrue(count("SELECT count(*) FROM goals WHERE user_id=?",
        expired.principal().userId()) >= 1);
    assertEquals(1, count("SELECT count(*) FROM intervention_events WHERE session_id=?",
        recent.session()));
    assertEquals(1, count("SELECT count(*) FROM learning_sessions WHERE id=?", running.session()));
    assertEquals(0, retention.purgeDue(end.plus(java.time.Duration.ofDays(365))));
  }

  private int count(String sql, long id) {
    return jdbc.queryForObject(sql, Integer.class, id);
  }

  private void seedUnrelatedContext(Fixture f, String contextId) {
    // 시간 경과를 합성한다. 외부 AI 없이 실제 context 소속·정책·heartbeat·이벤트를 연결한다.
    Instant at = Instant.now().minusSeconds(70);
    jdbc.update("UPDATE session_observation_contexts SET created_at=?,valid_until=? WHERE id=?",
        java.sql.Timestamp.from(at.minusSeconds(1)),
        java.sql.Timestamp.from(Instant.now().plusSeconds(30)), Long.parseLong(contextId));
    tx.executeWithoutResult(ignored -> {
      users.findByIdForUpdate(f.principal().userId()).orElseThrow();
      var session = sessions.findOwnedForUpdate(f.session(), f.principal().userId()).orElseThrow();
      var run = AnalysisRunEntity.reserve(session,
          devices.getReferenceById(f.principal().deviceId()),
          analysis(contextId, 1), at);
      run.bindContext(Long.parseLong(contextId));
      runs.saveAndFlush(run);
      policy.prepared(session, run, true, false, at);
      run.complete(unrelated());
      policy.completed(session, run, at);
    });
  }

  private AnalysisDtos.Request analysis(String contextId, int sequence) {
    return new AnalysisDtos.Request(UUID.randomUUID().toString(),
        AnalysisDtos.ContentSource.DESKTOP_APP_OCR, Instant.now(), BigDecimal.valueOf(sequence),
        null, null, null, BigDecimal.valueOf(sequence), contextId);
  }

  private AnalysisDtos.Request messengerObservation(String contextId, int sequence, String id) {
    return new AnalysisDtos.Request(UUID.randomUUID().toString(),
        AnalysisDtos.ContentSource.APP_META, Instant.now(), BigDecimal.valueOf(sequence),
        AnalysisDtos.GuardStatus.MESSENGER,
        new AnalysisDtos.Metadata(null, null, null, null, id), null, BigDecimal.valueOf(sequence),
        contextId);
  }

  private AnalysisDecision unrelated() {
    return new AnalysisDecision(AnalysisDtos.Relation.UNRELATED, .9,
        AnalysisDtos.ReasonCode.SEMANTIC_GOAL_MISMATCH, AnalysisDtos.AnalysisStatus.COMPLETED,
        "synthetic-test", "synthetic-test");
  }

  private ObservationContextDtos.Put contextRequest(long sequence, Observer observer) {
    return new ObservationContextDtos.Put(UUID.randomUUID().toString(),
        BigDecimal.valueOf(sequence), observer);
  }

  private InterventionDtos.Delivery delivery(String nonce, InterventionDtos.DispatchStatus status) {
    return new InterventionDtos.Delivery(nonce, status,
        status == InterventionDtos.DispatchStatus.SENT
        ? List.of(SessionDtos.NotificationChannel.MOLE_UI) : List.of());
  }

  private Fixture fixture() {
    return fixture("v1");
  }

  private Fixture fixture(String policy) {
    var account = login.exchange(new GoogleExchangeRequest("code", "a".repeat(43), "test",
        "http://127.0.0.1:49152", new DesktopDevice(UUID.randomUUID().toString(), "QA", "MACOS")));
    return tx.execute(ignored -> {
      var user = users.findById(Long.parseLong(account.user().userId())).orElseThrow();
      var device = devices.findById(Long.parseLong(account.device().deviceId())).orElseThrow();
      var family = families.findByDeviceAndStatus(device.getId(), TokenFamilyEntity.Status.ACTIVE)
          .orElseThrow();
      for (var type : List.of(ConsentType.TERMS_OF_SERVICE, ConsentType.PRIVACY_POLICY,
          ConsentType.SCREEN_ANALYSIS)) {
        consents.save(UserConsentEntity.create(user, type, true, "2026-09-17", "QA",
            Instant.now()));
      }
      var goal = goals.save(GoalEntity.create(user, "합성 목표",
          GoalEntity.ConfirmationSource.MANUAL_CONFIRMED, Instant.now()));
      var session = sessions.saveAndFlush(LearningSessionEntity.create(user, goal, device, 1800000,
          "Asia/Seoul", LocalDate.now(), "{\"interventionLevel\":\"NORMAL\","
              + "\"notificationChannels\":[\"MOLE_UI\"],\"cameraAnalysisEnabled\":false}",
          policy, Instant.now().minusSeconds(150)));
      return new Fixture(account, new FocusOnPrincipal(user.getId(), device.getId(), family.getId(),
          device.getDeviceType()), session.getId());
    });
  }

  private java.net.http.HttpResponse<String> http(Fixture f, String method, String path,
      String body) throws Exception {
    String trace = UUID.randomUUID().toString();
    var request = java.net.http.HttpRequest.newBuilder(java.net.URI.create(
        "http://127.0.0.1:" + port + path))
        .header("Authorization", "Bearer " + f.account().accessToken())
        .header("X-Device-Id", f.device()).header("X-Trace-Id", trace)
        .header("Content-Type", "application/json")
        .method(method, body == null ? java.net.http.HttpRequest.BodyPublishers.noBody()
            : java.net.http.HttpRequest.BodyPublishers.ofString(body)).build();
    var response = java.net.http.HttpClient.newHttpClient()
        .send(request, java.net.http.HttpResponse.BodyHandlers.ofString());
    assertEquals(trace, response.headers().firstValue("X-Trace-Id").orElseThrow());
    return response;
  }

  private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request, Fixture f) {
    return request.header("Authorization", "Bearer " + f.account().accessToken())
        .header("X-Device-Id", f.device());
  }

  private String contextPath(Fixture f) {
    return "/api/v1/sessions/" + f.session() + "/observation-context";
  }

  private String interventionsPath(Fixture f) {
    return "/api/v1/sessions/" + f.session() + "/interventions";
  }

  private String deliveryPath(long id) {
    return "/api/v1/interventions/" + id + "/deliveries";
  }

  private record Fixture(LoginResponse account, FocusOnPrincipal principal, long session) {
    String device() {
      return Long.toString(principal.deviceId());
    }

    String sessionString() {
      return Long.toString(session);
    }
  }
}
