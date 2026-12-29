#!/usr/bin/env bash
# Local PostgreSQL control for SeatVerse (no Docker).
# PG binaries come from the pgserver wheel (PostgreSQL 16.2 for win_amd64).
# Override the binary directory with SEATVERSE_PG_BIN if yours lives elsewhere.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PG_BIN="${SEATVERSE_PG_BIN:-/c/Development/tools-pg/x/pgserver/pginstall/bin}"
DATA_DIR="${SEATVERSE_PGDATA:-$ROOT/backend/.pgdata}"
LOG_FILE="$ROOT/backend/.pgdata/postgres.log"
PORT="${SEATVERSE_PGPORT:-5433}"
DB_USER="${SEATVERSE_PGUSER:-seatverse}"
DB_NAME="${SEATVERSE_PGDB:-seatverse}"

if [ ! -x "$PG_BIN/pg_ctl.exe" ] && [ ! -x "$PG_BIN/pg_ctl" ]; then
  echo "pg_ctl not found in $PG_BIN. Set SEATVERSE_PG_BIN." >&2
  exit 1
fi

case "${1:-status}" in
  init)
    if [ ! -f "$DATA_DIR/PG_VERSION" ]; then
      mkdir -p "$DATA_DIR"
      "$PG_BIN/initdb.exe" -D "$DATA_DIR" -U "$DB_USER" --auth=trust --encoding=UTF8 --locale=C
    fi
    ;;
  start)
    if "$PG_BIN/pg_isready.exe" -h 127.0.0.1 -p "$PORT" -U "$DB_USER" -d postgres >/dev/null 2>&1; then
      echo "PostgreSQL already running on 127.0.0.1:$PORT"
    else
      "$PG_BIN/pg_ctl.exe" -D "$DATA_DIR" -l "$LOG_FILE" -o "-p $PORT -h 127.0.0.1" -w start
    fi
    # Create the application database if it does not exist yet.
    if ! "$PG_BIN/psql.exe" -h 127.0.0.1 -p "$PORT" -U "$DB_USER" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1; then
      "$PG_BIN/createdb.exe" -h 127.0.0.1 -p "$PORT" -U "$DB_USER" "$DB_NAME"
    fi
    "$PG_BIN/pg_isready.exe" -h 127.0.0.1 -p "$PORT" -U "$DB_USER" -d postgres
    ;;
  stop)
    "$PG_BIN/pg_ctl.exe" -D "$DATA_DIR" -m fast stop
    ;;
  status)
    "$PG_BIN/pg_isready.exe" -h 127.0.0.1 -p "$PORT" -U "$DB_USER" -d postgres
    ;;
  *)
    echo "usage: $0 {init|start|stop|status}" >&2
    exit 1
    ;;
esac
