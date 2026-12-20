package com.capstone.backend.common.api;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.json.JsonMapper;

/** 최소 앱 버전 필터의 판정 규칙, 면제 경로와 Security 앞 순서를 검증한다. */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@TestPropertySource(properties = "focuson.app.minimum-version=0.2.0")
class AppVersionFilterTests {
  @LocalServerPort private int port;
  private final HttpClient client = HttpClient.newHttpClient();

  @Test
  void olderVersionGets426WithDetailsAndRequestId() throws Exception {
    var response = send("GET", "/api/v1/auth/me", "0.1.0");
    assertEquals(426, response.statusCode());
    assertTrue(response.headers().firstValue("X-Trace-Id").isPresent());
    var body = JsonMapper.builder().build().readTree(response.body());
    assertEquals("APP_UPDATE_REQUIRED", body.path("code").asString());
    assertEquals("앱을 업데이트해 주세요.", body.path("message").asString());
    assertEquals(false, body.path("retryable").asBoolean());
    assertTrue(body.path("retryAfterSeconds").isNull());
    assertTrue(body.path("requestId").asString().startsWith("req_"));
    assertEquals("0.2.0", body.path("details").path("minimumAppVersion").asString());
  }

  @Test
  void numericComparisonNotString() throws Exception {
    assertEquals(426, send("GET", "/api/v1/auth/me", "0.1.99").statusCode());
    assertEquals(426, send("GET", "/api/v1/auth/me", "0.1.0").statusCode());
  }

  @Test
  void equalOrNewerPassesThrough() throws Exception {
    assertNotEquals(426, send("GET", "/api/v1/auth/me", "0.2.0").statusCode());
    assertNotEquals(426, send("GET", "/api/v1/auth/me", "0.10.0").statusCode());
    assertNotEquals(426, send("GET", "/api/v1/auth/me", "1.0.0").statusCode());
  }

  @Test
  void missingMalformedOrMultipleHeadersPass() throws Exception {
    assertNotEquals(426, send("GET", "/api/v1/auth/me", null).statusCode());
    for (String bad : new String[] {"1.0", "1.0.0-beta", "v1.0.0", "abc", "0.1.0.0", "0.1.a"}) {
      assertNotEquals(426, send("GET", "/api/v1/auth/me", bad).statusCode(), bad);
    }
    var request = HttpRequest.newBuilder(uri("/api/v1/auth/me"))
        .header("X-FocusOn-App-Version", "0.1.0").header("X-FocusOn-App-Version", "0.1.1")
        .GET().build();
    assertNotEquals(426, client.send(request, HttpResponse.BodyHandlers.ofString()).statusCode());
  }

  @Test
  void oldVersionWithoutTokenGets426NotUnauthorized() throws Exception {
    // Security보다 먼저 실행되므로 토큰이 없거나 만료돼도 401이 아니라 426이어야 한다.
    assertEquals(426, send("GET", "/api/v1/auth/me", "0.1.0").statusCode());
  }

  @Test
  void exemptRoutesAndHealthAreNotBlocked() throws Exception {
    assertNotEquals(426, send("POST", "/api/v1/auth/logout", "0.1.0").statusCode());
    assertNotEquals(426, send("POST", "/api/v1/auth/refresh", "0.1.0").statusCode());
    assertNotEquals(426, send("DELETE", "/api/v1/users/me", "0.1.0").statusCode());
    assertNotEquals(426, send("OPTIONS", "/api/v1/auth/me", "0.1.0").statusCode());
    assertNotEquals(426, send("GET", "/actuator/health", "0.1.0").statusCode());
    // 면제는 지정한 메서드만이다.
    assertEquals(426, send("GET", "/api/v1/users/me", "0.1.0").statusCode());
  }

  @Test
  void blankMinimumDisablesFilter() throws Exception {
    var filter = new AppVersionFilter(JsonMapper.builder().build(), "");
    var request = new org.springframework.mock.web.MockHttpServletRequest("GET", "/api/v1/x");
    request.setServletPath("/api/v1/x");
    request.addHeader("X-FocusOn-App-Version", "0.0.1");
    var response = new org.springframework.mock.web.MockHttpServletResponse();
    filter.doFilter(request, response, (req, res) ->
        ((org.springframework.mock.web.MockHttpServletResponse) res).setStatus(204));
    assertEquals(204, response.getStatus());
  }

  @Test
  void invalidMinimumFailsFast() {
    var mapper = JsonMapper.builder().build();
    assertThrows(IllegalStateException.class, () -> new AppVersionFilter(mapper, "0.2"));
    assertThrows(IllegalStateException.class, () -> new AppVersionFilter(mapper, "v0.2.0"));
  }

  private URI uri(String path) {
    return URI.create("http://127.0.0.1:" + port + path);
  }

  private HttpResponse<String> send(String method, String path, String version) throws Exception {
    var builder = HttpRequest.newBuilder(uri(path));
    if (version != null) {
      builder.header("X-FocusOn-App-Version", version);
    }
    var body = method.equals("GET") || method.equals("OPTIONS") || method.equals("DELETE")
        ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString("{}");
    builder.header("Content-Type", "application/json").method(method, body);
    return client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
  }
}
