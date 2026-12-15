#!/usr/bin/env bash
# Starts MongoDB, the Express API and the Vite dev server together.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ ! -d "$ROOT/server/node_modules" ] || [ ! -d "$ROOT/frontend/node_modules" ]; then
  echo "[dev] dependencies missing. Run: npm run setup" >&2
  exit 1
fi

bash "$ROOT/scripts/mongo.sh"

# Respect PORT from .env so the preflight check matches the API.
API_PORT="$(sed -n 's/^[[:space:]]*PORT[[:space:]]*=[[:space:]]*//p' "$ROOT/.env" 2>/dev/null | tail -1 | tr -d '\r"')"
API_PORT="${API_PORT:-5000}"
CLIENT_PORT=5173

port_busy() {
  ss -ltn 2>/dev/null | grep -q ":$1 "
}

SERVER_PID=""
CLIENT_PID=""

cleanup() {
  if [ -z "$SERVER_PID" ] && [ -z "$CLIENT_PID" ]; then
    return
  fi
  echo
  echo "[dev] stopping API and dashboard"
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  if [ -n "$CLIENT_PID" ]; then
    kill "$CLIENT_PID" 2>/dev/null || true
    wait "$CLIENT_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

if port_busy "$API_PORT"; then
  if curl -fsS --max-time 2 "http://127.0.0.1:$API_PORT/api/health" >/dev/null; then
    echo "[dev] API already running on :$API_PORT — reusing it"
  else
    echo "[dev] port $API_PORT is busy but /api/health does not answer." >&2
    echo "[dev] stop the process using it (ss -ltnp | grep :$API_PORT) and retry." >&2
    exit 1
  fi
else
  (cd "$ROOT/server" && npm run dev) &
  SERVER_PID=$!
fi

if port_busy "$CLIENT_PORT"; then
  echo "[dev] port $CLIENT_PORT is already in use." >&2
  echo "[dev] stop the other Vite instance (or the tab running it) and retry." >&2
  exit 1
fi

(cd "$ROOT/frontend" && npm run dev) &
CLIENT_PID=$!

echo "[dev] API      -> http://127.0.0.1:$API_PORT"
echo "[dev] dashboard-> http://127.0.0.1:$CLIENT_PORT"
wait
