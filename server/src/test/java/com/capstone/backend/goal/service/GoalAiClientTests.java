package com.capstone.backend.goal.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.net.httpserver.HttpServer;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

/** 루프백 AI stub으로 목표 확인 요청의 전송 형식을 검증한다. */
class GoalAiClientTests {
  /** uvicorn은 Upgrade 헤더가 있으면 본문을 버리므로 HTTP/1.1 평문으로만 보내야 한다. */
  @Test
  void sendsPlainHttp11JsonBodyWithoutUpgradeHeaders() throws Exception {
    AtomicReference<String> upgrade = new AtomicReference<>("unset");
    AtomicReference<String> authorization = new AtomicReference<>();
    AtomicReference<String> body = new AtomicReference<>();
    HttpServer server = HttpServer.create(new InetSocketAddress(
        InetAddress.getLoopbackAddress(), 0), 0);
    server.createContext("/internal/v1/goals/clarify", exchange -> {
      upgrade.set(exchange.getRequestHeaders().getFirst("Upgrade"));
      authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
      body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
      byte[] response = "{\"data\":{\"clarityStatus\":\"CLEAR\"}}"
          .getBytes(StandardCharsets.UTF_8);
      exchange.getResponseHeaders().add("Content-Type", "application/json");
      exchange.sendResponseHeaders(200, response.length);
      exchange.getResponseBody().write(response);
      exchange.close();
    });
    server.start();
    try {
      var client = new GoalAiClient(new ObjectMapper(),
          "http://127.0.0.1:" + server.getAddress().getPort(), "server-only-key");
      var result = client.clarify(Map.of("requestId", "r1", "goalText", "토익 점수 올리기"));
      assertEquals("CLEAR", result.path("data").path("clarityStatus").asText());
      assertNull(upgrade.get());
      assertEquals("Bearer server-only-key", authorization.get());
      assertTrue(body.get().contains("토익 점수 올리기"));
    } finally {
      server.stop(0);
    }
  }

  /** 분석 AI와 공유하는 서버 전용 키가 없으면 요청을 보내지 않고 안전하게 실패한다. */
  @Test
  void rejectsBeforeSendingWhenApiKeyIsBlank() {
    var client = new GoalAiClient(new ObjectMapper(), "http://127.0.0.1:8000", "");
    var exception = assertThrows(GoalAiClient.GoalAiException.class,
        () -> client.clarify(Map.of("requestId", "r1", "goalText", "토익 점수 올리기")));
    assertEquals(GoalAiClient.Failure.UNAVAILABLE, exception.failure());
    assertTrue(!exception.retryable());
  }

  /** Docker 실행용 호스트 게이트웨이 이름은 허용하고 그 밖의 호스트는 생성 시점에 거절한다. */
  @Test
  void allowsOnlyLoopbackAndDockerHostGatewayNames() {
    new GoalAiClient(new ObjectMapper(), "http://host.docker.internal:8000", "key");
    new GoalAiClient(new ObjectMapper(), "", "key");
    for (String blocked : new String[] {"http://example.com:8000", "http://10.0.0.5:8000",
        "http://host.docker.internal.evil.com:8000"}) {
      assertThrows(IllegalStateException.class,
          () -> new GoalAiClient(new ObjectMapper(), blocked, "key"), blocked);
    }
  }

  /** 502/503 본문의 retryable 값이 그대로 재시도 가능 여부가 되고, 없거나 깨지면 false다. */
  @Test
  void mapsRetryableFlagFromUnavailableBody() throws Exception {
    assertRetryable(503, "{\"retryable\": true}", true);
    assertRetryable(502, "{\"retryable\": true}", true);
    assertRetryable(503, "{\"retryable\": false}", false);
    assertRetryable(503, "not-json", false);
  }

  private void assertRetryable(int status, String payload, boolean expected) throws Exception {
    HttpServer server = HttpServer.create(new InetSocketAddress(
        InetAddress.getLoopbackAddress(), 0), 0);
    server.createContext("/internal/v1/goals/profile", exchange -> {
      exchange.getRequestBody().readAllBytes();
      byte[] response = payload.getBytes(StandardCharsets.UTF_8);
      exchange.sendResponseHeaders(status, response.length);
      exchange.getResponseBody().write(response);
      exchange.close();
    });
    server.start();
    try {
      var client = new GoalAiClient(new ObjectMapper(),
          "http://127.0.0.1:" + server.getAddress().getPort(), "key");
      var exception = assertThrows(GoalAiClient.GoalAiException.class,
          () -> client.profile("토익 점수 올리기", "ko-KR"));
      assertEquals(GoalAiClient.Failure.UNAVAILABLE, exception.failure());
      assertEquals(expected, exception.retryable());
    } finally {
      server.stop(0);
    }
  }

  /** 상한을 넘는 응답은 재시도 없이 INVALID_RESPONSE로 거절한다. */
  @Test
  void rejectsOversizedResponse() throws Exception {
    HttpServer server = HttpServer.create(new InetSocketAddress(
        InetAddress.getLoopbackAddress(), 0), 0);
    server.createContext("/internal/v1/goals/profile", exchange -> {
      exchange.getRequestBody().readAllBytes();
      byte[] response = new byte[70_000];
      java.util.Arrays.fill(response, (byte) 'a');
      exchange.sendResponseHeaders(200, response.length);
      exchange.getResponseBody().write(response);
      exchange.close();
    });
    server.start();
    try {
      var client = new GoalAiClient(new ObjectMapper(),
          "http://127.0.0.1:" + server.getAddress().getPort(), "key");
      var exception = assertThrows(GoalAiClient.GoalAiException.class,
          () -> client.profile("토익 점수 올리기", "ko-KR"));
      assertEquals(GoalAiClient.Failure.INVALID_RESPONSE, exception.failure());
      assertTrue(!exception.retryable());
    } finally {
      server.stop(0);
    }
  }
}
