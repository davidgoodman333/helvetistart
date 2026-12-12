# Settings for the live copy on a laptop (deploy/README.md).
#
# Environment variables of the same name win. To change a setting on one
# machine only, put it in deploy/config.local.sh (git-ignored), e.g.
#   : "${LIVE_BRANCH:=some-branch}"
# It is read before this file, which then fills in whatever is still unset.

: "${LIVE_DIR:=$HOME/helvetistart-live}"          # the live clone that serves the site
: "${STAGING_DIR:=$HOME/helvetistart-staging}"    # where the updater builds a new commit first
: "${LIVE_REMOTE:=origin}"                         # the updater follows LIVE_REMOTE/LIVE_BRANCH
: "${LIVE_BRANCH:=main}"
: "${NODE_BIN:=/opt/homebrew/opt/node@22/bin/node}"   # Node 22 (better-sqlite3 needs it)
: "${OLLAMA_BIN:=/opt/homebrew/opt/ollama/bin/ollama}"
: "${TAILSCALE_BIN:=/Applications/Tailscale.app/Contents/MacOS/Tailscale}"
: "${API_PORT:=3001}"
: "${OLLAMA_ADDR:=127.0.0.1:11434}"
: "${UPDATE_EVERY_SECONDS:=120}"           # how often the updater looks for a new commit
: "${IDLE_BEFORE_RESTART_SECONDS:=300}"    # a new version goes live only after this long without use
: "${IDLE_GIVE_UP_SECONDS:=1800}"          # ... and the updater stops waiting after this long (retries later)
: "${BACKUP_EVERY_HOURS:=24}"              # while live, the updater backs the database up this often (and before every update)
: "${BACKUP_KEEP_DAYS:=14}"                # backups older than this are deleted after each new backup
# LIVE_RUN_DIR (logs/, backups/, state/, exports/) defaults to $LIVE_DIR/deploy.

# How Ollama is started (decided for an 18 GB Mac): one conversation at a
# time, at most two models in memory, flash attention, local only. No KV-cache
# quantisation: it is untested with our prompts.
OLLAMA_SETTINGS=(
  OLLAMA_NUM_PARALLEL=1
  OLLAMA_MAX_LOADED_MODELS=2
  OLLAMA_FLASH_ATTENTION=1
  "OLLAMA_HOST=$OLLAMA_ADDR"
)

# The backend's settings on the live machine. The backend reads real
# environment variables and server/.env, if the live copy has one (it has none
# by default, so no BFH chat option). Everything not listed
# keeps its default (server/.env.example).
BACKEND_SETTINGS=(
  SOURCE_REFRESH_HOURS=24  # re-read the sources once a day, when nobody has used the app for 10 minutes
  PLAN_PREWARM=true
)
# config.local.sh may add EXTRA_BACKEND_SETTINGS=(NAME=value ...).
