package com.capstone.backend.session.persistence;

import com.capstone.backend.auth.persistence.UserDeviceEntity;
import com.capstone.backend.auth.persistence.UserEntity;
import com.capstone.backend.goal.persistence.GoalEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.time.Instant;
import java.time.LocalDate;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** 학습 세션과 시작 당시 확정된 설정 스냅샷이다. */
@Entity
@Table(name = "learning_sessions")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class LearningSessionEntity {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "user_id", nullable = false)
  private UserEntity user;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "goal_id", nullable = false)
  private GoalEntity goal;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "runner_device_id", nullable = false)
  private UserDeviceEntity runnerDevice;

  @Column(name = "goal_text_snapshot", nullable = false, length = 100)
  private String goalTextSnapshot;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 32)
  private SessionStatus status;

  @Version
  @Column(nullable = false)
  private long version;

  @Column(name = "goal_version", nullable = false)
  private long goalVersion = 1;

  /** 시작 때 고정한 하루 목표(ms)다. 도입 전 세션은 null이다(#374). */
  @Column(name = "daily_target_ms_snapshot")
  private Long dailyTargetMsSnapshot;

  @Column(name = "target_duration_ms", nullable = false)
  private long targetDurationMs;

  @Column(name = "accumulated_active_ms", nullable = false)
  private long accumulatedActiveMs;

  @Column(name = "accumulated_at_resume_ms", nullable = false)
  private long accumulatedAtResumeMs;

  @Column(name = "last_resumed_at")
  private Instant lastResumedAt;

  @Column(name = "last_heartbeat_at")
  private Instant lastHeartbeatAt;

  @Column(name = "last_heartbeat_observed_at")
  private Instant lastHeartbeatObservedAt;

  @Column(name = "pause_reason", length = 32)
  private String pauseReason;

  @Column(name = "end_reason", length = 32)
  private String endReason;

  @Column(name = "user_time_zone_snapshot", nullable = false, length = 64)
  private String userTimeZoneSnapshot;

  @Column(name = "study_date", nullable = false)
  private LocalDate studyDate;

  @JdbcTypeCode(SqlTypes.JSON)
  @Column(name = "session_options_snapshot_json", nullable = false, columnDefinition = "jsonb")
  private String sessionOptionsSnapshotJson;

  @Column(name = "intervention_policy_version", nullable = false, length = 64)
  private String interventionPolicyVersion;

  @Column(name = "started_at", nullable = false)
  private Instant startedAt;

  @Column(name = "ended_at")
  private Instant endedAt;

  @Column(name = "created_at", nullable = false, updatable = false)
  private Instant createdAt;

  private LearningSessionEntity(UserEntity user, GoalEntity goal, UserDeviceEntity runnerDevice,
      long targetDurationMs, String userTimeZoneSnapshot, LocalDate studyDate,
      String sessionOptionsSnapshotJson, String interventionPolicyVersion, Instant startedAt) {
    this.user = user;
    this.goal = goal;
    this.runnerDevice = runnerDevice;
    this.goalTextSnapshot = goal.getGoalText();
    this.status = SessionStatus.RUNNING;
    this.targetDurationMs = targetDurationMs;
    this.userTimeZoneSnapshot = userTimeZoneSnapshot;
    this.studyDate = studyDate;
    this.sessionOptionsSnapshotJson = sessionOptionsSnapshotJson;
    this.interventionPolicyVersion = interventionPolicyVersion;
    this.startedAt = startedAt;
    this.lastResumedAt = startedAt;
    this.createdAt = startedAt;
  }

  /** 확정된 시작 값으로 세션 스냅샷을 만든다. */
  public static LearningSessionEntity create(UserEntity user, GoalEntity goal,
      UserDeviceEntity runnerDevice, long targetDurationMs, String userTimeZoneSnapshot,
      LocalDate studyDate, String sessionOptionsSnapshotJson, String interventionPolicyVersion,
      Instant startedAt) {
    return new LearningSessionEntity(user, goal, runnerDevice, targetDurationMs,
        userTimeZoneSnapshot, studyDate, sessionOptionsSnapshotJson, interventionPolicyVersion,
        startedAt);
  }

  /** 서비스에서 검증한 일시정지 결과를 세션에 반영한다. */
  public void pause(SessionStatus pausedStatus, String reason, long activeMs) {
    this.status = pausedStatus;
    this.pauseReason = reason;
    this.accumulatedActiveMs = activeMs;
    this.lastResumedAt = null;
  }

  /** 최종 검증 누적값을 저장하며 사용자 종료 시각과 사유를 확정한다. */
  public void end(Instant endedAt, long finalActiveMs) {
    this.accumulatedActiveMs = finalActiveMs;
    this.status = SessionStatus.ENDED;
    this.endReason = "USER_ACTION";
    this.endedAt = endedAt;
    this.lastResumedAt = null;
  }

  /** 서버가 확인한 시각부터 새 실행 구간을 시작한다. */
  public void resume(Instant resumedAt) {
    this.status = SessionStatus.RUNNING;
    this.pauseReason = null;
    this.accumulatedAtResumeMs = this.accumulatedActiveMs;
    this.lastResumedAt = resumedAt;
  }

  /** 확인 대기 중 연장은 새 실행 구간을 열고 다른 상태에서는 상태를 유지한다. */
  public void extend(long newTargetDurationMs, Instant now) {
    this.targetDurationMs = newTargetDurationMs;
    if (this.status == SessionStatus.AWAITING_END_CONFIRMATION) {
      resume(now);
    }
  }

  /** 확인되지 않은 시간은 더하지 않고 무신호 종료를 확정한다. */
  public void abandon(Instant now) {
    this.status = SessionStatus.ABANDONED;
    this.endReason = "HEARTBEAT_TIMEOUT";
    this.endedAt = now;
  }

  /** 시작 시점의 하루 목표를 고정한다. 이후 설정을 바꿔도 이 세션의 판정은 그대로다. */
  public void snapshotDailyTarget(long dailyTargetMs) {
    this.dailyTargetMsSnapshot = dailyTargetMs;
  }
}
