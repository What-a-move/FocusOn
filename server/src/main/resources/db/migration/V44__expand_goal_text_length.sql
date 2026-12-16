-- 시간 기록과 기존 목표 문구를 보존하며 저장 한도만 늘린다.
-- PostgreSQL은 실패 시 이 마이그레이션 전체를 트랜잭션에서 되돌린다.
ALTER TABLE goals
    DROP CONSTRAINT ck_goals_text_length,
    ALTER COLUMN goal_text TYPE VARCHAR(100),
    ADD CONSTRAINT ck_goals_text_length CHECK (char_length(goal_text) BETWEEN 2 AND 100);

ALTER TABLE goal_clarification_sessions
    ALTER COLUMN goal_text TYPE VARCHAR(100);

ALTER TABLE learning_sessions
    ALTER COLUMN goal_text_snapshot TYPE VARCHAR(100);

ALTER TABLE session_goals
    ALTER COLUMN goal_text_snapshot TYPE VARCHAR(100);
