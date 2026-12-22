package com.capstone.backend.intervention.service;

import com.capstone.backend.auth.persistence.UserRepository;
import com.capstone.backend.session.persistence.LearningSessionRepository;
import jakarta.persistence.EntityManager;
import java.time.Instant;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** heartbeat bulk update의 managed snapshot을 사용하지 않는 평가 transaction이다. */
@Service
@RequiredArgsConstructor
public class HeartbeatPolicyEvaluator {
  private final EntityManager entityManager;
  private final UserRepository users;
  private final LearningSessionRepository sessions;
  private final InterventionPolicyService policy;

  /** 사용자→세션 잠금을 다시 얻고 최신 실행 상태를 재검증한다. */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void evaluate(long userId, long sessionId) {
    entityManager.clear();
    if (users.findByIdForUpdate(userId).isEmpty()) {
      return;
    }
    sessions.findOwnedForUpdate(sessionId, userId)
        .ifPresent(session -> policy.heartbeat(session, Instant.now()));
  }

  /**
   * 알림 조회 때도 같은 기준으로 평가해 다음 heartbeat를 기다리지 않는다(#487). 실행 기기가 조회할
   * 때만 평가한다. v3에서는 유예 기한이 지난 구간과 그 대기 후보를 만료한다.
   */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void evaluateOnRead(long userId, long deviceId, long sessionId) {
    entityManager.clear();
    if (users.findByIdForUpdate(userId).isEmpty()) {
      return;
    }
    Instant now = Instant.now();
    sessions.findOwnedForUpdate(sessionId, userId)
        .filter(session -> session.getRunnerDevice().getId() == deviceId)
        .ifPresent(session -> policy.evaluateElapsed(session, now));
  }
}
