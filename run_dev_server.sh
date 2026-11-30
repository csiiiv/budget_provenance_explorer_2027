#!/usr/bin/env bash
# Start the provenance explorers dev server from the repo root.
#
# Usage:
#   ./run_dev_server.sh              # install deps if needed, then run on :5180
#   ./run_dev_server.sh --build      # production build + preview server instead
#   ./run_dev_server.sh --fresh      # wipe node_modules and reinstall
#
# Pages: / (landing), /FMR.html, /FMR_docs.html, /nia.html, /nia-titles.html, /dpwh.html, /about.html
set -euo pipefail
cd "$(dirname "$0")"

MODE="dev"
FRESH=0
for arg in "$@"; do
  case "$arg" in
    --build) MODE="preview" ;;
    --fresh) FRESH=1 ;;
    *) echo "Unknown option: $arg (use --build or --fresh)" >&2; exit 2 ;;
  esac
done

if [ ! -x "$(command -v node)" ]; then
  echo "Node.js not found — install Node 22+ first: https://nodejs.org" >&2
  exit 1
fi
MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$MAJOR" -lt 22 ]; then
  echo "Node 22+ required (found $(node --version))" >&2
  exit 1
fi

if [ "$FRESH" -eq 1 ]; then
  echo "» Removing web/node_modules for a clean install…"
  rm -rf web/node_modules
fi

# Install dependencies when missing or when the lockfile is newer.
if [ ! -d web/node_modules ] || [ web/package-lock.json -nt web/node_modules/.package-lock.json ]; then
  echo "» Installing web dependencies…"
  npm --prefix web ci --no-audit --no-fund
fi

PORT=5180

# Check if anything is already listening on $PORT.
get_port_pids() {
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null | sort -u || true
  elif command -v ss >/dev/null 2>&1; then
    ss -ltnp "sport = :$PORT" 2>/dev/null | sed -n 's/.*pid=\([0-9]\+\).*/\1/p' | sort -u || true
  elif command -v fuser >/dev/null 2>&1; then
    fuser "$PORT/tcp" 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+$' | sort -u || true
  fi
}

check_port() {
  local pids pid cmd cwd reply
  pids="$(get_port_pids)"
  [ -z "$pids" ] && return 0

  echo "» Port $PORT is already in use by:"
  for pid in $pids; do
    cmd="$(ps -p "$pid" -o user=,args= 2>/dev/null || echo "(unknown process)")"
    cwd=""
    if [ -r "/proc/$pid/cwd" ]; then
      cwd="$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)"
    elif command -v lsof >/dev/null 2>&1; then
      cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n1 || true)"
    fi
    echo "    PID $pid: $cmd"
    [ -n "$cwd" ] && echo "      cwd: $cwd"
  done

  printf "End the process(es) on port %s and continue? [y/N] " "$PORT"
  read -r reply || reply=""
  case "$reply" in
    y|Y|yes|YES)
      for pid in $pids; do
        kill "$pid" 2>/dev/null || true
      done
      for _ in 1 2 3 4 5 6; do
        [ -z "$(get_port_pids)" ] && break
        sleep 0.5
      done
      pids="$(get_port_pids)"
      if [ -n "$pids" ]; then
        echo "» Process still running; sending SIGKILL…"
        for pid in $pids; do
          kill -9 "$pid" 2>/dev/null || true
        done
        sleep 0.3
      fi
      if [ -n "$(get_port_pids)" ]; then
        echo "Could not free port $PORT." >&2
        exit 1
      fi
      echo "» Port $PORT is now free."
      ;;
    *)
      echo "Aborted — port $PORT is still in use." >&2
      exit 1
      ;;
  esac
}

check_port

if [ "$MODE" = "preview" ]; then
  echo "» Building production bundle…"
  npm --prefix web run build
  echo "» Starting preview server on http://localhost:${PORT}/"
  exec npm --prefix web run preview
else
  echo "» Starting Vite dev server on http://localhost:${PORT}/"
  exec npm --prefix web run dev
fi
