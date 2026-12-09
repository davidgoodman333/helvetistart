#!/usr/bin/env bash
# npm run live:backup: a consistent copy of the database, with a timestamp.
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

main() {
  check_tools
  ensure_dirs
  backup_db manual
}

main "$@"
exit $?
