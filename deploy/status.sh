#!/usr/bin/env bash
# npm run live:status: what is running, memory, Funnel, the deployed commit,
# the freeze state and the updater's last result.
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

row() { printf '%-13s %s\n' "$1" "$2"; }

main() {
  check_tools
  ensure_dirs
  local pid url idle health codes funnel
  say "== HelvetiStart live status ($(stamp))"

  url="$(public_url)"
  if ts funnel status 2>/dev/null | grep -q 'Funnel on'; then funnel="ON (public)"; else funnel="off (not public)"; fi
  row "Public URL" "${url:-unknown}   Funnel: $funnel"

  row "Deployed" "$(git -C "$LIVE_DIR" log -1 --format='%h %s (%cr)')"
  local target
  target="$(git -C "$LIVE_DIR" rev-parse --short "refs/remotes/$LIVE_REMOTE/$LIVE_BRANCH" 2>/dev/null || echo '?')"
  row "Following" "$LIVE_REMOTE/$LIVE_BRANCH, last fetched at $target"

  codes="$(grep -cE '^[A-Za-z0-9-]+[WENwen][[:space:]]*$' "$SERVER_DIR/tester_codes.txt" 2>/dev/null || true)"
  codes="${codes:-0}"
  if [ -s "$SERVER_DIR/site_password.txt" ]; then
    row "Gate" "on (site_password.txt), $codes tester code(s)"
  else
    row "Gate" "OFF: no server/site_password.txt (the Funnel stays off)"
  fi

  if pid="$(alive backend)"; then
    if backend_healthy require_ai; then health="healthy, model reachable"
    elif backend_healthy; then health="healthy, but the MODEL ISN'T REACHABLE"
    else health="NOT ANSWERING /api/health"; fi
    row "Backend" "running (pid $pid), $health"
    idle="$(idle_seconds)"
    if [ "$idle" -ge 0 ]; then row "Last used" "$((idle / 60)) min ago"; fi
  else
    row "Backend" "stopped"
  fi

  if pid="$(alive ollama)"; then row "Ollama" "running (pid $pid)"
  elif ollama_up; then row "Ollama" "running (NOT started by these scripts)"
  else row "Ollama" "stopped"; fi
  if ollama_up; then
    row "  settings" "$(ollama_settings)"
    OLLAMA_HOST="$OLLAMA_ADDR" "$OLLAMA_BIN" ps 2>/dev/null | sed 's/^/              /'
  fi
  row "Memory" "$(memory_pressure -Q 2>/dev/null | sed -n 's/.*free percentage: //p') free; swap $(sysctl -n vm.swapusage | awk '{print $6}') used"

  if pid="$(alive caffeinate)"; then row "caffeinate" "on (pid $pid)"; else row "caffeinate" "off"; fi
  if pid="$(alive updater)"; then row "Updater" "running (pid $pid)"; else row "Updater" "stopped"; fi
  if is_frozen; then row "Freeze" "FROZEN since $(cat "$STATE_DIR/frozen") (npm run live:unfreeze)"; else row "Freeze" "not frozen: updates go live when the app is idle"; fi
  row "Last update" "$(cat "$STATE_DIR/last-update.txt" 2>/dev/null || echo 'no run yet')"

  local net="Tailscale: $(tailscale_state)"
  if nordvpn_connected; then net="$net; NordVPN: CONNECTED (disconnect it!)"; else net="$net; NordVPN: not connected"; fi
  row "Network" "$net"
  row "Logs" "$LOG_DIR"
}

main "$@"
exit $?
