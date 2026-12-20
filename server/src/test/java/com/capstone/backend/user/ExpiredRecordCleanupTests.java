package com.capstone.backend.user;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.capstone.backend.common.retention.ExpiredRecordCleanup;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

/** 만료된 멱등성 기록·목표 명확화 이력만 지우고 유효한 행은 남기는지 검증한다. */
@SpringBootTest
@ActiveProfiles({"local", "test"})
class ExpiredRecordCleanupTests {
  private static final long USER = 9_200_001L;
  @Autowired private JdbcTemplate jdbc;
  @Autowired private ExpiredRecordCleanup cleanup;

  @BeforeEach
  void setUp() {
    clean();
    Timestamp ts = Timestamp.from(Instant.now());
    jdbc.update("INSERT INTO users(id, onboarding_status, user_time_zone, created_at,"
        + " updated_at) VALUES (?, 'INCOMPLETE', 'Asia/Seoul', ?, ?)", USER, ts, ts);
  }

  @AfterEach
  void clean() {
    jdbc.update("DELETE FROM idempotency_records WHERE user_id = ?", USER);
    jdbc.update("DELETE FROM goal_clarification_sessions WHERE user_id = ?", USER);
    jdbc.update("DELETE FROM users WHERE id = ?", USER);
  }

  @Test
  void deletesOnlyExpiredIdempotencyRecords() {
    Instant now = Instant.now();
    idempotency(now.minus(1, ChronoUnit.HOURS));
    idempotency(now.minus(1, ChronoUnit.SECONDS));
    idempotency(now.plus(1, ChronoUnit.HOURS));

    cleanup.purgeExpired(now);

    assertEquals(1, count("idempotency_records"));
  }

  @Test
  void deletesOnlyExpiredClarificationSessions() {
    Instant now = Instant.now();
    clarification(now.minus(25, ChronoUnit.HOURS));
    clarification(now.plus(23, ChronoUnit.HOURS));

    cleanup.purgeExpired(now);

    assertEquals(1, count("goal_clarification_sessions"));
  }

  @Test
  void drainsBacklogLargerThanOneBatch() {
    Instant now = Instant.now();
    for (int i = 0; i < 1200; i++) {
      idempotency(now.minus(1, ChronoUnit.DAYS));
    }

    int[] deleted = cleanup.purgeExpired(now);

    assertEquals(1200, deleted[0]);
    assertEquals(0, count("idempotency_records"));
  }

  private int count(String table) {
    return jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE user_id = ?",
        Integer.class, USER);
  }

  private void idempotency(Instant expiresAt) {
    jdbc.update("INSERT INTO idempotency_records(user_id, scope, idempotency_key, request_hash,"
        + " response_status, response_body_json, expires_at, created_at)"
        + " VALUES (?, 'CREATE_SESSION', ?, ?, 200, '{}', ?, ?)", USER, UUID.randomUUID(),
        "a".repeat(64), Timestamp.from(expiresAt), Timestamp.from(Instant.now()));
  }

  private void clarification(Instant expiresAt) {
    Timestamp ts = Timestamp.from(Instant.now());
    jdbc.update("INSERT INTO goal_clarification_sessions(user_id, goal_text, conversation_turn,"
        + " state_json, status, version, expires_at, created_at, updated_at)"
        + " VALUES (?, 'g', 0, '{}', 'READY', 0, ?, ?, ?)", USER, Timestamp.from(expiresAt),
        ts, ts);
  }
}
