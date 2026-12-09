#!/usr/bin/env bash
# npm run live:restart: restart only the backend (e.g. after changing
# site_password.txt, or to clear a gate lockout). Takes a few seconds.
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

main() {
  check_tools
  ensure_dirs
  stop_backend
  start_backend || die "The backend didn't come back (log: $LOG_DIR/backend.log)."
  backend_healthy require_ai && say "Healthy, model reachable." || warn "Not healthy yet: npm run live:status"
}

main "$@"
exit $?
