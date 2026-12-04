#!/usr/bin/env bash
set -euo pipefail
repo_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
command -v uv >/dev/null
command -v node >/dev/null
if /usr/sbin/lsof -t -iTCP:49500 -iTCP:49502 -iTCP:49510 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Hermes ports 49500/49502/49510 are already in use. Stop the existing instances before starting dev." >&2
  exit 1
fi
bridge_pid=""
frontend_pid=""
cleanup() {
  trap - EXIT INT TERM
  if [[ -n "$frontend_pid" ]]; then kill "$frontend_pid" 2>/dev/null || true; fi
  if [[ -n "$bridge_pid" ]]; then kill "$bridge_pid" 2>/dev/null || true; fi
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM
(cd "$repo_dir/backend" && exec uv run python -m hcc) &
bridge_pid=$!
(cd "$repo_dir/frontend" && exec node node_modules/next/dist/bin/next dev -H 127.0.0.1 -p 49502) &
frontend_pid=$!
while kill -0 "$bridge_pid" 2>/dev/null && kill -0 "$frontend_pid" 2>/dev/null; do sleep 1; done
exit 1
