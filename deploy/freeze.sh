#!/usr/bin/env bash
# npm run live:freeze / live:unfreeze: pause or resume automatic updates.
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

main() {
  check_tools
  ensure_dirs
  case "${1:-}" in
    on)
      stamp >"$STATE_DIR/frozen"
      say "Frozen: the updater won't change the live copy until npm run live:unfreeze."
      if [ -d "$STATE_DIR/updater.lock" ]; then
        say "(An update check is running right now; it stops before switching versions.)"
      fi
      ;;
    off)
      rm -f "$STATE_DIR/frozen"
      say "Unfrozen: new commits on $LIVE_REMOTE/$LIVE_BRANCH go live again (after a passing build, when the app is idle)."
      ;;
    *) die "usage: freeze.sh on|off" ;;
  esac
}

main "$@"
exit $?
