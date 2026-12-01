#!/bin/sh
# Homelab Dashboard — powtarzalny dev stack w WSL (HomelabTest-3b847fce6b).
# Panel: http://localhost:8051 (loopback Windows). Prywatny daemon Docker
# (DinD, TYLKO unix socket, bez TCP) — panel nigdy nie widzi wspólnego dockerd.
# Źródło: C:\Users\macck\server-manager (bind 1:1) — edycja na Windows daje
# HMR (Vite) i reload (Uvicorn).
#
# Użycie: sh dev.sh up | rebuild | stop | down | status | logs [dind|backend|frontend]
# stop/down NIE kasują danych (wolumeny zostają; nie ma tu polecenia czyszczenia).
set -eu

REPO=/mnt/c/Users/macck/server-manager
STATE=/root/dev-env-8051
SOCKPATH=$STATE/run/dind.sock
PORT=8051
TAG=homelab-backend:devdind-8051
DIND_COMPOSE=$REPO/dev-dind/docker-compose.dind.yml
STACK_COMPOSE=$REPO/dev-dind/docker-compose.stack.yml
DIND_PROJ=homelabdev8051
STACK_PROJ=homelabdev

# Jawne socki: żaden env/kontekst Docker nie przekieruje komend na inny daemon.
unset DOCKER_CONTEXT DOCKER_CONFIG
# Compose nie wczytuje przy okazji żadnego domyślnego .env z katalogu projektu;
# środowisko backendu pochodzi wyłącznie z jawnego env_file w stack yml.
export COMPOSE_DISABLE_ENV_FILE=1
outer() { docker --host unix:///var/run/docker.sock "$@"; }
inner() { docker --host "unix://$SOCKPATH" "$@"; }

health_code() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$PORT/api/health" 2>/dev/null || echo 000
}

health_docker_component() {
  curl -s --max-time 5 "http://127.0.0.1:$PORT/api/health" 2>/dev/null | python3 -c 'import json,sys
try:
    print(json.load(sys.stdin).get("components", {}).get("docker", "?"))
except Exception:
    print("?")'
}

init_dev_env() {
  # Odrębne środowisko dev w PRYWATNYM stanie (te same reguły co scripts/
  # init-backend-env.py: bazą jest .env.example + świeży JWT). Repo backend/.env
  # jest ignorowane przez dev stack i pozostaje nietknięte.
  python3 - "$STATE" "$REPO/backend/.env.example" <<'EOF'
import os, re, secrets, sys
from pathlib import Path

state, example = Path(sys.argv[1]), Path(sys.argv[2])
target = state / "backend.env"
if target.exists():
    sys.exit(0)
content = example.read_text(encoding="utf-8")
entry = f"JWT_SECRET={secrets.token_hex(32)}"
match = re.search(r"(?m)^[ \t]*JWT_SECRET[ \t]*=.*$", content)
if match:
    content = content[: match.start()] + entry + content[match.end():]
else:
    content = content.rstrip() + "\n" + entry + "\n"
target.write_text(content, encoding="utf-8")
os.chmod(target, 0o600)
EOF
}

build_image() {
  echo "== build $TAG w prywatnym daemonie (postęp: tail -f $STATE/build.log) =="
  if inner build -t "$TAG" "$REPO/backend" > "$STATE/build.log" 2>&1; then
    echo "INFO: obraz gotowy: $TAG ($(inner image inspect --format '{{.Id}}' "$TAG" | cut -c8-19))"
  else
    echo "ERROR: build nieudany (ostatnie linie poniżej; pełny log: $STATE/build.log)" >&2
    tail -20 "$STATE/build.log" >&2
    return 1
  fi
}

wait_panel_ok() { # $1=limit[s] $2=opis
  i=0
  while [ "$i" -lt "$1" ]; do
    [ "$(health_code)" = "200" ] && return 0
    if [ "$i" -gt 0 ] && [ $((i % 30)) -eq 0 ]; then
      echo "  ...czekam na panel ${i}s/$1 s ($2). Diagnostyka: $0 logs frontend"
    fi
    i=$((i + 2)); sleep 2
  done
  echo "ERROR: panel nie odpowiada na 127.0.0.1:$PORT w ${1}s ($2)" >&2
  inner compose -p "$STACK_PROJ" -f "$STACK_COMPOSE" logs --tail 30 >&2 || true
  return 1
}

ensure_admin_account() {
  CRED="$STATE/credentials.txt"
  [ -f "$CRED" ] && return 0

  # Setup wizard dev-only payload; ciała odpowiedzi nie są drukowane.
  rm -f "$STATE/setup-response.json"
  sinit=$(curl -s --max-time 10 "http://127.0.0.1:$PORT/api/setup/status" 2>/dev/null \
    | python3 -c 'import json,sys
try:
    print(json.load(sys.stdin).get("initialized", False))
except Exception:
    print(False)' 2>/dev/null || echo False)
  if [ "$sinit" != "True" ]; then
    code=$(curl -s -o "$STATE/setup-response.json" -w '%{http_code}' --max-time 30 -X POST \
      "http://127.0.0.1:$PORT/api/setup/initialize" \
      -H 'Content-Type: application/json' \
      -d '{"domain":"localhost","acme_email":"dev@example.com","enable_https":false,"use_staging_acme":false,"cors_origins":["http://localhost:8051"]}')
    [ "$code" = "200" ] || echo "UWAGA: setup initialize HTTP $code (szczegóły: $STATE/setup-response.json)"
  fi

  PW=$(python3 -c 'import secrets; print(secrets.token_urlsafe(18))')
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST \
    "http://127.0.0.1:$PORT/api/auth/bootstrap" \
    -H 'Content-Type: application/json' \
    -d "{\"username\":\"devadmin\",\"password\":\"$PW\"}")
  rm -f "$STATE/setup-response.json"
  if [ "$code" = "200" ]; then
    printf 'dev panel: http://localhost:%s\nuser: devadmin\npassword: %s\n' "$PORT" "$PW" > "$CRED"
    chmod 600 "$CRED"
    echo "INFO: konto devadmin utworzone; dane logowania (0600): $CRED"
  else
    echo "UWAGA: bootstrap HTTP $code (konto devadmin już istnieje?); loguj się wg $CRED"
  fi
}

cmd_up() {
  if ! outer info >/dev/null 2>&1; then
    echo "ERROR: wspólny dockerd (unix:///var/run/docker.sock) nie odpowiada." >&2
    echo "  Po zimnym starcie WSL najpierw uruchom go zgodnie z instalacją tej dystrybucji." >&2
    echo "  dev.sh celowo nie restartuje ani nie konfiguruje daemona." >&2
    return 1
  fi

  mkdir -p "$STATE/run"; chmod 700 "$STATE"
  init_dev_env

  echo "== [1/5] start prywatnego daemona DinD (tylko unix socket, bez TCP) =="
  outer compose -p "$DIND_PROJ" -f "$DIND_COMPOSE" up -d

  echo "== [2/5] czekam na wewnętrzny dockerd =="
  i=0
  while [ "$i" -lt 120 ]; do
    inner info >/dev/null 2>&1 && break
    i=$((i + 1)); sleep 1
  done
  if ! inner info >/dev/null 2>&1; then
    echo "ERROR: wewnętrzny dockerd nie wstaje (diagnostyka: $0 logs dind)" >&2
    return 1
  fi

  echo "== [3/5] obraz backendu z bieżącego checkoutu =="
  build_image

  echo "== [4/5] stack backend+Vite na prywatnym daemonie =="
  inner compose -p "$STACK_PROJ" -f "$STACK_COMPOSE" up -d

  echo "== [5/5] panel i docker z perspektywy panelu =="
  wait_panel_ok 300 "start" || return 1
  ds=$(health_docker_component)
  if [ "$ds" != "ok" ]; then
    # Typowa przyczyna: bind socka wskazuje stary inode po restarcie DinD.
    echo "INFO: docker=$ds -> re-create backendu (świeży bind socka)"
    inner compose -p "$STACK_PROJ" -f "$STACK_COMPOSE" up -d --force-recreate backend
    wait_panel_ok 240 "po re-create" || return 1
    ds=$(health_docker_component)
  fi
  [ "$ds" = "ok" ] || { echo "ERROR: panel nie widzi prywatnego dockerd" >&2; return 1; }

  ensure_admin_account
  echo "OK: panel -> http://localhost:$PORT (dane logowania: $STATE/credentials.txt)"
}

cmd_rebuild() {
  inner info >/dev/null 2>&1 || { echo "ERROR: prywatny daemon nie działa (najpierw: $0 up)" >&2; return 1; }
  build_image
  inner compose -p "$STACK_PROJ" -f "$STACK_COMPOSE" up -d --force-recreate backend
  wait_panel_ok 240 "rebuild"
  echo "OK: backend przebudowany z checkoutu i uruchomiony"
}

cmd_stop() {
  inner compose -p "$STACK_PROJ" -f "$STACK_COMPOSE" stop 2>/dev/null || true
  outer compose -p "$DIND_PROJ" -f "$DIND_COMPOSE" stop
  echo "STOP: kontenery zatrzymane; dane (wolumeny) nietknięte."
}

cmd_down() {
  inner compose -p "$STACK_PROJ" -f "$STACK_COMPOSE" down 2>/dev/null || true
  outer compose -p "$DIND_PROJ" -f "$DIND_COMPOSE" down
  echo "DOWN: kontenery usunięte; wolumeny z danymi dev zostają."
}

cmd_status() {
  echo "== DinD (wspólny daemon, projekt $DIND_PROJ) =="
  outer compose -p "$DIND_PROJ" -f "$DIND_COMPOSE" ps
  if inner info >/dev/null 2>&1; then
    echo "== dev stack (prywatny daemon, projekt $STACK_PROJ) =="
    inner compose -p "$STACK_PROJ" -f "$STACK_COMPOSE" ps
    echo "== /api/health przez 127.0.0.1:$PORT =="
    curl -s --max-time 5 "http://127.0.0.1:$PORT/api/health"; echo
  else
    echo "== prywatny daemon: NIE DZIAŁA (uruchom: $0 up) =="
  fi
}

cmd_logs() {
  srv=${1:-}
  if [ "$srv" = "dind" ]; then
    outer logs --tail 200 "${DIND_PROJ}-dind-1"
  else
    inner compose -p "$STACK_PROJ" -f "$STACK_COMPOSE" logs --tail 200 ${1:+"$1"}
  fi
}

case "${1:-}" in
  up) cmd_up ;;
  rebuild) cmd_rebuild ;;
  stop) cmd_stop ;;
  down) cmd_down ;;
  status) cmd_status ;;
  logs) shift; cmd_logs "$@" ;;
  *) echo "użycie: $0 up|rebuild|stop|down|status|logs [dind|backend|frontend]" >&2; exit 2 ;;
esac
