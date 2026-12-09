#!/usr/bin/env bash
# npm run live:reset [-- --keep-results]: start the user test from a clean slate.
#
#   1. export the user-test results (CSV, participants, summary)
#   2. back up the database
#   3. ask for a typed confirmation
#   4. delete users, profiles, chats, documents, progress, steps done, testers
#      and questionnaire answers (--keep-results keeps testers and answers)
#   5. keep the knowledge base, the key facts and the plan caches
#
# Participant numbers continue after a reset (T07, T08, ...), so a device that
# still has an old tester cookie can never land in a new tester's account.
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

usertest() { (cd "$SERVER_DIR" && PATH="$NODE_DIR:$PATH" "$NODE_BIN" --import tsx src/user_test.ts "$@"); }
count() { sqlite3 "$DB_FILE" "SELECT COUNT(*) FROM $1;"; }

main() {
  check_tools
  ensure_dirs
  local keep_results=""
  case "${1:-}" in
    --keep-results) keep_results=1 ;;
    "") ;;
    *) die "usage: reset.sh [--keep-results]" ;;
  esac
  [ -f "$DB_FILE" ] || die "No database at $DB_FILE."

  local dir
  dir="$EXPORT_DIR/usertest-$(date '+%Y%m%d-%H%M%S')"
  mkdir -p "$dir"
  usertest export "$dir/results.csv" >/dev/null
  usertest participants >"$dir/participants.txt"
  usertest summary >"$dir/summary.txt"
  chmod -R go-rwx "$dir"
  say "1. User-test results exported to $dir"
  backup_db before-reset || die "The backup failed; nothing was deleted."

  say ""
  say "This deletes from $DB_FILE:"
  say "   $(count users) users (with their profiles, plan progress, steps done),"
  say "   $(count chat_messages) chat messages, $(count user_documents) uploaded documents,"
  if [ -n "$keep_results" ]; then
    say "   and KEEPS the $(count testers) testers and $(count test_responses) questionnaire answers (--keep-results)."
  else
    say "   $(count testers) testers and $(count test_responses) questionnaire answers."
  fi
  say "It keeps the knowledge base, the key facts and the plan caches."
  printf 'Type RESET to delete: '
  local answer
  read -r answer
  [ "$answer" = "RESET" ] || die "Not confirmed; nothing was deleted."

  local was_running=""
  if alive backend >/dev/null; then
    was_running=1
    stop_backend
  fi
  local results_sql="DELETE FROM test_responses; DELETE FROM testers;"
  [ -n "$keep_results" ] && results_sql=""
  sqlite3 "$DB_FILE" "
    PRAGMA foreign_keys = ON;
    BEGIN;
    DELETE FROM user_document_chunks;
    DELETE FROM user_documents;
    DELETE FROM chat_messages;
    DELETE FROM step_progress;
    DELETE FROM progress;
    DELETE FROM profiles;
    DELETE FROM users;
    $results_sql
    COMMIT;
    PRAGMA wal_checkpoint(TRUNCATE);
    VACUUM;" >/dev/null
  say "Deleted. Now: $(count users) users, $(count testers) testers, $(count test_responses) answers;" \
    "kept $(count kb_chunks) knowledge chunks, $(count kb_facts) key facts, $(count plan_step_cache) stored plan steps."
  if [ -n "$was_running" ]; then start_backend; fi
}

main "$@"
exit $?
