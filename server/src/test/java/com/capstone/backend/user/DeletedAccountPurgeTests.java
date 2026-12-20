package com.capstone.backend.user;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.capstone.backend.user.service.DeletedAccountPurge;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

/** 탈퇴 계정 정리가 기기 표시 이름(실명이 섞일 수 있음)을 익명화하는지 검증한다. */
@SpringBootTest
@ActiveProfiles({"local", "test"})
class DeletedAccountPurgeTests {
  private static final long DELETED_USER = 9_100_001L;
  private static final long ACTIVE_USER = 9_100_002L;
  @Autowired private JdbcTemplate jdbc;
  @Autowired private DeletedAccountPurge purge;

  @AfterEach
  void clean() {
    jdbc.update("DELETE FROM user_devices WHERE user_id IN (?, ?)", DELETED_USER, ACTIVE_USER);
    jdbc.update("DELETE FROM users WHERE id IN (?, ?)", DELETED_USER, ACTIVE_USER);
  }

  @Test
  void anonymizesDeviceDisplayNameOfDeletedAccountOnly() {
    Instant now = Instant.now();
    insertUser(DELETED_USER, now.minus(2, ChronoUnit.DAYS));
    insertUser(ACTIVE_USER, null);
    insertDevice(9_100_011L, DELETED_USER, "홍길동의 MacBook Pro");
    insertDevice(9_100_012L, ACTIVE_USER, "내 MacBook Pro");

    purge.purgeDue(now);

    assertEquals("삭제된 기기", name(9_100_011L));
    assertEquals("내 MacBook Pro", name(9_100_012L));
    // 기기 행 자체와 상태는 남긴다.
    assertEquals(1, jdbc.queryForObject(
        "SELECT COUNT(*) FROM user_devices WHERE id = 9100011", Integer.class));
  }

  @Test
  void keepsDeviceNameWhenGraceHasNotPassed() {
    Instant now = Instant.now();
    insertUser(DELETED_USER, now.minus(1, ChronoUnit.HOURS));
    insertDevice(9_100_011L, DELETED_USER, "홍길동의 MacBook Pro");

    purge.purgeDue(now);

    assertEquals("홍길동의 MacBook Pro", name(9_100_011L));
  }

  private String name(long deviceId) {
    return jdbc.queryForObject("SELECT display_name FROM user_devices WHERE id = ?",
        String.class, deviceId);
  }

  private void insertUser(long id, Instant deletedAt) {
    Timestamp ts = Timestamp.from(Instant.now());
    jdbc.update("INSERT INTO users(id, onboarding_status, user_time_zone, created_at,"
        + " updated_at, deleted_at) VALUES (?, 'INCOMPLETE', 'Asia/Seoul', ?, ?, ?)",
        id, ts, ts, deletedAt == null ? null : Timestamp.from(deletedAt));
  }

  private void insertDevice(long id, long userId, String displayName) {
    jdbc.update("INSERT INTO user_devices(id, user_id, device_type, installation_id_hash,"
        + " display_name, status, screen_analysis_ready, excluded_domains_step_completed,"
        + " created_at) VALUES (?, ?, 'DESKTOP', ?, ?, 'ACTIVE', FALSE, FALSE, ?)",
        id, userId, "a".repeat(63) + id % 10, displayName, Timestamp.from(Instant.now()));
  }
}
