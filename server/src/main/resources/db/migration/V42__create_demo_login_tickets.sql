-- 행사 시연 계정의 1회용 로그인 티켓이다(#508). 원문은 저장하지 않고 SHA-256만 둔다.
CREATE TABLE demo_login_tickets (
    ticket_hash CHAR(64) PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
