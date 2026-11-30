package com.capstone.backend.auth.persistence;

import java.time.Instant;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** 시연 티켓은 해시로만 찾고, 한 번의 조건부 갱신으로 소비한다(#508). */
public interface DemoLoginTicketRepository extends JpaRepository<DemoLoginTicketEntity, String> {
  /**
   * 미사용·미만료 티켓을 사용 처리하고 바꾼 행 수(0 또는 1)를 돌려준다. 호출자의 transaction 안에서
   * 부른다. 동시 요청 중 하나만 성공하고, 뒤의 발급이 실패하면 사용 처리도 함께 되돌아간다.
   */
  @Modifying
  @Query("update DemoLoginTicketEntity t set t.usedAt = :now where t.ticketHash = :hash "
      + "and t.usedAt is null and t.expiresAt > :now")
  int consume(@Param("hash") String hash, @Param("now") Instant now);
}
