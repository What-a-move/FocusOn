package com.capstone.backend.session.persistence;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

/** 목표 도달 뒤 대기 구간을 시간 순서로 읽는다. */
public interface SessionTargetWaitRepository
    extends JpaRepository<SessionTargetWaitEntity, Long> {
  /** 회차의 전체 대기 구간이다. */
  List<SessionTargetWaitEntity> findBySessionIdOrderByStartedAtAscIdAsc(Long sessionId);

  /** 확인 대기 중 강제 종료되는 회차의 대기 구간을 남긴다. 상태를 바꾸기 전 값으로 호출한다. */
  default void closePending(Collection<LearningSessionEntity> sessions, Instant now) {
    for (var session : sessions) {
      if (session.getStatus() == SessionStatus.AWAITING_END_CONFIRMATION
          && session.getLastResumedAt() != null) {
        save(SessionTargetWaitEntity.close(session, now));
      }
    }
  }
}
