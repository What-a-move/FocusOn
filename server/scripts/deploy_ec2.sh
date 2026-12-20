#!/usr/bin/env bash
# EC2에서 실행하는 배포 스크립트. GitHub Actions(deploy-ec2.yml)가 SSH로 넘겨 실행한다.
# 사용: DEPLOY_SHA=<CI에서 검증한 main SHA> bash deploy_ec2.sh auto | [backend] [ai]
#   auto   : 영역별로 마지막 배포 커밋 이후 바뀐 쪽만 배포한다.
#            (대기 중이던 실행이 새 실행으로 대체돼도 빠지는 영역이 없다)
#   backend: DB를 백업해 복원되는지 확인한 뒤, server/docker-compose.yml의 backend를 다시 빌드해 올린다.
#            백업이나 복원 확인이 실패하면 배포하지 않는다.
#   ai     : systemd 서비스(focuson-ai)의 venv 의존성을 맞추고 재시작한다.
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/FocusOn}"
DEPLOY_SHA="${DEPLOY_SHA:-}"
STATE_DIR="${STATE_DIR:-$HOME/.focuson-deploy}"
AI_SERVICE="${AI_SERVICE:-focuson-ai}"
AI_VENV="${AI_VENV:-$HOME/ai-venv}"
AI_HEALTH_URL="${AI_HEALTH_URL:-http://172.17.0.1:8001/health}"
DOCKER="${DOCKER:-sudo docker}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/backups}"
# DATA_PRIVACY.md: DB 백업은 35일이 지나면 삭제한다.
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-35}"
RESTORE_CHECK_NAME="${RESTORE_CHECK_NAME:-focuson-restore-check}"

deploy_backend=false
deploy_ai=false
auto=false
for target in "$@"; do
  case "$target" in
    auto) auto=true ;;
    backend) deploy_backend=true ;;
    ai) deploy_ai=true ;;
    *) echo "알 수 없는 대상: $target" >&2; exit 2 ;;
  esac
done

if [[ ! "$DEPLOY_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "CI에서 검증한 main 커밋의 전체 SHA가 필요합니다." >&2
  exit 2
fi

cd "$APP_DIR"
mkdir -p "$STATE_DIR"

echo "== 코드 갱신 (main)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "EC2 작업 폴더에 커밋되지 않은 변경이 있어 배포를 멈춥니다." >&2
  git status --short --untracked-files=no >&2
  exit 1
fi
# dev만 추적하는 clone에서도 현재 main을 배포 전용 참조로 읽는다.
# 이전 배포 스크립트가 사용하는 origin/main은 이 실행에서 갱신하지 않는다.
deploy_ref="refs/focuson-deploy/main"
git fetch --no-tags --no-write-fetch-head --refmap= origin "+refs/heads/main:$deploy_ref"
head_sha="$(git rev-parse --verify "$deploy_ref^{commit}")"
if [ "$head_sha" != "$DEPLOY_SHA" ]; then
  echo "CI가 검증한 커밋($DEPLOY_SHA)이 현재 main($head_sha)와 일치하지 않아 배포를 중단합니다." >&2
  exit 1
fi
git checkout --detach "$head_sha"
echo "배포 커밋: $(git log -1 --oneline)"

# 영역의 마지막 배포 커밋 이후 해당 경로가 바뀌었는지 본다. 기록이 없거나 이력에 없으면 배포한다.
changed_since_last() {
  local name="$1" path="$2" last
  last="$(cat "$STATE_DIR/$name.sha" 2>/dev/null || true)"
  if [ -z "$last" ] || ! git cat-file -e "$last^{commit}" 2>/dev/null; then
    return 0
  fi
  [ -n "$(git diff --name-only "$last" "$head_sha" -- "$path")" ]
}

if $auto; then
  changed_since_last backend server && deploy_backend=true
  changed_since_last ai AI && deploy_ai=true
fi
echo "배포 대상: backend=$deploy_backend ai=$deploy_ai"

# 운영 DB를 덤프하고 네트워크를 끊은 임시 컨테이너에 복원해 본다. 운영 DB는 읽기만 한다.
# 이 스크립트는 표준 입력(bash -s)으로 실행되므로 docker 명령에는 항상 입력을 따로 준다.
# 복구가 필요할 때(운영 DB를 덮어쓰므로 backend를 멈추고 사람이 실행한다):
#   cd server && sudo docker compose stop backend
#   sudo docker compose exec -T postgres sh -c \
#     'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --exit-on-error' < 백업파일
backup_and_verify_db() {
  local file image query live restored
  (
    umask 077
    mkdir -p "$BACKUP_DIR"
  )
  chmod 700 "$BACKUP_DIR"
  file="$BACKUP_DIR/focuson-$(date -u +%Y%m%dT%H%M%SZ)-${head_sha:0:8}.dump"
  if ! (umask 077; cd server && $DOCKER compose exec -T postgres \
      sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' < /dev/null > "$file"); then
    rm -f "$file"
    echo "DB 백업 실패. 배포를 멈춥니다." >&2
    return 1
  fi
  [ -s "$file" ] || { rm -f "$file"; echo "DB 백업 파일이 비었습니다." >&2; return 1; }
  echo "DB 백업: $file ($(wc -c < "$file") bytes)"

  query="select (select count(*) from information_schema.tables where table_schema='public'),
    (select max(version::int) from flyway_schema_history where success)"
  live="$(cd server && $DOCKER compose exec -T postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "$1"' sh "$query" < /dev/null)"
  image="$(cd server && $DOCKER compose images -q postgres < /dev/null | head -n 1)"
  [ -n "$image" ] || { echo "postgres 이미지를 찾지 못했습니다." >&2; return 1; }

  $DOCKER rm -f "$RESTORE_CHECK_NAME" < /dev/null >/dev/null 2>&1 || true
  $DOCKER run -d --rm --name "$RESTORE_CHECK_NAME" --network none \
    -e POSTGRES_HOST_AUTH_METHOD=trust --tmpfs /var/lib/postgresql/data "$image" < /dev/null >/dev/null
  restored=""
  if restore_into_check "$file"; then
    restored="$($DOCKER exec "$RESTORE_CHECK_NAME" \
      psql -h 127.0.0.1 -U postgres -d restore_check -tAc "$query" < /dev/null)" || restored=""
  fi
  $DOCKER stop "$RESTORE_CHECK_NAME" < /dev/null >/dev/null 2>&1 || true
  if [ -z "$restored" ] || [ "$restored" != "$live" ]; then
    echo "DB 복원 확인 실패(운영 '$live', 복원 '$restored'). 배포를 멈춥니다." >&2
    return 1
  fi
  echo "DB 복원 확인 OK (테이블 수|Flyway 버전: $restored)"

  # 보존 기간(기본 35일)이 지난 백업만 지운다. 방금 만든 백업은 항상 남는다.
  find "$BACKUP_DIR" -maxdepth 1 -type f -name "focuson-*.dump" -mmin "+$((BACKUP_RETENTION_DAYS * 1440))" -delete
}

restore_into_check() {
  local i
  for i in $(seq 1 60); do
    # 초기화용 임시 서버는 TCP를 열지 않으므로, TCP 접속이 되면 준비가 끝난 것이다.
    if $DOCKER exec "$RESTORE_CHECK_NAME" psql -h 127.0.0.1 -U postgres -tAc 'select 1' \
        < /dev/null >/dev/null 2>&1; then
      break
    fi
    [ "$i" -eq 60 ] && return 1
    sleep 2
  done
  $DOCKER exec "$RESTORE_CHECK_NAME" createdb -h 127.0.0.1 -U postgres restore_check < /dev/null &&
    $DOCKER exec -i "$RESTORE_CHECK_NAME" pg_restore -h 127.0.0.1 -U postgres -d restore_check \
      --no-owner --no-privileges --exit-on-error < "$1"
}

if $deploy_backend; then
  echo "== DB 백업·복원 확인"
  backup_and_verify_db
  echo "== Backend 재배포"
  backend_port="$(grep -E '^BACKEND_HOST_PORT=' server/.env 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '"'"'"' ' || true)"
  backend_port="${backend_port:-8080}"
  # 교체 도중 실패해도 다음 자동 배포가 Backend를 다시 시도하게 한다.
  rm -f -- "$STATE_DIR/backend.sha"
  (cd server && $DOCKER compose up -d --build backend)
  for i in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:$backend_port/actuator/health/readiness" >/dev/null 2>&1; then
      echo "Backend health OK (port $backend_port)"
      break
    fi
    if [ "$i" -eq 30 ]; then
      echo "Backend health 확인 실패" >&2
      (cd server && $DOCKER compose logs --tail 80 backend) >&2 || true
      exit 1
    fi
    sleep 5
  done
  echo "$head_sha" > "$STATE_DIR/backend.sha"
  # 디스크가 작아(8GB) 빌드 캐시·이전 이미지를 정리한다.
  $DOCKER image prune -f >/dev/null 2>&1 || true
  $DOCKER builder prune -f >/dev/null 2>&1 || true
fi

if $deploy_ai; then
  echo "== AI 재배포"
  # 실행 중인 서비스와 같은 venv를 갱신하므로 의존성 변경 전에 성공 기록을 비운다.
  rm -f -- "$STATE_DIR/ai.sha"
  # 의존성·인코더는 서비스를 멈추기 전에 준비한다.
  "$AI_VENV/bin/python" -m pip install -q -r AI/requirements.txt
  PYTHONPATH="AI:." "$AI_VENV/bin/python" -m AI.src.models.screen_activity.setup_encoder

  sudo systemctl restart "$AI_SERVICE"
  for i in $(seq 1 60); do
    if curl -fsS -o /dev/null "$AI_HEALTH_URL" 2>/dev/null; then
      echo "AI health OK ($AI_HEALTH_URL)"
      break
    fi
    if [ "$i" -eq 60 ]; then
      echo "AI health 확인 실패 ($AI_HEALTH_URL)" >&2
      sudo journalctl -u "$AI_SERVICE" -n 80 --no-pager >&2 || true
      exit 1
    fi
    sleep 3
  done
  echo "$head_sha" > "$STATE_DIR/ai.sha"
fi

echo "== 배포 완료"
