# Reproducing HelvetiStart with local models

This guide takes a clean Mac to the setup we used for the user test on 9 December 2026. First HelvetiStart runs locally, with its three models in Ollama. Then it goes public through Tailscale Funnel from a laptop. For running it day to day, use the runbook [`deploy/README.md`](../deploy/README.md); this guide links to it instead of repeating it.

Each step is marked:

- **✅ re-run 10 Dec 2026**: re-checked in a fresh clone in a temporary folder while writing this guide.
- **⏸ not re-run**: taken from the 8–9 Dec 2026 setup of the live laptop, and not repeated, because it would touch the live site or the Tailscale account.

## 1. What you'll end up with

- HelvetiStart at `http://localhost:3001`. The backend serves both the app and the API, and talks to Ollama on `127.0.0.1:11434`.
- A knowledge base built from 71 official sources, and plan steps written ahead of time.
- A team password and tester codes in front of the site.
- Optionally, a public `https://helvetistart.<tailnet>.ts.net` address through Tailscale Funnel, with an updater that deploys new commits on `main`.

**Time and disk**, measured on our laptop (see section 2):

| Part | Measured |
|---|---|
| Models (`~/.ollama/models`) | 12 GB on disk: `qwen3:8b` 5.2 GB, `qwen3-vl:8b` 6.2 GB, `bge-m3` 1.2 GB. Download time depends on your connection and wasn't measured. |
| `node_modules` | about 84 MB (root) + 85 MB (`server/`) |
| Database after a full ingest and a test day | 23 MB |
| `npm ci` (both folders) + build + type-check | about 6 s with a warm npm cache (10 Dec) |
| Full ingest | about 10 minutes (8–9 Dec) |
| Writing every plan step ahead of time | 78 steps in 648 s (8–9 Dec) |
| Memory while answering | up to 2 models loaded, about 7.5 GB (8–9 Dec) |

Plan about an hour in total, plus the model downloads.

## 2. Tested environment

This guide was verified at commit `59cbfcf` (`main`, 9 Dec 2026). The versions were read from the laptop on 10 Dec 2026:

| | |
|---|---|
| Mac | MacBook Pro, Apple M3 Pro, 18 GB RAM |
| macOS | 26.6.2 (build 25G83) |
| Homebrew | 7.0.11 |
| Node.js | v22.23.4 at `/opt/homebrew/opt/node@22/bin/node` (Homebrew `node@22`; `deploy/config.sh` uses this path) |
| npm | 10.9.9 |
| git | 2.39.5 (Apple Git-154) |
| Ollama | 0.40.13 (Homebrew) |
| Tailscale | 1.106.4, Mac App Store version |

| Model | Size | Quantisation | Digest |
|---|---|---|---|
| `qwen3:8b` | 8.2B | Q4_K_M | `500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41` |
| `bge-m3:latest` | 567M | F16 | `7907646426070047a77226ac3e684fbbe8410524f7b4a74d02837e43f2146bab` |
| `qwen3-vl:8b` | 8.2B | Q4_K_M | `9cf69da2b16d097f7def535917c4b55a95d6c7ee5700eb69ab86b01b3cfca487` |

Check the digests on your machine:

```bash
curl -s http://127.0.0.1:11434/api/tags
```

**Minimum requirements:**

- a Mac with Apple Silicon;
- 16 GB RAM or more (two 8B models loaded together take about 7.5 GB);
- about 15 GB of free disk.

Other operating systems and Intel Macs are untested.

## 3. Install the prerequisites ⏸ not re-run

1. Install **Homebrew** from [brew.sh](https://brew.sh). If macOS asks for the Xcode Command Line Tools, install them.
2. Install Node 22 and Ollama:
   ```bash
   brew install node@22 ollama
   ```
   `node@22` is keg-only, so put it first on your `PATH` for this project:
   ```bash
   export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
   ```
   The backend's `better-sqlite3` is built for Node 22. `.mise.toml` pins Node 22 too.
3. Install **Tailscale from the Mac App Store**, and only if you want to go public (section 8). We used the App Store version. The Homebrew version is a different variant and wasn't tried with Funnel. `deploy/config.sh` expects `/Applications/Tailscale.app`.
4. **Turn off NordVPN or any other VPN.** NordVPN can stop the Funnel from reaching the laptop (`deploy/README.md`, Troubleshooting).

## 4. Get the code and build ✅ re-run 10 Dec 2026

Clone the repository and move into it:

```bash
git clone https://github.com/davidgoodman333/helvetistart.git
```
```bash
cd helvetistart
```

Install the dependencies in the root and in `server/`:

```bash
npm ci
```
```bash
cd server && npm ci && cd ..
```

Build the app and type-check the backend:

```bash
npm run build
```
```bash
npx tsc --noEmit -p server
```

`npm run build` writes `dist/`, which the backend serves. On 10 Dec this produced the same file names (`index-Be_2Dmyc.js`, `index-hhd3rKcn.css`) as the build on the live laptop.

## 5. Models

### Start Ollama with our settings ✅ re-run 10 Dec 2026

```bash
OLLAMA_NUM_PARALLEL=1 OLLAMA_MAX_LOADED_MODELS=2 OLLAMA_FLASH_ATTENTION=1 OLLAMA_HOST=127.0.0.1:11434 ollama serve
```

These are the settings in `deploy/config.sh`, which `npm run live:start` uses:

| Setting | Why |
|---|---|
| `OLLAMA_NUM_PARALLEL=1` | One conversation at a time. Each extra slot reserves memory for a whole conversation: with 4, `qwen3:8b` needed 11.6 GB instead of 6.6 GB and pushed the laptop into swap (`server/.env.example`). |
| `OLLAMA_MAX_LOADED_MODELS=2` | At most two models in memory, for example the writing model and the embedding model. The vision model replaces one of them when a document is read. |
| `OLLAMA_FLASH_ATTENTION=1` | Uses less memory for the same work. |
| `OLLAMA_HOST=127.0.0.1:11434` | Only this machine can reach Ollama. The public site reaches the backend, never Ollama directly. |
| No KV-cache quantisation | Not tested with our prompts. Leave `OLLAMA_KV_CACHE_TYPE` unset. |

**Measured (8–9 Dec, M3 Pro with 18 GB):** at most 2 models loaded, about 7.5 GB, with 18–70% of memory free during the acceptance tests.

### Pull the models ⏸ not re-run

The models were already on the laptop on 10 Dec. Pull them in a second terminal:

```bash
ollama pull qwen3:8b
```
```bash
ollama pull bge-m3
```
```bash
ollama pull qwen3-vl:8b
```

Compare the digests with the table in section 2.

## 6. First run, local only

### Start the backend

Run this from `server/`, with the environment the live laptop uses. The backend also reads `server/.env` if there is one (git-ignored; a variable set in the shell wins). The live copy has none, so it runs on the local models only: chat option B, BFH's model, needs `BFH_API_KEY` there (`server/.env.example`).

```bash
cd server && SOURCE_REFRESH_HOURS=24 PLAN_PREWARM=true npm start
```

It prints `HelvetiStart backend running at http://localhost:3001`. Check it:

```bash
curl -s http://localhost:3001/api/health
```

This should answer `{"ok":true,"ai":true,…}`. `ai` is `false` until Ollama answers.

✅ re-run 10 Dec 2026 on port 3101 (`API_PORT=3101`, with `PLAN_PREWARM=false`, so it wouldn't load the model while other work was going on).

### First ingest, before any password and while nothing is public

```bash
curl -s -X POST http://localhost:3001/api/ingest
```

This fetches the 71 sources, splits and embeds them, extracts the key facts, and then writes every plan step ahead of time (`PLAN_PREWARM=true`). Check the result:

```bash
curl -s http://localhost:3001/api/kb/status
```

`ready` should be `true` and `chunks` should be in the thousands. Our full ingest on 9 Dec reported 71 sources and 1,671 passages.

- ⏸ **Full ingest: not re-run.** Taken from 8–9 Dec: about 10 minutes, then 78 plan steps written in 648 s.
- ✅ **Partial ingest: re-run 10 Dec 2026.** `{"only": ["coordinator-practical", "bern-city-moving", "bfh-housing"]}` gave 3 sources and 19 passages in 2.5 s, and `ready: true`. A partial ingest leaves key facts and plan steps alone, so use the full one for a real setup:

```bash
curl -s -X POST -H 'Content-Type: application/json' -d '{"only":["coordinator-practical","bern-city-moving","bfh-housing"]}' http://localhost:3001/api/ingest
```

### Approve the key facts ⏸ not re-run

```bash
cd server && npm run facts
```

This lists every extracted fact with its quote and source. For each one, check:

- that the value is really in the quote;
- that the quote answers the question;
- that the source is an authority's page rather than a summary of one.

Then approve or reject:

```bash
npm run facts -- approve <id> <id>
```
```bash
npm run facts -- reject <id>
```

Only approved facts reach students. If the backend is running, restart it afterwards so that stored plan steps are rewritten. On 8–9 Dec we approved 11 facts after reviewing them.

### Open the app ✅ re-run 10 Dec 2026

Open `http://localhost:3001`. You should see "Let's build your path." Go through onboarding, and the plan appears with its steps at once.

## 7. Lock it ✅ re-run 10 Dec 2026

Write the team password into `server/site_password.txt` (git-ignored, one line), then restart the backend. Never commit this file.

Add one tester code per group. The last letter is the group: W = EU West, E = EU East, N = Non-EU.

```bash
cd server && npm run usertest -- codes add S0W S0E S0N
```

The codes go into `server/tester_codes.txt` (git-ignored) and work at once, without a restart.

How the gate behaves (re-checked 10 Dec on the temporary copy):

| Request | Result |
|---|---|
| Any page or API call without the password | `401`; the app shows the password page at `/__gate` |
| Wrong password | `401` |
| Right password | `303`, plus a cookie for 7 days (`HELVETISTART_GATE_DAYS`); the API then answers `200` |
| Tester code | `303`; the session says `tester: {id: "T01", …}` |
| Tester calls `POST /api/ingest` | `403` |
| 10 wrong tries from one address | That address waits 1 minute (`server/src/site_gate.ts`) |

More in [`server/README-user-test.md`](../server/README-user-test.md).

## 8. Go public with Tailscale Funnel ⏸ not re-run

None of this section was repeated on 10 Dec, because it would have changed the live site or the Tailscale account.

### First time only

1. Open Tailscale and log in. Your tailnet gets a name like `<tailnet>.ts.net`.
2. In the Tailscale admin console, rename this machine to `helvetistart`. The machine name becomes the first part of the URL: `https://helvetistart.<tailnet>.ts.net`.
3. The first `tailscale funnel` command prints a link to enable Funnel for the tailnet. Open it as the tailnet owner and approve. A brand-new URL can take a minute to appear in DNS.

Funnel is a Tailscale beta feature. It publishes `https://…ts.net` → `http://127.0.0.1:3001`.

### The live copy and the `live:*` scripts

The live site runs from a **separate clone**, so development never touches what testers see.

1. Clone the repository into the live folder:
   ```bash
   git clone https://github.com/davidgoodman333/helvetistart.git ~/helvetistart-live
   ```
2. In that clone, repeat section 4 (`npm ci` in both folders, `npm run build`), then section 7 (password and codes).
3. Run the first ingest (section 6) **before** going public.

Then, from the project root of the live clone:

```bash
npm run live:start
```

This starts:

- Ollama, with the settings from section 5;
- the backend;
- the Funnel, but only if `server/site_password.txt` exists;
- `caffeinate`, so the Mac doesn't sleep while plugged in;
- the updater.

It prints the URL and a status. Then:

| Command | What it does |
|---|---|
| `npm run live:status` | Backend, models, memory, Funnel, deployed commit, freeze, last update |
| `npm run live:freeze` / `live:unfreeze` | Pause or resume updates, for example during interviews |
| `npm run live:stop` | Funnel off, everything stopped, database backed up. Closing the lid is not enough, because the Funnel setting stays on. |

**How the updater decides to deploy:**

1. It checks `origin/main` every 2 minutes.
2. It checks a new commit in `~/helvetistart-staging` first with `npm run check` (the build, both type-checks and the tests), with `npm ci` only when a lockfile changed.
3. It switches only if that passes, and only after nobody has used the app for 5 minutes.
4. It rolls back if `/api/health` fails after the switch.

Details are in [`deploy/README.md`](../deploy/README.md#updates).

**Test from a phone on mobile data,** not on the laptop's Wi-Fi. The password page should appear; then try a tester code.

## 9. Verify it works

This mirrors our acceptance tests of 8–9 Dec 2026, run on the live laptop.

| Check | Expected | Re-run 10 Dec? |
|---|---|---|
| Public URL on a phone on mobile data | The password page; after the code, the app | ⏸ |
| Gate: no password, wrong password, right password | `401`, `401`, `303` then `200` | ✅ |
| Tester code; tester calls a team tool | Participant `T01`; `403` | ✅ |
| 10 wrong tries | That address waits 1 minute; other addresses aren't affected | ⏸ |
| Two student accounts | Each sees only its own plan, chat and documents (another user's id answers `401`) | ⏸ |
| Plan with nothing stored | Steps appear at once, then fill in one by one (22 steps in 207 s on 8–9 Dec) | ⏸ |
| Plan section tabs | *In Switzerland · At BFH · All steps* for **Exchange semester** and **Double degree**; none for **Bachelor's degree**, which has no BFH steps | ✅ (dev instance) |
| Chat | An answer with numbered sources | ⏸ |
| Document reader | A sample PNG explained (59 s on 8–9 Dec) | ⏸ |
| Feedback questionnaire | Sent; shows up in `npm run usertest -- summary` | ⏸ |
| `live:stop`, then `live:start` | Accounts, plans and answers still there | ⏸ |

## 10. Reset and results ⏸ not re-run here

These were used on the live laptop on 8–9 Dec.

Export the results:

```bash
npm run live:usertest -- export results.csv
```

The file lands in `server/` of the live clone. `-- participants` and `-- summary` print to the terminal.

Reset for a clean user test:

```bash
npm run live:reset
```

It does this in order:

1. exports the results to `deploy/exports/`;
2. backs up the database;
3. asks you to type `RESET`;
4. deletes users, profiles, chats, documents, progress, testers and answers.

The knowledge base, key facts and stored plan steps stay. Participant numbers continue (T05 after T04).

## 11. What won't be exactly the same

- **Official sources change.** A fresh ingest reads today's pages, so passages, extracted facts and plan text can differ from ours.
- **Model output varies.** Plan steps are written at temperature 0 and stored, so they are stable for a given knowledge base. Chat answers use 0.1, and other calls default to 0.2 (`server/src/llm.ts`). Different Ollama versions or model digests can change the wording.
- **Key facts need a person.** Until you approve them, plans and chat don't use them.
- **Tailscale Funnel is in beta.** The approval flow, DNS delay and behaviour may change.
- **Speed depends on the hardware.** Our times are from an M3 Pro with 18 GB; `docs/AI-WORKFLOW.md` has older times from an M5 with 16 GB.

## 12. Troubleshooting

Start with [the runbook's troubleshooting section](../deploy/README.md#troubleshooting): VPN, sleep, Funnel URL, memory, lockouts, skipped updates, port in use. Problems specific to a first setup:

- **`better-sqlite3` fails to load** ("was compiled against a different Node.js version"): you ran `npm ci` with another Node version. Put `node@22` first on your `PATH`, then delete `server/node_modules` and run `npm ci` again.
- **`/api/health` says `"ai": false`:** Ollama isn't running or listens elsewhere. Check `curl http://127.0.0.1:11434/api/version`, and set `OLLAMA_URL` if needed.
- **`kb/status` says `ready: false`:** no ingest yet. Run section 6. After changing `EMBED_MODEL`, ingest again.
- **The Funnel stays off after `live:start`:** there is no `server/site_password.txt`. The script refuses to go public without a gate.
- **Port 3001 is in use:** another backend is running (for example `npm run dev` in `server/`). Stop it, or use `API_PORT`.

## 13. Optional: BFH's model in the chat ✅ re-run 11 Dec 2026

Everything above stays as it is. This adds a second choice in the chat: **A**, the local model (the default), or **B**, a larger model on BFH's inference service. Plans, documents and search still run in Ollama.

**B is not yet safe for personal data.** With B, the question, the last few messages, the profile (without the name) and the passages, also from attached documents, go to BFH. AHV numbers are removed first.

1. Get a key at [access.mlmp.ti.bfh.ch](https://access.mlmp.ti.bfh.ch) with your Switch edu-ID. It is shown once and expires after 90 days.
2. Put it in `server/.env` (git-ignored; never commit it). For the live copy: `~/helvetistart-live/server/.env`.
   ```bash
   BFH_API_KEY=<your key>
   ```
3. Restart the backend (live copy: `npm run live:restart`).

Other BFH settings are optional; see `server/.env.example`.

| Check | Expected |
|---|---|
| The chat | An A / B model button at the top |
| A question with B | An answer with numbered sources |
| *How HelvetiStart works* | Option B names the model (`qwen3.8-27b`) |

✅ re-run 11 Dec 2026 on port 3199, with an existing key: option B answered with numbered sources from `qwen3.8-27b`. ⏸ Not re-run on the live copy.

- **Not pinned.** BFH can update its models; there is no digest to check as for Ollama.
- **Limits per key:** 2 requests at a time, 60 a minute. The backend waits and retries.
- **"BFH's AI service isn't reachable right now":** the key is wrong or has expired. Get a new one and restart.
