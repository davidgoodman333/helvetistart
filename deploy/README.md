# Running HelvetiStart live from a laptop

The site runs on one MacBook: Ollama (local models), the backend on port 3001 (it also serves the built app), and **Tailscale Funnel**, which publishes `https://helvetistart.<tailnet>.ts.net` → `http://127.0.0.1:3001`. The live copy is a separate clone, `~/helvetistart-live`, that follows `origin/main`. Run the commands below from the project root, in the live copy or in a dev clone (they act on `~/helvetistart-live`; see `deploy/config.sh` to change paths or settings, or `deploy/config.local.sh` for this machine only).

## Before the interviews (about an hour ahead)

1. Plug in the charger, keep the lid open, **disconnect NordVPN**.
2. `npm run live:start`: starts Ollama, the backend, the Funnel, `caffeinate` and the updater, then prints the URL and a status.
3. Open the URL on a phone **on mobile data**: the password page should appear; try a tester code.
4. `npm run live:freeze`: no updates during the interviews.
5. Check anytime: `npm run live:status` (backend, models in memory, Funnel, deployed commit, freeze, last update).

Testers get a **tester code** (never the team password). Codes: `npm run live:usertest -- codes add S0W S0E S0N` / `codes list`. Results: `npm run live:usertest -- participants`, `-- summary`, `-- export results.csv`.

## After

`npm run live:unfreeze`, then `npm run live:stop` (Funnel off, everything stopped, database backed up).

## Refreshing the sources and approving key facts

`npm run live:refresh` re-reads every source and re-extracts the key facts (about 10 minutes; the app stays usable). Then `npm run live:facts` lists the facts with their quotes, and `npm run live:facts -- approve <id> …` (or `reject`) decides them; then `npm run live:restart`, so the backend rewrites the affected plan steps. The backend also re-reads the sources by itself once a day, when nobody has used the app for 10 minutes (`SOURCE_REFRESH_HOURS=24`).

## Reset (a clean user test)

`npm run live:reset` exports the results (CSV, participants, summary) to `deploy/exports/`, backs up the database, asks you to type `RESET`, then deletes users, profiles, chats, documents, progress, testers and questionnaire answers. Knowledge base, key facts and stored plan steps stay. `npm run live:reset -- --keep-results` keeps testers and answers. Participant numbers continue (T07, T08, …).

## Restoring a backup

`npm run live:restore` lists the backups (newest first, with how many users, chat messages and documents each holds). `npm run live:restore -- <name>` checks that backup, backs up the current database first (`before-restore`, so a restore can be undone the same way), asks you to type `RESTORE`, then stops the backend, puts the backup in place and starts the backend again. Everything written since the backup was made is lost. An older backup's structure is brought up to date when the backend starts (`server/src/migrations.ts`). Tested in December 2026 with the live backup of 11 December, in a copy outside the live folder.

## Updates

While live, the updater checks `origin/main` every 2 minutes. A new commit is checked in `~/helvetistart-staging` first with `npm run check`: the build, the type-check of both parts and the tests, the same as GitHub's check (`npm ci` only if a lockfile changed). It goes live only if that passes, and only after nobody has used the app for 5 minutes (it gives up after 30 and tries again later). The database is backed up first (no backup, no update): a new version may change the database's structure when it starts (`server/src/migrations.ts`). If `/api/health` fails after the switch, it rolls back the code; the rollback doesn't undo a database change, which is why migrations only add things. Changed files in `server/knowledge/` are re-ingested; a changed `sources.ts` logs that a manual refresh is recommended. One check by hand: `npm run live:update`. `server/data/`, `site_password.txt` and `tester_codes.txt` are never touched.

## Where things are

| | |
|---|---|
| Logs | `~/helvetistart-live/deploy/logs/`: `backend.log`, `ollama.log`, `updater.log`, `build-<commit>.log`, `refresh-*.json` |
| Backups | `~/helvetistart-live/deploy/backups/`: automatic once a day while live and before every update; `npm run live:backup` and `live:stop` make one too. Backups older than 14 days are deleted (`BACKUP_KEEP_DAYS` in `deploy/config.sh`), so a deleted account is gone from them within 14 days. |
| Exports | `~/helvetistart-live/deploy/exports/` |
| Freeze flag, pids, last update | `~/helvetistart-live/deploy/state/` |

All four are git-ignored. Never commit `server/site_password.txt`, `server/tester_codes.txt`, `.env` files, `server/data/`, logs or backups.

## Troubleshooting

- **NordVPN**: it can stop the Funnel from reaching the laptop. `live:status` warns when it looks connected; disconnect it in the NordVPN app.
- **Sleep, lid closed**: `caffeinate` keeps the Mac awake only while plugged in and with the lid open. If it slept, the site was down; `npm run live:status`, and `npm run live:start` again if anything stopped.
- **Funnel URL doesn't open**: `npm run live:status` (Funnel ON? Tailscale Running?). Right after `live:start` the URL can take about 15 seconds to answer. The very first time, Tailscale prints an approval link: open it as the tailnet owner. A brand-new URL can take a minute to appear in DNS.
- **Ollama memory / slow laptop**: `live:status` shows the loaded models and free memory. Ollama runs with one request at a time and at most two models. `npm run live:stop` and `live:start` reload everything.
- **"Too many wrong passwords"**: ten wrong tries from one internet address make that address wait a minute. Testers on the same Wi-Fi share one address. `npm run live:restart` clears the lock (a few seconds of downtime).
- **The updater skipped a commit**: `live:status` shows "build … FAILED" or "failed its health check" and the log file to read. The live site keeps the last good version; the next commit on `main` is tried automatically.
- **Port 3001 in use**: something else runs on it (an old backend, `npm run dev` in `server/`); stop it, then `live:start`.
