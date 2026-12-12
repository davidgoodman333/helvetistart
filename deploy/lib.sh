# Shared helpers for deploy/*.sh. Plain bash 3.2 (the macOS default).
# shellcheck shell=bash

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# This machine's settings first, then the defaults for whatever they leave unset.
if [ -f "$DEPLOY_DIR/config.local.sh" ]; then
  # shellcheck disable=SC1091
  source "$DEPLOY_DIR/config.local.sh"
fi
# shellcheck source=config.sh
source "$DEPLOY_DIR/config.sh"

: "${LIVE_RUN_DIR:=$LIVE_DIR/deploy}"
LOG_DIR="$LIVE_RUN_DIR/logs"
BACKUP_DIR="$LIVE_RUN_DIR/backups"
STATE_DIR="$LIVE_RUN_DIR/state"
EXPORT_DIR="$LIVE_RUN_DIR/exports"
SERVER_DIR="$LIVE_DIR/server"
DB_FILE="$SERVER_DIR/data/app.db"
STATUS_FILE="$STATE_DIR/backend-status.json"
API="http://127.0.0.1:$API_PORT"
OLLAMA_API="http://$OLLAMA_ADDR"
NODE_DIR="$(dirname "$NODE_BIN")"
export GIT_LFS_SKIP_SMUDGE=1 # the repo keeps images in Git LFS; the app doesn't need them

# Commands to run when the script exits (one EXIT trap for all helpers).
CLEANUP=":"
add_cleanup() { CLEANUP="$1; $CLEANUP"; }
trap 'eval "$CLEANUP"' EXIT

say() { printf '%s\n' "$*"; }
warn() { printf 'WARNING: %s\n' "$*" >&2; }
die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}
stamp() { date '+%Y-%m-%d %H:%M:%S'; }
short() { printf '%s' "${1:0:7}"; }

ensure_dirs() {
  mkdir -p "$LOG_DIR" "$BACKUP_DIR" "$STATE_DIR" "$EXPORT_DIR"
  chmod 700 "$LOG_DIR" "$BACKUP_DIR" "$EXPORT_DIR"
  # Until deploy/.gitignore is on main, keep the run folders out of git in the live clone.
  local exclude="$LIVE_DIR/.git/info/exclude"
  case "$LIVE_RUN_DIR/" in
    "$LIVE_DIR"/*)
      local rel="${LIVE_RUN_DIR#"$LIVE_DIR"/}"
      if [ -f "$exclude" ] && ! grep -qx "/$rel/logs/" "$exclude"; then
        printf '/%s/logs/\n/%s/backups/\n/%s/state/\n/%s/exports/\n' "$rel" "$rel" "$rel" "$rel" >>"$exclude"
      fi
      ;;
  esac
}

check_tools() {
  [ -x "$NODE_BIN" ] || die "Node 22 not found at $NODE_BIN (brew install node@22, or set NODE_BIN)."
  [ -d "$LIVE_DIR/.git" ] || die "No live clone at $LIVE_DIR (see deploy/README.md, or set LIVE_DIR)."
}

# --- Processes started by these scripts (pid files in state/) ---------------------

# Prints the pid and succeeds if the process recorded in state/<name>.pid is alive.
alive() {
  local file="$STATE_DIR/$1.pid" pid
  [ -f "$file" ] || return 1
  pid="$(cat "$file")"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || return 1
  printf '%s' "$pid"
}

# Stops the process in state/<name>.pid (TERM, then KILL after <seconds>).
stop_pid() {
  local name="$1" seconds="${2:-15}" pid i
  if pid="$(alive "$name")"; then
    kill -TERM "$pid" 2>/dev/null || true
    for ((i = 0; i < seconds * 4; i++)); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.25
    done
    if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid" 2>/dev/null || true; fi
    say "Stopped $name (pid $pid)."
  fi
  rm -f "$STATE_DIR/$name.pid"
}

# --- Ollama ---------------------------------------------------------------------------

ollama_up() { curl -sf -m 3 "$OLLAMA_API/api/version" >/dev/null 2>&1; }

start_ollama() {
  local pid i
  if pid="$(alive ollama)"; then
    say "Ollama is running (pid $pid)."
    return 0
  fi
  if ollama_up; then
    warn "An Ollama that these scripts didn't start is answering on $OLLAMA_ADDR; using it. Its settings may differ from deploy/config.sh (check: npm run live:status)."
    return 0
  fi
  if pgrep -qx ollama || pgrep -qf 'Ollama.app' || pgrep -qx Ollama; then
    warn "Another Ollama is running (the Ollama app, or brew services?): $(pgrep -lf -i ollama | head -3 | tr '\n' ' ')"
  fi
  [ -x "$OLLAMA_BIN" ] || die "Ollama not found at $OLLAMA_BIN (brew install ollama)."
  # env -u: never inherit KV-cache quantisation from the shell.
  nohup env -u OLLAMA_KV_CACHE_TYPE "${OLLAMA_SETTINGS[@]}" "$OLLAMA_BIN" serve >>"$LOG_DIR/ollama.log" 2>&1 &
  echo $! >"$STATE_DIR/ollama.pid"
  for ((i = 0; i < 60; i++)); do
    if ollama_up; then
      say "Ollama started (pid $(cat "$STATE_DIR/ollama.pid")): ${OLLAMA_SETTINGS[*]}"
      return 0
    fi
    alive ollama >/dev/null || break
    sleep 0.5
  done
  tail -20 "$LOG_DIR/ollama.log" >&2 || true
  die "Ollama didn't start (log: $LOG_DIR/ollama.log)."
}

# The OLLAMA_* settings of the running server, read from its environment.
ollama_settings() {
  local pid
  pid="$(pgrep -x ollama | head -1 || true)"
  [ -n "$pid" ] || return 0
  ps eww -o command= -p "$pid" 2>/dev/null | tr ' ' '\n' | grep '^OLLAMA_' | tr '\n' ' ' || true
}

# --- Backend ----------------------------------------------------------------------------

# Answers HTTP at all (the gate's 401 counts: the server is up).
backend_answers() {
  local code
  code="$(curl -s -m 5 -o /dev/null -w '%{http_code}' "$API/api/health" || true)"
  [ "$code" = "200" ] || [ "$code" = "401" ]
}

start_backend() {
  local pid i
  if pid="$(alive backend)"; then
    say "Backend is running (pid $pid)."
    return 0
  fi
  if lsof -nP -iTCP:"$API_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
    die "Port $API_PORT is already used by: $(lsof -nP -iTCP:"$API_PORT" -sTCP:LISTEN | tail -n +2 | awk '{print $1" pid "$2}' | head -1). Stop it first."
  fi
  [ -f "$LIVE_DIR/dist/index.html" ] || warn "$LIVE_DIR/dist is missing: the site would have no pages (npm run build in $LIVE_DIR)."
  # A fresh backend.log for every start; the earlier one is kept as
  # backend-<time>.log and deleted with the old backups (prune_backups).
  if [ -s "$LOG_DIR/backend.log" ]; then mv "$LOG_DIR/backend.log" "$LOG_DIR/backend-$(date '+%Y%m%d-%H%M%S').log"; fi
  (
    cd "$SERVER_DIR"
    # One node process (tsx as a loader), Node 22, the decided settings.
    nohup env "${BACKEND_SETTINGS[@]}" ${EXTRA_BACKEND_SETTINGS[@]+"${EXTRA_BACKEND_SETTINGS[@]}"} \
      API_PORT="$API_PORT" LIVE_STATUS_FILE="$STATUS_FILE" PATH="$NODE_DIR:$PATH" \
      "$NODE_BIN" --import tsx src/index.ts >>"$LOG_DIR/backend.log" 2>&1 &
    echo $! >"$STATE_DIR/backend.pid"
  )
  printf '\n%s --- backend started at %s (pid %s)\n' "$(stamp)" "$(git -C "$LIVE_DIR" rev-parse --short HEAD)" \
    "$(cat "$STATE_DIR/backend.pid")" >>"$LOG_DIR/backend.log"
  for ((i = 0; i < 120; i++)); do
    if backend_answers; then
      say "Backend started (pid $(cat "$STATE_DIR/backend.pid")) on $API."
      return 0
    fi
    alive backend >/dev/null || break
    sleep 0.5
  done
  tail -20 "$LOG_DIR/backend.log" >&2 || true
  warn "The backend didn't answer on $API (log: $LOG_DIR/backend.log)."
  return 1
}

stop_backend() { stop_pid backend 15; }

# --- Talking to the API on this machine ---------------------------------------------
# With the developer password on, every request needs the gate cookie. The
# scripts log in like a browser would, on 127.0.0.1, with the password from
# server/site_password.txt (read here, never printed or passed as an argument).
# Nothing new becomes reachable from outside.

COOKIE_JAR=""
gate_login() {
  [ -n "$COOKIE_JAR" ] && return 0
  COOKIE_JAR="$(mktemp "$STATE_DIR/cookies.XXXXXX")"
  chmod 600 "$COOKIE_JAR"
  add_cleanup "rm -f $(printf '%q' "$COOKIE_JAR")"
  local file="$SERVER_DIR/site_password.txt" password
  [ -s "$file" ] || return 0 # no gate
  password="$(tr -d '\r\n' <"$file")"
  printf 'next=%%2F&password=%s' "$(printf '%s' "$password" | "$NODE_BIN" -e \
    'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(encodeURIComponent(s)))')" |
    curl -s -m 15 -o /dev/null -c "$COOKIE_JAR" --data-binary @- \
      -H 'Content-Type: application/x-www-form-urlencoded' "$API/__gate"
  grep -q helvetistart_gate "$COOKIE_JAR" || warn "Couldn't log in to the gate with server/site_password.txt (locked after wrong tries? restart: npm run live:restart)."
}

# api METHOD PATH [JSON]: prints the body; fails on HTTP errors.
api() {
  gate_login
  local method="$1" path="$2" body="${3:-}"
  if [ -n "$body" ]; then
    curl -sS --fail-with-body -X "$method" -b "$COOKIE_JAR" -H 'Content-Type: application/json' -d "$body" "$API$path"
  else
    curl -sS --fail-with-body -m 10 -X "$method" -b "$COOKIE_JAR" "$API$path"
  fi
}

# Healthy = /api/health says ok (and the model answers, if require_ai).
backend_healthy() {
  local body
  body="$(api GET /api/health 2>/dev/null)" || return 1
  case "$body" in *'"ok":true'*) ;; *) return 1 ;; esac
  if [ "${1:-}" = "require_ai" ]; then case "$body" in *'"ai":true'*) ;; *) return 1 ;; esac; fi
}

# Seconds since anyone used the app, from the backend's status file; -1 if unknown.
idle_seconds() {
  [ -f "$STATUS_FILE" ] || {
    echo -1
    return
  }
  "$NODE_BIN" -e '
    const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const age = (Date.now() - Date.parse(s.writtenAt)) / 1000;
    // stale (backend down or hung): unknown; a refresh running counts as busy
    console.log(age > 60 ? -1 : s.refreshing ? 0 : Math.floor(s.idleMs / 1000));
  ' "$STATUS_FILE" 2>/dev/null || echo -1
}

# --- Tailscale and the network --------------------------------------------------------

ts() { "$TAILSCALE_BIN" "$@"; }

public_url() {
  ts status --json 2>/dev/null | "$NODE_BIN" -e '
    let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>{
      try { const n = JSON.parse(s).Self.DNSName.replace(/\.$/, ""); if (n) console.log("https://" + n); } catch {}
    })' || true
}

tailscale_state() {
  ts status --json 2>/dev/null | "$NODE_BIN" -e '
    let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>{ try { console.log(JSON.parse(s).BackendState) } catch { console.log("unknown") } })' ||
    echo unknown
}

# (Output is captured before matching: with pipefail, "cmd | grep -q" can fail
# when grep stops reading early.)

# NordVPN connected? (its VPN service, or a NordLynx/OpenVPN-style tunnel address)
nordvpn_connected() {
  local services tunnels
  services="$(scutil --nc list 2>/dev/null || true)"
  printf '%s\n' "$services" | grep -i nord | grep '(Connected)' >/dev/null && return 0
  tunnels="$(ifconfig 2>/dev/null | awk '/^[a-z]/{i=$1} /inet /{print i, $2}' || true)"
  printf '%s\n' "$tunnels" | grep '^utun' | grep -E ' 10\.(5|7|8)\.' >/dev/null
}

funnel_is_on() {
  local out
  out="$(ts funnel status 2>&1 || true)"
  case "$out" in *"Funnel on"*) return 0 ;; *) return 1 ;; esac
}

check_network() {
  local state
  if nordvpn_connected; then
    warn "NordVPN looks connected. It can break Tailscale Funnel: disconnect it while the site is live."
  fi
  state="$(tailscale_state)"
  if [ "$state" != "Running" ]; then
    warn "Tailscale isn't running/logged in (state: $state). Open the Tailscale app and log in."
  fi
}

# --- Freeze and the updater's last result ------------------------------------------------

is_frozen() { [ -f "$STATE_DIR/frozen" ]; }

# --- Dependencies ---------------------------------------------------------------------------
# npm ci only when package-lock.json changed since the last install there.

lock_hash() { shasum "$1/package-lock.json" 2>/dev/null | cut -c1-40; }

deps_current() { [ -d "$1/node_modules" ] && [ "$(cat "$1/node_modules/.deploy-lock-hash" 2>/dev/null)" = "$(lock_hash "$1")" ]; }

# Records that node_modules in <dir> matches its lockfile (after a manual npm ci).
mark_deps() { [ -d "$1/node_modules" ] && lock_hash "$1" >"$1/node_modules/.deploy-lock-hash"; }

ensure_deps() {
  local dir="$1"
  deps_current "$dir" && return 0
  say "npm ci in $dir"
  (cd "$dir" && PATH="$NODE_DIR:$PATH" npm ci --no-audit --no-fund) && mark_deps "$dir"
}

# Backs up the database with SQLite's backup API (consistent while it runs).
backup_db() {
  local label="${1:-backup}" dest
  [ -f "$DB_FILE" ] || {
    warn "No database at $DB_FILE yet."
    return 0
  }
  dest="$BACKUP_DIR/app-$(date '+%Y%m%d-%H%M%S')-$label.db"
  if ! sqlite3 "$DB_FILE" ".backup '$dest'"; then
    warn "The backup to $dest failed."
    return 1
  fi
  sqlite3 "$dest" 'PRAGMA journal_mode = DELETE;' >/dev/null # one self-contained file
  rm -f "$dest-shm" "$dest-wal"                                # (closed, so these are empty leftovers)
  chmod 600 "$dest"
  if [ "$(sqlite3 "$dest" 'PRAGMA integrity_check;')" != "ok" ]; then
    warn "The backup $dest failed its integrity check."
    return 1
  fi
  say "Database backed up: $dest ($(du -h "$dest" | cut -f1))"
  prune_backups
}

# Deletes backups older than BACKUP_KEEP_DAYS (they hold students' personal
# data, including deleted accounts), and log files from earlier runs as old.
# Runs only after a new backup succeeded, so the newest backup always stays.
prune_backups() {
  local old
  find "$LOG_DIR" -maxdepth 1 -type f \( -name 'backend-*.log' -o -name 'build-*.log' -o -name 'refresh-*.json' \
    -o -name 'reingest-*.json' \) -mmin +$((BACKUP_KEEP_DAYS * 1440)) -exec rm -f {} +
  old="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'app-*.db' -mmin +$((BACKUP_KEEP_DAYS * 1440)))"
  [ -n "$old" ] || return 0
  printf '%s\n' "$old" | while IFS= read -r file; do rm -f "$file"; done
  say "Deleted $(printf '%s\n' "$old" | wc -l | tr -d ' ') backup(s) older than $BACKUP_KEEP_DAYS days."
}

# A backup when the newest one is older than BACKUP_EVERY_HOURS (or there is none).
backup_if_due() {
  local recent
  recent="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'app-*.db' -mmin -$((BACKUP_EVERY_HOURS * 60)))"
  [ -z "$recent" ] || return 0
  backup_db daily
}
