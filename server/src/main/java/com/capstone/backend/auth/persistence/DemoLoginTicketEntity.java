package com.capstone.backend.auth.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** 행사 시연 계정의 1회용 로그인 티켓이다(#508). 원문 없이 해시만 저장하고 서버 스크립트가 넣는다. */
@Entity
@Table(name = "demo_login_tickets")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class DemoLoginTicketEntity {
  @Id
  @JdbcTypeCode(SqlTypes.CHAR)
  @Column(name = "ticket_hash", nullable = false, length = 64, columnDefinition = "char(64)")
  private String ticketHash;

  @Column(name = "user_id", nullable = false)
  private Long userId;

  @Column(name = "expires_at", nullable = false)
  private Instant expiresAt;

  @Column(name = "used_at")
  private Instant usedAt;

  @Column(name = "created_at", insertable = false, updatable = false)
  private Instant createdAt;
}
