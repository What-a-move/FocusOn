package com.capstone.backend.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;

/**
 * nginx 뒤에서 사용자 IP를 X-Forwarded-For로 읽어 IP별 한도가 사용자마다 따로 세어지는지 실제 Tomcat으로
 * 검증한다(#528). 신뢰 프록시(여기서는 127.0.0.1)가 붙인 가장 오른쪽 값만 쓰므로 왼쪽의 가짜 값은 무시한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"local", "test"})
class ForwardedClientIpApiTests {
  @LocalServerPort private int port;
  private final HttpClient client = HttpClient.newHttpClient();

  @Test
  void refreshIpLimitIsCountedPerForwardedClientAddress() throws Exception {
    String first = "198.51.100." + (int) (Math.random() * 200 + 1);
    for (int i = 0; i < 300; i++) {
      assertNotEquals(429, refresh(first), "request " + (i + 1));
    }
    assertEquals(429, refresh(first));
    // 왼쪽에 가짜 주소를 붙여도 가장 오른쪽 실제 주소가 같으면 같은 한도를 쓴다.
    assertEquals(429, refresh("203.0.113.9, " + first));
    // 다른 사용자 주소는 영향을 받지 않는다.
    assertNotEquals(429, refresh("203.0.113." + (int) (Math.random() * 200 + 1)));
  }

  private int refresh(String forwardedFor) throws Exception {
    var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port
            + "/api/v1/auth/refresh"))
        .header("Content-Type", "application/json").header("X-Forwarded-For", forwardedFor)
        .POST(HttpRequest.BodyPublishers.ofString("{\"refreshToken\":\"synthetic-unknown\"}"))
        .build();
    return client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
  }
}
