-- 행사 시연 전용 계정을 만든다(#508). Google 식별자가 없어 1회용 티켓으로만 로그인한다.
-- 동의·온보딩은 넣지 않는다(부스에서 사람이 진행한다). 다시 실행하면 같은 계정 ID를 알려 준다.
WITH existing AS (
  SELECT u.id FROM users u
    WHERE u.nickname = '부스시연' AND u.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM oauth_identities o WHERE o.user_id = u.id)
), created AS (
  INSERT INTO users (nickname, onboarding_status, user_time_zone, created_at, updated_at)
    SELECT '부스시연', 'INCOMPLETE', 'Asia/Seoul', now(), now()
    WHERE NOT EXISTS (SELECT 1 FROM existing)
    RETURNING id
)
SELECT id AS demo_user_id FROM existing UNION ALL SELECT id FROM created;
