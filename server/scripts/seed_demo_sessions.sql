-- 시연 계정에 최근 2주치 예시 학습 기록을 넣는다(#508). 합성 데이터이며 실제 화면·URL·본문은 없다.
--
-- 사용(EC2, server/ 폴더): 먼저 DB를 백업한 뒤
--   (echo "SELECT set_config('seed.user_id', '<userId>', false);"; cat scripts/seed_demo_sessions.sql) |
--     sudo docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 --single-transaction'
-- 선택: set_config('seed.base_date', 'YYYY-MM-DD', false)로 마지막 기록 날짜를 정한다(기본 어제, Asia/Seoul).
--
-- 다시 실행하면 이 스크립트가 넣은 세션(model_version = 'demo-seed-v1')만 지우고 새로 넣는다.
-- 그 계정의 실제 세션과 다른 계정은 바꾸지 않는다.
DO $seed$
DECLARE
  marker CONSTANT text := 'demo-seed-v1';
  uid bigint := nullif(current_setting('seed.user_id', true), '')::bigint;
  base date := coalesce(nullif(current_setting('seed.base_date', true), '')::date,
      (now() AT TIME ZONE 'Asia/Seoul')::date - 1);
  device bigint;
  old_ids bigint[];
  spec record;
  segment text;
  kind text;
  length interval;
  sid bigint;
  gid bigint;
  run_id bigint;
  started timestamptz;
  cursor_at timestamptz;
  running timestamptz;
  paused interval;
  seq bigint;
BEGIN
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = uid AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'seed.user_id에 있는 사용자 ID를 넣어 주세요';
  END IF;
  PERFORM 1 FROM users WHERE id = uid FOR UPDATE;
  SELECT id INTO device FROM user_devices
    WHERE user_id = uid AND device_type = 'DESKTOP'
    ORDER BY (status = 'ACTIVE') DESC, id DESC LIMIT 1;
  IF device IS NULL THEN
    -- 로그인 전 계정이면 예시 기록 전용의 해제된 기기를 둔다. 로그인에 쓸 수 없고 기기 한도에 안 센다.
    INSERT INTO user_devices (user_id, device_type, installation_id_hash, display_name, status,
        revoked_at, created_at)
      VALUES (uid, 'DESKTOP', encode(sha256(convert_to('demo-seed-' || uid, 'UTF8')), 'hex'),
        '시연 예시 기록', 'REVOKED', now(), now())
      RETURNING id INTO device;
  END IF;

  SELECT coalesce(array_agg(s.id), '{}') INTO old_ids FROM learning_sessions s
    WHERE s.user_id = uid
      AND EXISTS (SELECT 1 FROM analysis_runs a WHERE a.session_id = s.id AND a.model_version = marker)
      AND NOT EXISTS (SELECT 1 FROM analysis_runs a WHERE a.session_id = s.id
                      AND a.model_version IS DISTINCT FROM marker);
  DELETE FROM intervention_events WHERE session_id = ANY (old_ids);
  DELETE FROM learning_summaries WHERE session_id = ANY (old_ids);
  DELETE FROM analysis_runs WHERE session_id = ANY (old_ids);
  DELETE FROM session_goals WHERE session_id = ANY (old_ids);
  DELETE FROM session_pauses WHERE session_id = ANY (old_ids);
  DELETE FROM session_retrospectives WHERE session_id = ANY (old_ids);
  DELETE FROM learning_sessions WHERE id = ANY (old_ids);

  -- days_ago: base에서 며칠 전. plan: R 관련, U 이탈, C 판단 보류, P 멈춤 + 분.
  FOR spec IN SELECT * FROM (VALUES
    (13, '14:10', '로그인 API 구현', 'R9,U6,R12,C4,R8,U5,R11', 'OKAY'),
    (12, '09:20', 'React 문서 읽기', 'R14,U4,R18,C3,R9', 'GOOD'),
    (12, '16:30', '백준 문제 풀기', 'R8,U7,R15,P6,R10,U4,R6', 'OKAY'),
    (11, '20:05', '운영체제 강의 듣기', 'R11,U5,R20,C5,R12', 'OKAY'),
    ( 9, '10:00', '로그인 API 구현', 'R16,U3,R22,C2,R14', 'GOOD'),
    ( 8, '14:40', 'React 문서 읽기', 'R12,U6,R17,U3,R13', 'OKAY'),
    ( 7, '09:05', '백준 문제 풀기', 'R19,U2,R24,P5,R12', 'GOOD'),
    ( 6, '13:30', '로그인 API 구현', 'R21,U1.4,R18,C3,R20', 'GOOD'),
    ( 6, '19:40', '운영체제 강의 듣기', 'R15,U4,R16,C4,R11', 'OKAY'),
    ( 4, '10:15', 'React 문서 읽기', 'R26,U1.4,R21,C2,R15', 'GOOD'),
    ( 3, '15:00', '로그인 API 구현', 'R24,U3,R19,P7,R17,U1.4,R9', 'GOOD'),
    ( 2, '09:30', '백준 문제 풀기', 'R28,U2,R25,C3,R14', 'GOOD'),
    ( 2, '21:00', '운영체제 강의 듣기', 'R13,U5,R22,C2,R10', 'OKAY'),
    ( 1, '14:00', 'React 문서 읽기', 'R23,U1.4,R27,U2,R16', 'GOOD'),
    ( 0, '09:40', '운영체제 강의 듣기', 'R25,U2,R20,C3,R13', 'GOOD'),
    ( 0, '15:20', '로그인 API 구현', 'R31,U1.4,R22,P5,R18,U2,R12', 'GOOD')
  ) AS plan(days_ago, start_at, goal, steps, rating) LOOP
    SELECT id INTO gid FROM goals
      WHERE user_id = uid AND goal_text = spec.goal AND deleted_at IS NULL ORDER BY id LIMIT 1;
    IF gid IS NULL THEN
      INSERT INTO goals (user_id, goal_text, normalized_goal_text, confirmation_source, status,
          todo_status, created_at, updated_at)
        VALUES (uid, spec.goal, spec.goal, 'MANUAL_CONFIRMED', 'ARCHIVED', 'DONE',
          (base - 14) + time '09:00', (base - 14) + time '09:00')
        RETURNING id INTO gid;
    END IF;

    started := ((base - spec.days_ago) + spec.start_at::time) AT TIME ZONE 'Asia/Seoul';
    INSERT INTO learning_sessions (user_id, goal_id, runner_device_id, goal_text_snapshot, status,
        version, target_duration_ms, accumulated_active_ms, accumulated_at_resume_ms, end_reason,
        user_time_zone_snapshot, study_date, session_options_snapshot_json,
        intervention_policy_version, started_at, ended_at, created_at, goal_version,
        daily_target_ms_snapshot)
      VALUES (uid, gid, device, spec.goal, 'ENDED', 2, 3000000, 0, 0, 'USER_ACTION',
        'Asia/Seoul', base - spec.days_ago,
        '{"interventionLevel":"NORMAL","notificationChannels":["MOLE_UI"],"cameraAnalysisEnabled":false}',
        'v2', started, started, started, 1, 3600000)
      RETURNING id INTO sid;
    INSERT INTO session_goals (session_id, position, goal_id, goal_text_snapshot)
      VALUES (sid, 1, gid, spec.goal);

    cursor_at := started;
    running := started;
    paused := interval '0';
    seq := 0;
    FOREACH segment IN ARRAY string_to_array(spec.steps, ',') LOOP
      kind := left(segment, 1);
      length := make_interval(secs => substr(segment, 2)::numeric * 60);
      IF kind = 'P' THEN
        INSERT INTO session_pauses (session_id, paused_at, resumed_at, pause_reason)
          VALUES (sid, cursor_at, cursor_at + length, 'USER');
        paused := paused + length;
        running := cursor_at + length;
      ELSE
        seq := seq + 1;
        INSERT INTO analysis_runs (session_id, device_id, client_run_id, content_source,
            observed_at, received_at, sequence, observation_sequence, current_eligible,
            ordering_untrusted, relation, analysis_status, reason_code, model_version,
            prompt_version, policy_version, created_at, goal_version, match_status,
            matched_goal_id, off_task_category)
          VALUES (sid, device, gen_random_uuid(), 'CHROME_DOM', cursor_at,
            cursor_at + interval '2 seconds', seq, seq, true, false,
            CASE kind WHEN 'R' THEN 'RELATED' WHEN 'U' THEN 'UNRELATED' ELSE 'UNCERTAIN' END,
            CASE kind WHEN 'C' THEN 'NEEDS_CONFIRMATION' ELSE 'COMPLETED' END,
            CASE kind WHEN 'R' THEN 'SEMANTIC_GOAL_MATCH' WHEN 'U' THEN 'SEMANTIC_GOAL_MISMATCH'
              ELSE 'AMBIGUOUS_CONTEXT' END,
            marker, marker, 'v2', cursor_at + interval '2 seconds', 1,
            CASE kind WHEN 'R' THEN 'MATCHED' END, CASE kind WHEN 'R' THEN gid END,
            CASE kind WHEN 'U' THEN (ARRAY['VIDEO','SNS','COMMUNITY','SHOPPING'])[1 + (sid + seq) % 4] END)
          RETURNING id INTO run_id;
        -- 보통 강도 기준(60초)을 넘긴 이탈에는 전달·확인한 포키 알림을 남긴다.
        IF kind = 'U' AND length > interval '60 seconds' THEN
          INSERT INTO intervention_events (session_id, type, status, cause, channels_json,
              policy_version, running_since, created_at, expires_at, acted_at,
              delivery_confirmed_at, analysis_run_id)
            VALUES (sid, 'OFF_TASK', 'ACKNOWLEDGED', seq, '["MOLE_UI"]', 'v2', running,
              cursor_at + interval '60 seconds', cursor_at + interval '90 seconds',
              cursor_at + interval '70 seconds', cursor_at + interval '61 seconds', run_id);
        END IF;
      END IF;
      cursor_at := cursor_at + length;
    END LOOP;

    UPDATE learning_sessions SET
        ended_at = cursor_at,
        accumulated_active_ms = (extract(epoch FROM (cursor_at - started - paused)) * 1000)::bigint,
        -- 목표 시간은 실제 활동보다 크거나 같은 10분 단위로 둔다(연장 없이 끝낸 회차).
        target_duration_ms = ceil(extract(epoch FROM (cursor_at - started - paused)) / 600)::bigint * 600000
      WHERE id = sid;
    INSERT INTO session_retrospectives (session_id, rating, reason_codes_json, created_at, updated_at)
      VALUES (sid, spec.rating, '[]', cursor_at, cursor_at);
    INSERT INTO learning_summaries (session_id, summary_status, overview, key_concepts,
        next_start_prompt, input_cutoff_at, attempt_count, evidence_count, model_version,
        generated_at, updated_at)
      SELECT sid, 'READY', note.overview, note.concepts::jsonb, note.next_prompt, cursor_at, 1, 3,
          marker, cursor_at + interval '10 seconds', cursor_at + interval '10 seconds'
      FROM (VALUES
        ('로그인 API 구현', '로그인 요청을 검증하고 토큰을 발급하는 흐름을 정리했어요.',
          '[{"name":"요청 검증","briefExplanation":"필수 값과 형식을 확인한 뒤 처리해요.","sessionEvidence":"검증 규칙을 다룬 자료를 확인했어요."},{"name":"토큰 발급","briefExplanation":"인증에 성공하면 만료 시간이 있는 토큰을 내려줘요.","sessionEvidence":"토큰 만료 설정을 확인했어요."}]',
          '실패 응답 형식부터 이어서 구현해 보세요.'),
        ('React 문서 읽기', 'effect가 다시 실행되는 조건과 정리 함수를 읽었어요.',
          '[{"name":"useEffect","briefExplanation":"렌더 뒤에 외부 시스템과 맞추는 데 써요.","sessionEvidence":"effect 설명 문서를 읽었어요."},{"name":"의존성 배열","briefExplanation":"값이 바뀌면 effect가 다시 실행돼요.","sessionEvidence":"의존성 예시를 확인했어요."}]',
          '정리 함수가 필요한 경우를 예시로 써 보세요.'),
        ('운영체제 강의 듣기', '프로세스와 스레드의 차이, 스케줄링 기초를 들었어요.',
          '[{"name":"문맥 교환","briefExplanation":"실행 중인 작업의 상태를 저장하고 바꿔요.","sessionEvidence":"문맥 교환 강의를 들었어요."},{"name":"라운드 로빈","briefExplanation":"정한 시간만큼 돌아가며 실행해요.","sessionEvidence":"스케줄링 예시를 확인했어요."}]',
          '스케줄링 방식 비교 표를 만들어 보세요.'),
        ('백준 문제 풀기', '탐색 문제를 풀며 방문 처리와 시간 복잡도를 확인했어요.',
          '[{"name":"너비 우선 탐색","briefExplanation":"가까운 칸부터 차례로 방문해요.","sessionEvidence":"최단 거리 문제를 풀었어요."},{"name":"방문 처리","briefExplanation":"큐에 넣을 때 표시해 중복을 막아요.","sessionEvidence":"방문 배열을 확인했어요."}]',
          '틀린 문제를 시간 제한 안에 다시 풀어 보세요.')
      ) AS note(goal, overview, concepts, next_prompt)
      WHERE note.goal = spec.goal;
  END LOOP;
  RAISE NOTICE 'demo seed: user %, % ~ %, sessions %', uid, base - 13, base,
    (SELECT count(DISTINCT session_id) FROM analysis_runs a JOIN learning_sessions s ON s.id = a.session_id
      WHERE s.user_id = uid AND a.model_version = marker);
END
$seed$;
