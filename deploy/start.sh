#!/usr/bin/env bash
# npm run live:start: Ollama, the backend, Tailscale Funnel, caffeinate and the
# updater, then the public URL and a status summary (deploy/README.md).
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

funnel_on() {
  # The first time on a tailnet, Tailscale prints a link to approve Funnel and
  # waits until someone opens it: show the link and keep waiting a while.
  local out="$STATE_DIR/funnel-start.txt" pid i shown=""
  ts funnel --bg "$API_PORT" >"$out" 2>&1 &
  pid=$!
  for ((i = 0; i < 600; i++)); do
    kill -0 "$pid" 2>/dev/null || break
    if [ -z "$shown" ] && grep -q 'https://login.tailscale.com' "$out"; then
      say ""
      say ">>> Tailscale needs an approval for Funnel. Open this link (log in as the tailnet owner):"
      grep -o 'https://login.tailscale.com[^ ]*' "$out" | head -1
      say ">>> Waiting up to 5 minutes..."
      shown=1
    fi
    sleep 0.5
  done
  if kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
    cat "$out" >&2
    warn "Funnel wasn't turned on (not approved yet?). Run npm run live:start again after approving."
    return 1
  fi
  wait "$pid" || {
    cat "$out" >&2
    warn "tailscale funnel failed (see above)."
    return 1
  }
  say "Funnel on: $(public_url) -> http://127.0.0.1:$API_PORT"
}

main() {
  check_tools
  ensure_dirs
  say "== HelvetiStart live: start ($(stamp))"
  check_network
  start_ollama
  # The live copy's node_modules match its lockfiles (after the first manual npm ci).
  local dir
  for dir in "$LIVE_DIR" "$SERVER_DIR"; do
    [ -f "$dir/node_modules/.deploy-lock-hash" ] || mark_deps "$dir" || true
  done
  start_backend || die "The backend didn't start; nothing was made public."
  backend_healthy require_ai || warn "The backend answers, but /api/health isn't ok or the model isn't reachable yet."

  # Never public without the gate: without a password everything, including
  # ingest and the answers export, would be open to anyone with the URL.
  if [ -s "$SERVER_DIR/site_password.txt" ] || [ -n "${HELVETISTART_SITE_PASSWORD:-}" ]; then
    funnel_on || true
  else
    warn "No $SERVER_DIR/site_password.txt: the gate is off, so the Funnel stays OFF. Create it, then npm run live:restart and npm run live:start."
  fi

  if pid="$(alive caffeinate)"; then
    say "caffeinate is running (pid $pid)."
  else
    # -i idle sleep, -m disk sleep, -s system sleep on power: the screen may sleep, the Mac may not.
    nohup caffeinate -ims >/dev/null 2>&1 &
    echo $! >"$STATE_DIR/caffeinate.pid"
    say "caffeinate started: the Mac won't sleep while plugged in (keep the lid open)."
  fi

  if pid="$(alive updater)"; then
    say "Updater is running (pid $pid)."
  else
    nohup bash "$DEPLOY_DIR/updater.sh" --loop >>"$LOG_DIR/updater.log" 2>&1 &
    echo $! >"$STATE_DIR/updater.pid"
    say "Updater started: checks $LIVE_REMOTE/$LIVE_BRANCH every ${UPDATE_EVERY_SECONDS}s$(is_frozen && echo ' (FROZEN: it will not update until npm run live:unfreeze)')."
  fi

  say ""
  bash "$DEPLOY_DIR/status.sh"
}

main "$@"
exit $?
