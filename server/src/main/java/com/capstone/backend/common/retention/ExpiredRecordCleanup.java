package com.capstone.backend.common.retention;

import java.sql.Timestamp;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 만료 시각(expires_at)이 지난 멱등성 기록과 목표 명확화 이력을 주기적으로 지운다.
 * 두 테이블의 유효기간은 행 생성 시점에 expires_at으로 정해지므로(멱등성 기록, 명확화 24시간)
 * 여기서는 그 값만 기준으로 삼는다. 한 batch가 한 transaction이라 쌓인 양이 많아도 긴 잠금을 쓰지
 * 않으며, FOR UPDATE SKIP LOCKED로 후보를 잡아 여러 인스턴스가 동시에 돌려도 서로 기다리거나 같은
 * 행을 두 번 지우지 않는다.
 */
@Component
@EnableScheduling
public class ExpiredRecordCleanup {
  private static final Logger LOGGER = LoggerFactory.getLogger(ExpiredRecordCleanup.class);
  static final int BATCH_SIZE = 500;
  /** 한 번 실행에서 처리할 최대 batch 수다. 공유 스케줄러를 오래 점유하지 않는다. */
  private static final int MAX_BATCHES = 20;
  private static final String IDEMPOTENCY = "DELETE FROM idempotency_records WHERE id IN ("
      + "SELECT id FROM idempotency_records WHERE expires_at < ? ORDER BY id LIMIT " + BATCH_SIZE
      + " FOR UPDATE SKIP LOCKED)";
  /** 목표가 참조하는 이력은 외래 키 때문에 지울 수 없으므로 제외한다. */
  private static final String CLARIFICATIONS = "DELETE FROM goal_clarification_sessions "
      + "WHERE id IN (SELECT id FROM goal_clarification_sessions c WHERE c.expires_at < ? "
      + "AND NOT EXISTS (SELECT 1 FROM goals g WHERE g.clarification_session_id = c.id) "
      + "ORDER BY c.id LIMIT " + BATCH_SIZE + " FOR UPDATE SKIP LOCKED)";

  private final JdbcTemplate jdbc;
  private final TransactionTemplate transactions;

  /** 만료 행 삭제에 쓸 JDBC와 배치별 트랜잭션을 주입받는다. */
  public ExpiredRecordCleanup(JdbcTemplate jdbc, TransactionTemplate transactions) {
    this.jdbc = jdbc;
    this.transactions = transactions;
  }

  /** 주기 실행 진입점이다. */
  @Scheduled(fixedDelayString = "${focuson.expired-record-cleanup.delay-ms:600000}",
      initialDelayString = "${focuson.expired-record-cleanup.initial-delay-ms:90000}")
  public void run() {
    purgeExpired(Instant.now());
  }

  /** now 기준 만료된 행을 지우고 지운 행 수(멱등성 기록, 명확화 이력)를 돌려준다. */
  public int[] purgeExpired(Instant now) {
    return new int[] {drain(IDEMPOTENCY, now), drain(CLARIFICATIONS, now)};
  }

  private int drain(String sql, Instant now) {
    int total = 0;
    try {
      for (int batch = 0; batch < MAX_BATCHES; batch++) {
        Integer deleted = transactions.execute(status -> jdbc.update(sql, Timestamp.from(now)));
        int count = deleted == null ? 0 : deleted;
        total += count;
        if (count < BATCH_SIZE) {
          break;
        }
      }
    } catch (RuntimeException exception) {
      // 식별자와 예외 메시지는 남기지 않는다.
      LOGGER.atWarn().addKeyValue("component", "expired-record-cleanup")
          .addKeyValue("errorClass", exception.getClass().getSimpleName())
          .log("expired record cleanup failed");
    }
    return total;
  }
}
