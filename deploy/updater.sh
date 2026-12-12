#!/usr/bin/env bash
# The updater: keeps the live copy on LIVE_REMOTE/LIVE_BRANCH (origin/main).
#
#   updater.sh --loop   every UPDATE_EVERY_SECONDS (live:start runs this)
#   updater.sh --once   one check (npm run live:update)
#
# One check: does nothing while frozen. Fetches; if there is a new commit, builds
# it in a staging worktree (npm ci only when a lockfile changed, then npm run
# check: the build, both type-checks and the tests, the same as GitHub's check
# in .github/workflows/check.yml). A failed check is logged and that commit is skipped
# until a newer one appears. A passing build waits until nobody has used the app
# for IDLE_BEFORE_RESTART_SECONDS (giving up after IDLE_GIVE_UP_SECONDS, to retry
# at a later check), then switches the live copy and restarts the backend; if
# /api/health then fails, it rolls back. Afterwards it re-ingests the knowledge
# files that changed. The database is backed up before every switch and once
# every BACKUP_EVERY_HOURS (lib.sh: backup_db, which also deletes backups older
# than BACKUP_KEEP_DAYS). server/data/, site_password.txt and tester_codes.txt are
# never touched (git ignores them, and the updater never runs git clean there).
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

# The result of a check, for live:status; logged when it changes.
result() {
  local line
  line="$(stamp) $*"
  if [ "$*" != "$(sed 's/^[0-9-]* [0-9:]* //' "$STATE_DIR/last-update.txt" 2>/dev/null)" ]; then say "$line"; fi
  printf '%s\n' "$line" >"$STATE_DIR/last-update.txt"
}

build_in_staging() {
  local target="$1" log="$LOG_DIR/build-$(short "$1").log"
  if [ ! -e "$STAGING_DIR/.git" ]; then
    git -C "$LIVE_DIR" worktree prune
    git -C "$LIVE_DIR" worktree add --detach "$STAGING_DIR" "$target" >>"$log" 2>&1 || return 1
  fi
  # Every step joined with &&: bash ignores set -e inside a tested subshell.
  if ! (
    cd "$STAGING_DIR" &&
      git checkout --quiet --detach --force "$target" &&
      echo "== build $(git log -1 --format='%h %s') at $(stamp)" &&
      ensure_deps "$STAGING_DIR" &&
      ensure_deps "$STAGING_DIR/server" &&
      echo "== npm run check: build, type-check both parts, tests (the same as GitHub's check)" &&
      PATH="$NODE_DIR:$PATH" npm run check &&
      echo "== passed"
  ) >>"$log" 2>&1; then
    echo "== FAILED" >>"$log"
    tail -15 "$log"
    return 1
  fi
  echo "$target" >"$STATE_DIR/staged-ok"
}

# Succeeds once the app has been idle long enough (or the backend is down, so
# nobody can be using it); fails after IDLE_GIVE_UP_SECONDS or when frozen.
# The backend's status file says how long it has been idle. A backend from
# before live_status.ts writes none: then "idle" means no open connection to
# the API port (Funnel visitors included) during the whole period.
wait_until_idle() {
  local waited=0 idle quiet=0
  while :; do
    is_frozen && return 1
    idle="$(idle_seconds)"
    [ "$idle" -ge "$IDLE_BEFORE_RESTART_SECONDS" ] && return 0
    if [ "$idle" -lt 0 ]; then
      backend_answers || return 0
      if [ "$(lsof -nP -iTCP:"$API_PORT" -sTCP:ESTABLISHED 2>/dev/null | wc -l)" -eq 0 ]; then
        quiet=$((quiet + 15))
      else
        quiet=0
      fi
      [ "$quiet" -ge "$IDLE_BEFORE_RESTART_SECONDS" ] && return 0
    fi
    [ "$waited" -ge "$IDLE_GIVE_UP_SECONDS" ] && return 1
    if [ "$waited" -eq 0 ]; then say "$(stamp) waiting until nobody has used the app for $((IDLE_BEFORE_RESTART_SECONDS / 60)) min..."; fi
    sleep 15
    waited=$((waited + 15))
  done
}

# Re-ingest the knowledge files that changed between two commits; note a
# changed source list.
after_switch() {
  local from="$1" to="$2" files ids
  files="$(git -C "$LIVE_DIR" diff --name-only "$from" "$to" -- server/knowledge/ | sed 's#^server/knowledge/##')"
  if [ -n "$files" ]; then
    # localPath -> id, from server/src/sources.ts
    ids="$(cd "$SERVER_DIR" && printf '%s\n' "$files" | "$NODE_BIN" --import tsx --input-type=module -e '
      import { SOURCES } from "./src/sources.ts";
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        const files = new Set(s.split("\n").filter(Boolean));
        console.log(JSON.stringify(SOURCES.filter((src) => src.localPath && files.has(src.localPath)).map((src) => src.id)));
      });')" || ids="[]"
    if [ "$ids" != "[]" ]; then
      say "$(stamp) knowledge files changed: re-ingesting $ids"
      if api POST /api/ingest "{\"only\": $ids}" >"$LOG_DIR/reingest-$(short "$to").json"; then
        say "$(stamp) re-ingested $ids"
      else
        say "$(stamp) re-ingesting $ids FAILED (see $LOG_DIR/reingest-$(short "$to").json); run npm run live:refresh"
      fi
    fi
  fi
  if ! git -C "$LIVE_DIR" diff --quiet "$from" "$to" -- server/src/sources.ts; then
    say "$(stamp) server/src/sources.ts changed: a manual full refresh is recommended (npm run live:refresh, then approve facts)."
  fi
}

switch_to() {
  local target="$1" current="$2"
  say "$(stamp) switching $(short "$current") -> $(short "$target")"
  # A new version may change the database's structure when it starts
  # (server/src/migrations.ts), and a rollback brings back the code, not the
  # data: so a backup first, and no update without one.
  if ! backup_db "before-$(short "$target")"; then
    result "the backup before $(short "$target") FAILED: not switching; still on $(short "$current")"
    return 0
  fi
  echo "$current" >"$STATE_DIR/previous-commit"
  rsync -a --delete "$LIVE_DIR/dist/" "$STATE_DIR/dist.previous/"
  if ! git -C "$LIVE_DIR" checkout --quiet --detach "$target"; then
    result "could not check out $(short "$target") in $LIVE_DIR (local changes there?); still on $(short "$current")"
    return 0
  fi
  stop_backend
  # From here on nothing may abort the script with the backend stopped: every
  # step is tested, and any failure goes to the rollback below.
  if ensure_deps "$LIVE_DIR" && ensure_deps "$SERVER_DIR" &&
    rsync -a --delete "$STAGING_DIR/dist/" "$LIVE_DIR/dist/" &&
    start_backend && backend_healthy; then
    rm -f "$STATE_DIR/skip-commit"
    result "deployed $(git -C "$LIVE_DIR" log -1 --format='%h %s') (was $(short "$current"))"
    after_switch "$current" "$target" || true
    return 0
  fi
  # Roll back to the version that was running.
  say "$(stamp) $(short "$target") isn't healthy: rolling back to $(short "$current")"
  stop_backend || true
  git -C "$LIVE_DIR" checkout --quiet --detach --force "$current" || true
  ensure_deps "$LIVE_DIR" || true
  ensure_deps "$SERVER_DIR" || true
  rsync -a --delete "$STATE_DIR/dist.previous/" "$LIVE_DIR/dist/" || true
  start_backend || true
  echo "$target" >"$STATE_DIR/skip-commit"
  result "$(short "$target") failed its health check: rolled back to $(short "$current"); skipping it until a newer commit"
}

once() {
  check_tools
  ensure_dirs
  # The daily backup, also while frozen (a freeze stops updates, not backups).
  backup_if_due || say "$(stamp) the daily backup FAILED; trying again at the next check"
  if is_frozen; then
    result "frozen (since $(cat "$STATE_DIR/frozen")): no updates"
    return 0
  fi
  # One check at a time; a lock left by a check that died is cleared.
  if ! mkdir "$STATE_DIR/updater.lock" 2>/dev/null; then
    local holder
    holder="$(cat "$STATE_DIR/updater.lock/pid" 2>/dev/null || true)"
    if [ -n "$holder" ] && kill -0 "$holder" 2>/dev/null; then return 0; fi
    rm -rf "$STATE_DIR/updater.lock"
    mkdir "$STATE_DIR/updater.lock"
  fi
  echo $$ >"$STATE_DIR/updater.lock/pid"
  add_cleanup "rm -rf $(printf '%q' "$STATE_DIR/updater.lock")"

  if ! git -C "$LIVE_DIR" fetch --quiet "$LIVE_REMOTE" \
    "+refs/heads/$LIVE_BRANCH:refs/remotes/$LIVE_REMOTE/$LIVE_BRANCH" 2>"$STATE_DIR/fetch-error.txt"; then
    result "git fetch from $LIVE_REMOTE failed (offline?): $(head -1 "$STATE_DIR/fetch-error.txt")"
    return 0
  fi
  local target current
  target="$(git -C "$LIVE_DIR" rev-parse "refs/remotes/$LIVE_REMOTE/$LIVE_BRANCH")"
  current="$(git -C "$LIVE_DIR" rev-parse HEAD)"
  if [ "$target" = "$current" ]; then
    # A switch that died halfway could leave the backend stopped (live:stop
    # stops the updater first, so this never undoes a deliberate stop).
    if ! alive backend >/dev/null && ! backend_answers; then
      say "$(stamp) the backend wasn't running: starting it"
      start_backend || true
    fi
    result "up to date at $(git -C "$LIVE_DIR" log -1 --format='%h %s')"
    return 0
  fi
  if [ "$target" = "$(cat "$STATE_DIR/skip-commit" 2>/dev/null)" ]; then
    result "skipping $(short "$target"): it failed before; waiting for a newer commit (live: $(short "$current"))"
    return 0
  fi
  if [ "$target" != "$(cat "$STATE_DIR/staged-ok" 2>/dev/null)" ] ||
    [ "$(git -C "$STAGING_DIR" rev-parse HEAD 2>/dev/null)" != "$target" ]; then
    say "$(stamp) new commit $(git -C "$LIVE_DIR" log -1 --format='%h %s' "$target"): building in $STAGING_DIR"
    if ! build_in_staging "$target"; then
      echo "$target" >"$STATE_DIR/skip-commit"
      result "build of $(short "$target") FAILED (log: $LOG_DIR/build-$(short "$target").log); keeping $(short "$current"), skipping it until a newer commit"
      return 0
    fi
  fi
  if ! wait_until_idle; then
    if is_frozen; then
      result "frozen while waiting; $(short "$target") is built and goes live after npm run live:unfreeze"
    else
      result "$(short "$target") is built, but the app was in use for $((IDLE_GIVE_UP_SECONDS / 60)) min; trying again at the next check"
    fi
    return 0
  fi
  switch_to "$target" "$current"
}

loop() {
  say "$(stamp) updater started (pid $$): $LIVE_REMOTE/$LIVE_BRANCH every ${UPDATE_EVERY_SECONDS}s"
  while :; do
    # A fresh process per check, so an updated updater.sh is used from the next check on.
    bash "$DEPLOY_DIR/updater.sh" --once || say "$(stamp) update check failed (exit $?)"
    sleep "$UPDATE_EVERY_SECONDS"
  done
}

case "${1:-}" in
  --loop) loop ;;
  --once) once ;;
  *) die "usage: updater.sh --loop|--once" ;;
esac
exit $?
