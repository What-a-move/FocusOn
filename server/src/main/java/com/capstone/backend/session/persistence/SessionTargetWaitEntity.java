package com.capstone.backend.session.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/** 목표 시간에 닿은 뒤 연장하거나 종료하기까지 기다린 구간 하나다(#477). */
@Entity
@Table(name = "session_target_waits")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class SessionTargetWaitEntity {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;
  @Column(name = "session_id", nullable = false)
  private Long sessionId;
  @Column(name = "started_at", nullable = false)
  private Instant startedAt;
  @Column(name = "ended_at", nullable = false)
  private Instant endedAt;

  /**
   * 확인 대기 상태를 벗어나기 직전의 세션에서 구간을 만든다. 시작은 이번 실행 구간에서 확정한 활동 시간이
   * 끝난 시각이라, 벽시계 시간에서 멈춤과 대기를 빼면 활동 시간이 남는다. 실행 구간 밖으로는 넘지 않는다.
   */
  public static SessionTargetWaitEntity close(LearningSessionEntity session, Instant endedAt) {
    Instant runningSince = session.getLastResumedAt();
    Instant reached = runningSince.plusMillis(Math.max(0,
        session.getAccumulatedActiveMs() - session.getAccumulatedAtResumeMs()));
    var entity = new SessionTargetWaitEntity();
    entity.sessionId = session.getId();
    entity.startedAt = reached.isAfter(endedAt) ? endedAt : reached;
    entity.endedAt = endedAt;
    return entity;
  }
}
