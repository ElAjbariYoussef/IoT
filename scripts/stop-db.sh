#!/usr/bin/env bash
# Stops the local MongoDB instance started by scripts/mongo.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PIDFILE="$ROOT/.data/mongodb/mongod.pid"

if [ ! -f "$PIDFILE" ]; then
  echo "[mongodb] no pid file; nothing to stop"
  exit 0
fi

PID="$(cat "$PIDFILE")"
if kill -0 "$PID" 2>/dev/null; then
  kill "$PID"
  echo "[mongodb] stopped pid $PID"
else
  echo "[mongodb] pid $PID is not running"
fi
rm -f "$PIDFILE"
