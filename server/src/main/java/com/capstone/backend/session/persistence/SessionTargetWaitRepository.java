package com.capstone.backend.session.persistence;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

/** 목표 도달 뒤 대기 구간을 시간 순서로 읽는다. */
public interface SessionTargetWaitRepository
    extends JpaRepository<SessionTargetWaitEntity, Long> {
  /** 회차의 전체 대기 구간이다. */
  List<SessionTargetWaitEntity> findBySessionIdOrderByStartedAtAscIdAsc(Long sessionId);
}
