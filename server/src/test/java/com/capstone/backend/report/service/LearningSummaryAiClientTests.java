package com.capstone.backend.report.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

/** 마감 시간이 헤더뿐 아니라 응답 본문 읽기까지 적용되는지 실제 HTTP로 확인한다. */
class LearningSummaryAiClientTests {
  private static final String PATH = "/internal/v1/learning-summaries";
  private static final Duration TIMEOUT = Duration.ofSeconds(1);
  private final CountDownLatch release = new CountDownLatch(1);
  private HttpServer server;
  private LearningSummaryAiClient client;

  @BeforeEach
  void start() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.setExecutor(Executors.newCachedThreadPool());
    server.start();
    client = new LearningSummaryAiClient(JsonMapper.builder().build(),
        "http://127.0.0.1:" + server.getAddress().getPort(), "test-key", TIMEOUT);
  }

  @AfterEach
  void stop() {
    release.countDown();
    server.stop(0);
  }

  @Test
  void completeResponseIsParsed() {
    respond(exchange -> {
      byte[] body = ("{\"status\":\"READY\",\"summary\":{\"overview\":\"정리\","
          + "\"keyConcepts\":[{\"name\":\"MVCC\",\"briefExplanation\":\"설명\","
          + "\"sessionEvidence\":\"근거\"}],\"nextStartPrompt\":\"다음\"},"
          + "\"acceptedCount\":2,\"failureCodes\":[],\"modelVersion\":\"summary-v1\","
          + "\"promptVersion\":\"p1\"}").getBytes(StandardCharsets.UTF_8);
      exchange.sendResponseHeaders(200, body.length);
      exchange.getResponseBody().write(body);
      exchange.close();
    });
    var draft = generate();
    assertEquals("정리", draft.overview());
    assertEquals("summary-v1", draft.modelVersion());
  }

  @Test
  void requestMatchesAiContractExactly() {
    respond(exchange -> {
      byte[] body = "{\"status\":\"INSUFFICIENT_DATA\",\"summary\":null,\"acceptedCount\":1,"
          .concat("\"failureCodes\":[],\"modelVersion\":\"m\",\"promptVersion\":\"p\"}")
          .getBytes(StandardCharsets.UTF_8);
      exchange.sendResponseHeaders(200, body.length);
      exchange.getResponseBody().write(body);
      exchange.close();
    });
    var failure = org.junit.jupiter.api.Assertions.assertThrows(
        LearningSummaryAiClient.AiFailure.class, this::generate);
    assertEquals(LearningSummaryAiClient.INSUFFICIENT_DATA, failure.code());
    var json = new tools.jackson.databind.ObjectMapper().readTree(lastBody.get());
    org.junit.jupiter.api.Assertions.assertTrue(json.isObject(), lastBody.get());
    assertEquals(java.util.Set.of("sessionId", "goalSnapshot", "recordConsent", "reviewEvidence"),
        names(json));
    org.junit.jupiter.api.Assertions.assertTrue(json.path("recordConsent").isBoolean()
        && json.path("recordConsent").booleanValue(), lastBody.get());
    var evidence = json.path("reviewEvidence").get(0);
    assertEquals(java.util.Set.of("concept"), names(evidence));
    assertEquals("개념", evidence.path("concept").asString());
  }

  @Test
  void unprocessableInputIsNotRetryable() {
    respond(exchange -> {
      exchange.sendResponseHeaders(422, -1);
      exchange.close();
    });
    var failure = org.junit.jupiter.api.Assertions.assertThrows(
        LearningSummaryAiClient.AiFailure.class, this::generate);
    assertEquals(LearningSummaryAiClient.INVALID_INPUT, failure.code());
  }

  @Test
  void stalledBodyAfterHeadersTimesOut() {
    respond(exchange -> {
      exchange.sendResponseHeaders(200, 0);
      exchange.getResponseBody().write("{\"overview\":".getBytes(StandardCharsets.UTF_8));
      exchange.getResponseBody().flush();
      awaitRelease();
      exchange.close();
    });
    assertTimesOutWithinDeadline();
  }

  @Test
  void missingHeadersTimesOut() {
    respond(exchange -> {
      awaitRelease();
      exchange.close();
    });
    assertTimesOutWithinDeadline();
  }

  private void assertTimesOutWithinDeadline() {
    long started = System.nanoTime();
    var failure = assertThrows(LearningSummaryAiClient.AiFailure.class, this::generate);
    long elapsed = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started);
    assertEquals("AI_TIMEOUT", failure.code());
    assertTrue(elapsed < TIMEOUT.toMillis() + 3000, "took " + elapsed + "ms");
  }

  private static java.util.Set<String> names(tools.jackson.databind.JsonNode node) {
    var result = new java.util.HashSet<String>();
    node.propertyNames().forEach(result::add);
    return result;
  }

  private LearningSummaryAiClient.Draft generate() {
    return client.generate("1-1", 1L, "목표",
        List.of(new LearningSummaryAiClient.Evidence("개념")), null);
  }

  private final java.util.concurrent.atomic.AtomicReference<String> lastBody =
      new java.util.concurrent.atomic.AtomicReference<>();

  private void respond(com.sun.net.httpserver.HttpHandler handler) {
    server.createContext(PATH, exchange -> {
      lastBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
      handler.handle(exchange);
    });
  }

  private void awaitRelease() {
    try {
      release.await(30, TimeUnit.SECONDS);
    } catch (InterruptedException exception) {
      Thread.currentThread().interrupt();
    }
  }
}
