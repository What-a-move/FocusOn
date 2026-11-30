#!/usr/bin/env bash
# 행사 시연 계정의 1회용 로그인 티켓을 만든다(#508). EC2의 server/ 폴더에서 실행한다.
# 사용: bash scripts/issue_demo_tickets.sh <userId> [개수=5] [유효 시간=48] > 티켓파일
# 표준 출력에는 티켓 원문만 나가고 DB에는 SHA-256만 저장한다. 원문은 다시 볼 수 없다.
set -euo pipefail
user_id="${1:?userId가 필요합니다}"
count="${2:-5}"
hours="${3:-48}"
for value in "$user_id" "$count" "$hours"; do
  [[ "$value" =~ ^[1-9][0-9]{0,8}$ ]] || { echo "숫자만 넣어 주세요." >&2; exit 2; }
done
DOCKER="${DOCKER:-sudo docker}"
tickets=()
values=()
for _ in $(seq 1 "$count"); do
  ticket="$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n')"
  hash="$(printf '%s' "$ticket" | sha256sum | cut -d' ' -f1)"
  tickets+=("$ticket")
  values+=("('$hash', $user_id, now() + interval '$hours hours')")
done
sql="INSERT INTO demo_login_tickets (ticket_hash, user_id, expires_at) VALUES $(IFS=,; echo "${values[*]}");"
printf '%s\n' "$sql" | $DOCKER compose exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q' >&2
printf '%s\n' "${tickets[@]}"
