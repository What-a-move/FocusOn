#!/usr/bin/env bash
# EC2에서 실행하는 배포 스크립트. GitHub Actions(deploy-ec2.yml)가 SSH로 넘겨 실행한다.
# 사용: bash deploy_ec2.sh [backend] [ai]
#   backend: server/docker-compose.yml의 backend를 다시 빌드해 올린다.
#   ai     : 실행 중인 uvicorn을 같은 명령으로 다시 띄운다.
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/FocusOn}"
DEPLOY_BRANCH="${DEPLOY_BRANCH:-main}"
AI_LOG="${AI_LOG:-$APP_DIR/logs/ai.log}"
# 실행 중인 uvicorn이 없을 때만 쓰는 기본 실행 명령
AI_DEFAULT_CMD="${AI_DEFAULT_CMD:-AI/.venv/bin/python -m uvicorn AI.src.main:app --env-file AI/.env --host 0.0.0.0 --port 8000 --http h11 --no-access-log}"

deploy_backend=false
deploy_ai=false
for target in "$@"; do
  case "$target" in
    backend) deploy_backend=true ;;
    ai) deploy_ai=true ;;
    *) echo "알 수 없는 대상: $target" >&2; exit 2 ;;
  esac
done

cd "$APP_DIR"

echo "== 코드 갱신 ($DEPLOY_BRANCH)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "EC2 작업 폴더에 커밋되지 않은 변경이 있어 배포를 멈춥니다." >&2
  git status --short --untracked-files=no >&2
  exit 1
fi
git fetch --prune origin "$DEPLOY_BRANCH"
git checkout -B "$DEPLOY_BRANCH" "origin/$DEPLOY_BRANCH"
echo "배포 커밋: $(git log -1 --oneline)"

if $deploy_backend; then
  echo "== Backend 재배포"
  (cd server && docker compose up -d --build backend)
  for i in $(seq 1 30); do
    if curl -fsS http://127.0.0.1:8080/actuator/health >/dev/null 2>&1; then
      echo "Backend health OK"
      break
    fi
    if [ "$i" -eq 30 ]; then
      echo "Backend health 확인 실패" >&2
      (cd server && docker compose logs --tail 80 backend) >&2 || true
      exit 1
    fi
    sleep 5
  done
  docker image prune -f >/dev/null 2>&1 || true
fi

if $deploy_ai; then
  echo "== AI 재배포"
  pid="$(pgrep -f 'uvicorn AI\.src\.main:app' | head -n 1 || true)"
  if [ -n "$pid" ]; then
    # 지금 떠 있는 명령과 작업 폴더를 그대로 재사용한다.
    mapfile -d '' ai_cmd < "/proc/$pid/cmdline"
    ai_cwd="$(readlink "/proc/$pid/cwd")"
    port="$(printf '%s\n' "${ai_cmd[@]}" | grep -A1 -x -- '--port' | tail -n 1 || true)"
    echo "기존 uvicorn(pid $pid) 종료"
    kill "$pid"
    for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
    kill -0 "$pid" 2>/dev/null && kill -9 "$pid"
  else
    echo "실행 중인 uvicorn이 없어 기본 명령으로 시작합니다."
    read -r -a ai_cmd <<< "$AI_DEFAULT_CMD"
    ai_cwd="$APP_DIR"
    port=8000
  fi
  port="${port:-8000}"

  python_bin="${ai_cmd[0]}"
  case "$python_bin" in /*) ;; *) python_bin="$ai_cwd/$python_bin" ;; esac
  if [ -x "$python_bin" ]; then
    "$python_bin" -m pip install -q -r "$APP_DIR/AI/requirements.txt"
  fi

  mkdir -p "$(dirname "$AI_LOG")"
  (cd "$ai_cwd" && PYTHONPATH="AI:." nohup "${ai_cmd[@]}" >> "$AI_LOG" 2>&1 < /dev/null &)

  for i in $(seq 1 60); do
    if curl -sS -o /dev/null "http://127.0.0.1:$port/docs" 2>/dev/null; then
      echo "AI 응답 확인 (port $port)"
      break
    fi
    if [ "$i" -eq 60 ]; then
      echo "AI 시작 확인 실패" >&2
      tail -n 80 "$AI_LOG" >&2 || true
      exit 1
    fi
    sleep 3
  done
fi

echo "== 배포 완료"
