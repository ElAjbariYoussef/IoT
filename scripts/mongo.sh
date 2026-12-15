#!/usr/bin/env bash
# Starts the local MongoDB instance used by the Express API.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DBPATH="$ROOT/.data/mongodb"
LOGPATH="$ROOT/.data/logs/mongod.log"
PIDFILE="$ROOT/.data/mongodb/mongod.pid"
PORT="${MONGO_PORT:-27017}"

MONGO_BIN="${MONGO_BIN:-$HOME/.local/opt/mongodb-8.0.40/bin/mongod}"
if [ ! -x "$MONGO_BIN" ]; then
  MONGO_BIN="$(command -v mongod || true)"
fi
if [ -z "$MONGO_BIN" ] || [ ! -x "$MONGO_BIN" ]; then
  echo "[mongodb] mongod not found. Run: npm run setup" >&2
  exit 1
fi

mkdir -p "$DBPATH" "$ROOT/.data/logs"

if ss -ltn 2>/dev/null | grep -q ":${PORT} "; then
  echo "[mongodb] port $PORT already in use — assuming MongoDB is running"
  exit 0
fi

"$MONGO_BIN" \
  --dbpath "$DBPATH" \
  --bind_ip 127.0.0.1 \
  --port "$PORT" \
  --fork \
  --logpath "$LOGPATH" \
  --pidfilepath "$PIDFILE"

echo "[mongodb] listening on mongodb://127.0.0.1:$PORT (data: $DBPATH)"
