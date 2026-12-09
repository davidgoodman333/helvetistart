#!/usr/bin/env bash
# npm run live:facts / live:usertest -- ...: the backend's own commands
# (npm run facts, npm run usertest) in the live copy, with Node 22.
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

main() {
  check_tools
  ensure_dirs
  local script="$1"
  shift
  (cd "$SERVER_DIR" && PATH="$NODE_DIR:$PATH" npm run --silent "$script" -- "$@")
  # Approved or rejected key facts change what plan steps say: have the running
  # backend rewrite the affected steps now (POST /api/warmup), without a restart.
  if [ "$script" = "facts" ] && { [ "${1:-}" = "approve" ] || [ "${1:-}" = "reject" ]; }; then
    if alive backend >/dev/null && api POST /api/warmup >/dev/null 2>&1; then
      say "The backend is rewriting the plan steps that use these facts (in the background)."
    else
      say "The backend isn't running: plan steps are rewritten at the next npm run live:start."
    fi
  fi
}

main "$@"
exit $?
