package com.capstone.backend.session.service;

import com.capstone.backend.auth.persistence.UserRepository;
import com.capstone.backend.common.api.SafeApiLog;
import com.capstone.backend.session.persistence.LearningSessionRepository;
import com.capstone.backend.session.persistence.SessionTargetWaitRepository;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** 무신호 세션을 소유자 잠금과 조건부 갱신으로 정리한다. */
@Component
@EnableScheduling
@RequiredArgsConstructor
public class SessionHeartbeatCleanup {
  private static final Duration ABANDONED_AFTER = Duration.ofSeconds(180);
  /** 일시정지·확인 대기 세션은 이 시간 동안 활동이 없으면 정리한다. */
  private static final Duration STALE_AFTER = Duration.ofHours(24);
  private static final int BATCH_SIZE = 100;
  private final LearningSessionRepository sessions;
  private final UserRepository users;
  private final TransactionTemplate transactions;
  private final SessionTargetWaitRepository targetWaits;

  /** 정상 수신된 신호와 종료가 경합해도 최신 생존 시각을 다시 확인한다. */
  @Scheduled(fixedDelayString = "${focuson.session.heartbeat-cleanup-delay-ms:10000}")
  public void cleanup() {
    abandonRunning();
    abandonStaleInactive();
  }

  private void abandonRunning() {
    Instant cutoff = Instant.now().minus(ABANDONED_AFTER);
    long afterId = 0;
    while (true) {
      var candidates = sessions.findExpiredCandidates(
          cutoff, afterId, PageRequest.of(0, BATCH_SIZE));
      if (candidates.isEmpty()) {
        return;
      }
      for (Long id : candidates) {
        try {
          transactions.executeWithoutResult(status -> sessions.findById(id).ifPresent(session -> {
            if (users.findByIdForUpdateSkipLocked(session.getUser().getId()).isEmpty()) {
              return;
            }
            Instant now = Instant.now();
            sessions.abandonIfExpired(id, now.minus(ABANDONED_AFTER), now);
          }));
        } catch (RuntimeException exception) {
          SafeApiLog.sessionCleanupFailure(exception);
        }
        afterId = id;
      }
    }
  }

  /** 일시정지·확인 대기 상태로 24시간 이상 방치된 세션이 계정을 계속 막지 않도록 종료한다. */
  private void abandonStaleInactive() {
    Instant cutoff = Instant.now().minus(STALE_AFTER);
    long afterId = 0;
    while (true) {
      var candidates = sessions.findStaleInactiveCandidates(
          cutoff, afterId, PageRequest.of(0, BATCH_SIZE));
      if (candidates.isEmpty()) {
        return;
      }
      for (Long id : candidates) {
        try {
          transactions.executeWithoutResult(status -> sessions.findById(id).ifPresent(session -> {
            if (users.findByIdForUpdateSkipLocked(session.getUser().getId()).isEmpty()) {
              return;
            }
            Instant now = Instant.now();
            // 조건부 갱신이 성공한 경우에만, 갱신 전 상태로 확인 대기 구간을 남긴다.
            if (sessions.abandonIfStale(id, now.minus(STALE_AFTER), now) == 1) {
              targetWaits.closePending(List.of(session), now);
            }
          }));
        } catch (RuntimeException exception) {
          SafeApiLog.sessionCleanupFailure(exception);
        }
        afterId = id;
      }
    }
  }
}
