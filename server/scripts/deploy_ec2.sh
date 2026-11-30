#!/usr/bin/env bash
# EC2에서 실행하는 배포 스크립트. GitHub Actions(deploy-ec2.yml)가 SSH로 넘겨 실행한다.
# 사용: bash deploy_ec2.sh auto | [backend] [ai]
#   auto   : 영역별로 마지막 배포 커밋 이후 바뀐 쪽만 배포한다.
#            (대기 중이던 실행이 새 실행으로 대체돼도 빠지는 영역이 없다)
#   backend: server/docker-compose.yml의 backend를 다시 빌드해 올린다.
#   ai     : systemd 서비스(focuson-ai)의 venv 의존성을 맞추고 재시작한다.
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/FocusOn}"
DEPLOY_BRANCH="${DEPLOY_BRANCH:-main}"
STATE_DIR="${STATE_DIR:-$HOME/.focuson-deploy}"
AI_SERVICE="${AI_SERVICE:-focuson-ai}"
AI_VENV="${AI_VENV:-$HOME/ai-venv}"
AI_HEALTH_URL="${AI_HEALTH_URL:-http://172.17.0.1:8001/health}"
DOCKER="${DOCKER:-sudo docker}"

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

cd "$APP_DIR"
mkdir -p "$STATE_DIR"

echo "== 코드 갱신 ($DEPLOY_BRANCH)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "EC2 작업 폴더에 커밋되지 않은 변경이 있어 배포를 멈춥니다." >&2
  git status --short --untracked-files=no >&2
  exit 1
fi
git fetch --prune origin "$DEPLOY_BRANCH"
git checkout -B "$DEPLOY_BRANCH" "origin/$DEPLOY_BRANCH"
head_sha="$(git rev-parse HEAD)"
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

if $deploy_backend; then
  echo "== Backend 재배포"
  backend_port="$(grep -E '^BACKEND_HOST_PORT=' server/.env 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '"'"'"' ' || true)"
  backend_port="${backend_port:-8080}"
  (cd server && $DOCKER compose up -d --build backend)
  for i in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:$backend_port/actuator/health" >/dev/null 2>&1; then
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
  # 의존성·인코더는 서비스를 멈추기 전에 준비한다. 실패하면 기존 AI는 그대로 둔다.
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
