package com.capstone.backend.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.capstone.backend.auth.persistence.UserEntity;
import com.capstone.backend.auth.persistence.UserRepository;
import com.capstone.backend.auth.service.TokenSecrets;
import com.capstone.backend.common.api.RequestIdFilter;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.json.JsonMapper;

/** 1회용 시연 티켓 교환과 거절 조건을 실제 보안 필터로 검증한다(#508). */
@SpringBootTest(properties = "focuson.demo-login.enabled=true")
@ActiveProfiles({"local", "test"})
@Transactional
class DemoLoginApiTests {
  @Autowired private WebApplicationContext context;
  @Autowired private UserRepository users;
  @Autowired private JdbcTemplate jdbc;
  private MockMvc mvc;

  @BeforeEach
  void setUp() {
    mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
        .addFilters(new RequestIdFilter()).build();
  }

  @Test
  void ticketIssuesWorkingDesktopTokensExactlyOnce() throws Exception {
    long userId = users.saveAndFlush(new UserEntity()).getId();
    String ticket = ticket(userId, 3600);
    var response = mvc.perform(exchange(ticket)).andExpect(status().isCreated())
        .andExpect(jsonPath("$.data.user.userId").value(Long.toString(userId)))
        .andExpect(jsonPath("$.data.device.deviceType").value("DESKTOP"))
        .andExpect(jsonPath("$.data.refreshToken").isString())
        .andExpect(jsonPath("$.data.accessTokenExpiresAt").isString())
        .andExpect(jsonPath("$.data.onboardingStatus").value("INCOMPLETE"))
        .andReturn().getResponse().getContentAsString();
    var data = JsonMapper.builder().build().readTree(response).path("data");
    mvc.perform(get("/api/v1/auth/me")
            .header("Authorization", "Bearer " + data.path("accessToken").asString()))
        .andExpect(status().isOk());
    mvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
            .content("{\"refreshToken\":\"" + data.path("refreshToken").asString() + "\"}"))
        .andExpect(status().isOk());
    mvc.perform(exchange(ticket)).andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("AUTH_RELOGIN_REQUIRED"));
  }

  @Test
  void expiredUnknownDeletedAndMalformedRequestsAreRejected() throws Exception {
    long userId = users.saveAndFlush(new UserEntity()).getId();
    mvc.perform(exchange(ticket(userId, -1))).andExpect(status().isUnauthorized());
    mvc.perform(exchange("x".repeat(43))).andExpect(status().isUnauthorized());
    mvc.perform(exchange("short")).andExpect(status().isBadRequest());
    var removed = new UserEntity();
    removed.setDeletedAt(Instant.now());
    long deleted = users.saveAndFlush(removed).getId();
    String orphan = ticket(deleted, 3600);
    mvc.perform(exchange(orphan)).andExpect(status().isUnauthorized());
    assertEquals(0, jdbc.queryForObject(
        "SELECT count(*) FROM user_devices WHERE user_id IN (?, ?)", Integer.class,
        userId, deleted));
  }

  private String ticket(long userId, long seconds) {
    String ticket = TokenSecrets.newRefreshToken();
    jdbc.update("INSERT INTO demo_login_tickets (ticket_hash, user_id, expires_at) "
        + "VALUES (?, ?, ?)", TokenSecrets.hash(ticket), userId,
        Timestamp.from(Instant.now().plusSeconds(seconds)));
    return ticket;
  }

  private static org.springframework.test.web.servlet.RequestBuilder exchange(String ticket) {
    return post("/api/v1/auth/demo/exchange").contentType(MediaType.APPLICATION_JSON)
        .with(request -> {
          request.setRemoteAddr("demo-" + UUID.randomUUID());
          return request;
        })
        .content("{\"ticket\":\"" + ticket + "\",\"device\":{\"installationId\":\"booth-"
            + UUID.randomUUID() + "\",\"deviceName\":\"부스 Mac\",\"platform\":\"MACOS\"}}");
  }
}
