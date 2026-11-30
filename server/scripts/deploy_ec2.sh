#!/usr/bin/env bash
# EC2에서 실행하는 배포 스크립트. GitHub Actions(deploy-ec2.yml)가 SSH로 넘겨 실행한다.
# 사용: bash deploy_ec2.sh auto | [backend] [ai]
#   auto   : 영역별로 마지막 배포 커밋 이후 바뀐 쪽만 배포한다.
#            (대기 중이던 실행이 새 실행으로 대체돼도 빠지는 영역이 없다)
#   backend: server/docker-compose.yml의 backend를 다시 빌드해 올린다.
#   ai     : 실행 중인 uvicorn을 같은 명령으로 다시 띄운다.
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/FocusOn}"
DEPLOY_BRANCH="${DEPLOY_BRANCH:-main}"
STATE_DIR="${STATE_DIR:-$HOME/.focuson-deploy}"
AI_LOG="${AI_LOG:-$APP_DIR/logs/ai.log}"
# 실행 중인 uvicorn이 없을 때만 쓰는 기본 실행 명령
AI_DEFAULT_CMD="${AI_DEFAULT_CMD:-AI/.venv/bin/python -m uvicorn AI.src.main:app --env-file AI/.env --host 0.0.0.0 --port 8000 --http h11 --no-access-log}"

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

# 인자 배열에서 --port 값을 찾는다. 없으면 8000.
port_of() {
  local prev="" arg
  for arg in "$@"; do
    if [ "$prev" = "--port" ]; then echo "$arg"; return; fi
    case "$arg" in --port=*) echo "${arg#--port=}"; return ;; esac
    prev="$arg"
  done
  echo 8000
}

# 실행 파일 경로: '/'가 있으면 작업 폴더 기준, 없으면 PATH에서 찾는다.
resolve_bin() {
  local bin="$1" cwd="$2"
  case "$bin" in
    /*) echo "$bin" ;;
    */*) echo "$cwd/$bin" ;;
    *) command -v "$bin" || true ;;
  esac
}

if $deploy_backend; then
  echo "== Backend 재배포"
  backend_port="$(grep -E '^BACKEND_HOST_PORT=' server/.env 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '"'"'"' ' || true)"
  backend_port="${backend_port:-8080}"
  (cd server && docker compose up -d --build backend)
  for i in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:$backend_port/actuator/health" >/dev/null 2>&1; then
      echo "Backend health OK (port $backend_port)"
      break
    fi
    if [ "$i" -eq 30 ]; then
      echo "Backend health 확인 실패" >&2
      (cd server && docker compose logs --tail 80 backend) >&2 || true
      exit 1
    fi
    sleep 5
  done
  echo "$head_sha" > "$STATE_DIR/backend.sha"
  docker image prune -f >/dev/null 2>&1 || true
fi

if $deploy_ai; then
  echo "== AI 재배포"
  pid="$(pgrep -f 'uvicorn AI\.src\.main:app' | head -n 1 || true)"
  if [ -n "$pid" ]; then
    # 지금 떠 있는 명령과 작업 폴더를 그대로 재사용한다.
    mapfile -d '' ai_cmd < "/proc/$pid/cmdline"
    ai_cwd="$(readlink "/proc/$pid/cwd")"
  else
    echo "실행 중인 uvicorn이 없어 기본 명령으로 시작합니다."
    read -r -a ai_cmd <<< "$AI_DEFAULT_CMD"
    ai_cwd="$APP_DIR"
  fi
  port="$(port_of "${ai_cmd[@]}")"

  # 의존성은 기존 프로세스를 멈추기 전에 준비한다. 실패하면 기존 AI는 그대로 둔다.
  python_bin="$(resolve_bin "${ai_cmd[0]}" "$ai_cwd")"
  if [ -n "$python_bin" ] && [ -x "$python_bin" ]; then
    "$python_bin" -m pip install -q -r "$APP_DIR/AI/requirements.txt"
  else
    echo "Python 실행 파일을 찾지 못해 의존성 설치를 건너뜁니다: ${ai_cmd[0]}" >&2
  fi

  if [ -n "$pid" ]; then
    echo "기존 uvicorn(pid $pid) 종료"
    kill "$pid"
    for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
    if kill -0 "$pid" 2>/dev/null; then kill -9 "$pid"; fi
  fi

  mkdir -p "$(dirname "$AI_LOG")"
  (cd "$ai_cwd" && PYTHONPATH="AI:." nohup "${ai_cmd[@]}" >> "$AI_LOG" 2>&1 < /dev/null &)

  for i in $(seq 1 60); do
    if curl -fsS -o /dev/null "http://127.0.0.1:$port/health" 2>/dev/null; then
      echo "AI health OK (port $port)"
      break
    fi
    if [ "$i" -eq 60 ]; then
      echo "AI health 확인 실패 (/health)" >&2
      tail -n 80 "$AI_LOG" >&2 || true
      exit 1
    fi
    sleep 3
  done
  echo "$head_sha" > "$STATE_DIR/ai.sha"
fi

echo "== 배포 완료"
