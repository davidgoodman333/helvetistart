#!/usr/bin/env bash
# npm run live:stop: Funnel off, then the updater, the backend, Ollama and
# caffeinate, then a database backup (deploy/README.md).
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

main() {
  check_tools
  ensure_dirs
  say "== HelvetiStart live: stop ($(stamp))"

  if ts funnel status 2>/dev/null | grep -q 'Funnel on'; then
    ts funnel --https=443 off >/dev/null 2>&1 || ts funnel reset
    say "Funnel off: the site is no longer public."
  else
    say "Funnel was off."
  fi

  local pid
  if pid="$(alive updater)"; then
    pkill -TERM -P "$pid" 2>/dev/null || true # a check that is running right now
  fi
  stop_pid updater 5
  rm -rf "$STATE_DIR/updater.lock"

  stop_backend

  if alive ollama >/dev/null; then
    stop_pid ollama 15
  elif ollama_up; then
    warn "An Ollama that these scripts didn't start is still running; left alone."
  fi

  stop_pid caffeinate 2
  backup_db stop
  say "Stopped. Start again with: npm run live:start"
}

main "$@"
exit $?
