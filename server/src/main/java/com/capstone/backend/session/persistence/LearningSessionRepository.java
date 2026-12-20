package com.capstone.backend.session.persistence;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Collection;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** 사용자별 학습 세션에 접근한다. */
public interface LearningSessionRepository extends JpaRepository<LearningSessionEntity, Long> {
  /** 고정된 학습 날짜와 ID 커서로 본인의 기록을 조회한다. */
  @Query("select s from LearningSessionEntity s where s.user.id = :userId "
      + "and s.studyDate >= :from and s.studyDate <= :to and s.id < :cursor order by s.id desc")
  java.util.List<LearningSessionEntity> findHistory(@Param("userId") Long userId,
      @Param("from") java.time.LocalDate from, @Param("to") java.time.LocalDate to,
      @Param("cursor") long cursor, Pageable page);

  /** 현재 사용자의 활성 상태 세션을 찾는다. */
  Optional<LearningSessionEntity> findByUserIdAndStatusIn(Long userId,
      Collection<SessionStatus> statuses);

  /**
   * 세션 할 일 사본(session_goals)이 없는 옛 활성 세션이 시작 목표로 이 목표를 쓰는지 본다.
   * 사본이 있는 세션은 사본 기준으로만 판단해야 교체로 빠진 할 일이 풀린다(#320).
   */
  @Query("select count(s) > 0 from LearningSessionEntity s where s.user.id = :userId "
      + "and s.goal.id = :goalId and s.status in :statuses and not exists ("
      + "select 1 from SessionGoalEntity g where g.id.sessionId = s.id)")
  boolean legacyReferenceByActiveSession(@Param("userId") Long userId,
      @Param("goalId") Long goalId, @Param("statuses") Collection<SessionStatus> statuses);

  /** 현재 사용자에게 속한 세션만 조회한다. */
  Optional<LearningSessionEntity> findByIdAndUserId(Long id, Long userId);

  /** 신호와 자동 종료가 같은 세션을 동시에 확정하지 않도록 잠근다. */
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select s from LearningSessionEntity s where s.id = :id and s.user.id = :userId")
  Optional<LearningSessionEntity> findOwnedForUpdate(@Param("id") Long id,
      @Param("userId") Long userId);

  /** 실행 명령 버전과 별도로 목표 목록 버전만 올린다. */
  @Modifying(flushAutomatically = true)
  @Query(value = "UPDATE learning_sessions SET goal_version = goal_version + 1 "
      + "WHERE id = :id AND goal_version = :expected", nativeQuery = true)
  int incrementGoalVersion(@Param("id") Long id, @Param("expected") long expected);

  /** 일반 신호는 명령 버전을 변경하지 않고 상태 전이 때만 버전을 증가한다. */
  @Modifying(flushAutomatically = true)
  @Query(value = "UPDATE learning_sessions SET last_heartbeat_at = :received, "
      + "last_heartbeat_observed_at = :observed, accumulated_active_ms = :active, "
      + "status = CASE WHEN :reached THEN 'AWAITING_END_CONFIRMATION' ELSE status END, "
      + "version = version + CASE WHEN :reached THEN 1 ELSE 0 END "
      + "WHERE id = :id AND status = 'RUNNING'", nativeQuery = true)
  int recordHeartbeat(@Param("id") Long id, @Param("received") Instant received,
      @Param("observed") Instant observed, @Param("active") long active,
      @Param("reached") boolean reached);

  /** 현재 실행 구간의 마지막 생존 기준을 기준으로 정리 후보를 찾는다. */
  @Query("select s.id from LearningSessionEntity s where s.status = "
      + "com.capstone.backend.session.persistence.SessionStatus.RUNNING "
      + "and s.id > :afterId and s.lastResumedAt <= :cutoff and "
      + "(s.lastHeartbeatAt is null or s.lastHeartbeatAt <= :cutoff) order by s.id")
  java.util.List<Long> findExpiredCandidates(@Param("cutoff") Instant cutoff,
      @Param("afterId") long afterId, Pageable page);

  /** 최신 신호가 이미 반영됐다면 조건부 갱신이 실패한다. */
  @Modifying
  @Query(value = "UPDATE learning_sessions SET status = 'ABANDONED', "
      + "end_reason = 'HEARTBEAT_TIMEOUT', ended_at = :now, version = version + 1 "
      + "WHERE id = :id AND status = 'RUNNING' AND last_resumed_at <= :cutoff "
      + "AND (last_heartbeat_at IS NULL OR last_heartbeat_at <= :cutoff)", nativeQuery = true)
  int abandonIfExpired(@Param("id") Long id, @Param("cutoff") Instant cutoff,
      @Param("now") Instant now);

  /**
   * 일시정지·확인 대기 세션 중 마지막 활동이 cutoff 이전인 정리 후보를 찾는다. 별도 갱신 시각 컬럼이
   * 없어 시작·재개·마지막 신호·일시정지 구간 중 가장 늦은 시각을 마지막 활동으로 본다.
   */
  @Query("select s.id from LearningSessionEntity s where s.status in ("
      + "com.capstone.backend.session.persistence.SessionStatus.PAUSED, "
      + "com.capstone.backend.session.persistence.SessionStatus.AUTO_PAUSED, "
      + "com.capstone.backend.session.persistence.SessionStatus.AWAITING_END_CONFIRMATION) "
      + "and s.id > :afterId and s.startedAt <= :cutoff "
      + "and (s.lastResumedAt is null or s.lastResumedAt <= :cutoff) "
      + "and (s.lastHeartbeatAt is null or s.lastHeartbeatAt <= :cutoff) "
      + "and not exists (select 1 from SessionPauseEntity p where p.sessionId = s.id "
      + "and (p.pausedAt > :cutoff or p.resumedAt > :cutoff)) order by s.id")
  java.util.List<Long> findStaleInactiveCandidates(@Param("cutoff") Instant cutoff,
      @Param("afterId") long afterId, Pageable page);

  /** 잠금 아래 조건을 다시 확인해 그 사이 재개·신호가 있었다면 갱신하지 않는다. */
  @Modifying
  @Query(value = "UPDATE learning_sessions SET status = 'ABANDONED', "
      + "end_reason = 'HEARTBEAT_TIMEOUT', ended_at = :now, version = version + 1 "
      + "WHERE id = :id AND status IN ('PAUSED', 'AUTO_PAUSED', 'AWAITING_END_CONFIRMATION') "
      + "AND started_at <= :cutoff "
      + "AND (last_resumed_at IS NULL OR last_resumed_at <= :cutoff) "
      + "AND (last_heartbeat_at IS NULL OR last_heartbeat_at <= :cutoff) "
      + "AND NOT EXISTS (SELECT 1 FROM session_pauses p WHERE p.session_id = learning_sessions.id "
      + "AND (p.paused_at > :cutoff OR p.resumed_at > :cutoff))", nativeQuery = true)
  int abandonIfStale(@Param("id") Long id, @Param("cutoff") Instant cutoff,
      @Param("now") Instant now);

  /** 사용자의 확인 대기 세션이다. 강제 종료 전에 대기 구간을 남기는 데 쓴다. */
  @Query("select s from LearningSessionEntity s where s.user.id = :userId and s.status = "
      + "com.capstone.backend.session.persistence.SessionStatus.AWAITING_END_CONFIRMATION")
  java.util.List<LearningSessionEntity> findAwaitingByUserId(@Param("userId") Long userId);

  /** 폐기된 실행 기기의 활성 세션을 즉시 종료한다. 호출자가 사용자 행을 먼저 잠근다. */
  @Modifying(flushAutomatically = true, clearAutomatically = true)
  @Query(value = "UPDATE learning_sessions SET status = 'ABANDONED', "
      + "end_reason = 'HEARTBEAT_TIMEOUT', ended_at = :now, version = version + 1 "
      + "WHERE user_id = :userId AND runner_device_id = :deviceId "
      + "AND status IN ('RUNNING', 'PAUSED', 'AUTO_PAUSED', 'AWAITING_END_CONFIRMATION')",
      nativeQuery = true)
  int abandonActiveByRunnerDevice(@Param("userId") Long userId,
      @Param("deviceId") Long deviceId, @Param("now") Instant now);

  /** 탈퇴한 사용자의 활성 세션을 즉시 종료한다. 호출자가 사용자 행을 먼저 잠근다. */
  @Modifying(flushAutomatically = true, clearAutomatically = true)
  @Query(value = "UPDATE learning_sessions SET status = 'ABANDONED', "
      + "end_reason = 'HEARTBEAT_TIMEOUT', ended_at = :now, version = version + 1 "
      + "WHERE user_id = :userId "
      + "AND status IN ('RUNNING', 'PAUSED', 'AUTO_PAUSED', 'AWAITING_END_CONFIRMATION')",
      nativeQuery = true)
  int abandonActiveByUser(@Param("userId") Long userId, @Param("now") Instant now);
}
