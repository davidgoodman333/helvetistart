#!/usr/bin/env bash
# npm run live:restore                  lists the backups, newest first
# npm run live:restore -- <backup>      puts one back as the live database
#
#   1. checks the backup (SQLite integrity check) and shows what it holds
#   2. backs up the current database first (before-restore), so a restore can
#      itself be undone with another live:restore
#   3. asks for a typed confirmation
#   4. stops the backend (and holds off the updater), puts the backup in place,
#      starts the backend again if it was running. The backend brings an older
#      backup's structure up to date when it starts (server/src/migrations.ts).
#
# A restore loses everything written since the backup was made: accounts,
# chats, documents, steps done. Students' login cookies stay valid (the key is
# in server/data/login.key, not in the database), but a student whose account
# isn't in the backup is logged out.
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

count() { sqlite3 "$1" "SELECT COUNT(*) FROM $2;" 2>/dev/null || echo "?"; }

list() {
  local files
  files="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'app-*.db' | sort -r)"
  if [ -z "$files" ]; then
    say "No backups in $BACKUP_DIR."
    return 0
  fi
  say "Backups in $BACKUP_DIR, newest first (users / chat messages / documents):"
  printf '%s\n' "$files" | while IFS= read -r file; do
    say "   $(basename "$file")   $(du -h "$file" | cut -f1 | tr -d ' ')   $(count "$file" users) / $(count "$file" chat_messages) / $(count "$file" user_documents)"
  done
  say ""
  say "To restore one: npm run live:restore -- <name>"
}

main() {
  check_tools
  ensure_dirs
  [ -n "${1:-}" ] || {
    list
    return 0
  }
  local source="$1"
  [ -f "$source" ] || source="$BACKUP_DIR/$(basename "$1")"
  [ -f "$source" ] || die "No backup called $1 (npm run live:restore lists them)."
  [ "$(sqlite3 "$source" 'PRAGMA integrity_check;' 2>/dev/null)" = "ok" ] ||
    die "$(basename "$source") failed SQLite's integrity check: not restoring it."

  # The updater must not switch versions halfway: take its lock (updater.sh once()).
  if ! mkdir "$STATE_DIR/updater.lock" 2>/dev/null; then
    die "The updater is busy (deploying or checking): try again in a minute."
  fi
  echo $$ >"$STATE_DIR/updater.lock/pid"
  add_cleanup "rm -rf $(printf '%q' "$STATE_DIR/updater.lock")"

  # A private copy first: the backup below deletes backups older than
  # BACKUP_KEEP_DAYS, which could be the one being restored.
  local copy="$STATE_DIR/restore-$$.db"
  cp "$source" "$copy"
  chmod 600 "$copy"
  add_cleanup "rm -f $(printf '%q' "$copy")"

  say "Restoring $(basename "$source"):"
  say "   now:    $(count "$DB_FILE" users) users, $(count "$DB_FILE" chat_messages) chat messages, $(count "$DB_FILE" user_documents) documents"
  say "   backup: $(count "$copy" users) users, $(count "$copy" chat_messages) chat messages, $(count "$copy" user_documents) documents"
  backup_db before-restore || die "Backing up the current database failed: nothing was changed."
  say "Everything written since that backup was made is lost (the current database is kept as the before-restore backup above)."
  printf 'Type RESTORE to continue: '
  local answer
  read -r answer
  [ "$answer" = "RESTORE" ] || die "Not confirmed; nothing was changed."

  local was_running=""
  if alive backend >/dev/null; then
    was_running=1
    stop_backend
  fi
  # The -wal and -shm files belong to the database being replaced: left in
  # place, SQLite would replay them into the restored one.
  mkdir -p "$(dirname "$DB_FILE")"
  rm -f "$DB_FILE-wal" "$DB_FILE-shm"
  mv "$copy" "$DB_FILE"
  say "Restored. Now: $(count "$DB_FILE" users) users, $(count "$DB_FILE" chat_messages) chat messages, $(count "$DB_FILE" user_documents) documents."
  if [ -n "$was_running" ]; then
    start_backend
    if backend_healthy; then say "The backend is running on the restored database."; else warn "The backend isn't healthy: npm run live:status, and the log."; fi
  fi
}

main "$@"
exit $?
