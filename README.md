# HelvetiStart

HelvetiStart helps incoming **exchange and double-degree students at BFH Business School** move to Bern. Moving to Switzerland means visa and permit rules, registering with the city, compulsory health insurance and BFH's own procedures. The information is spread over many official websites, often only in German. HelvetiStart asks a few questions and builds a personal, ordered plan from official sources.

It has five parts:

- **Personal plan**, in two sections: *In Switzerland* (permit, registration, insurance, money, housing) and *At BFH* (IS-Academia, Learning Agreement, Welcome Days, exams). It shows the deadlines worked out from your arrival date.
- **Chat assistant** that answers from the official sources and shows which ones it used. The student chooses who answers: A, the local model (the default), or B, BFH's model, when the server has a key for it.
- **Document reader**: upload a letter, form or photo (PDF, PNG, JPG, TXT, MD or CSV) and get a plain-English explanation.
- **Accounts**, so a student can come back to their plan.
- **User-test mode**: a gate password for the team, entrance codes for testers, and a feedback questionnaire.

The AI runs **locally** through [Ollama](https://ollama.com): the plan, the document reader, the search and chat option A send nothing to an outside AI service. Only chat option B does: with B, the question, the last few messages, the onboarding answers without the first name (citizenship, age, studies, arrival date…) and the passages it is answered from go to BFH's inference service (see [Access and privacy](#access-and-privacy)).

> Built for the course *AI Applications in Industry* at BFH, December 2026.

## Contents

- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Quick start (development)](#quick-start-development)
- [Scripts](#scripts)
- [Configuration](#configuration)
- [Access and privacy](#access-and-privacy)
- [Evaluation](#evaluation)
- [Deployment](#deployment)
- [Known limitations](#known-limitations)
- [Team and course](#team-and-course)

## How it works

```mermaid
flowchart LR
    student["Student browser"] -->|HTTPS| funnel["Tailscale Funnel<br/>(live setup only)"]
    funnel --> backend
    student -.->|"development: Vite proxies /api and /__gate"| backend
    subgraph laptop["One Mac"]
        backend["Express backend :3001<br/>API + serves dist/"]
        db[("SQLite<br/>server/data/app.db")]
        ollama["Ollama<br/>qwen3:8b · bge-m3 · qwen3-vl:8b"]
        backend <--> db
        backend <--> ollama
    end
    sources["Official sources<br/>(SEM, Canton and City of Bern,<br/>BAG, BFH) + server/knowledge/"] -->|ingest: fetch, split, embed| backend
    backend -.->|"chat option B only"| bfh["BFH inference service<br/>(optional, needs a key)"]
```

- The **frontend** is a React app (`src/`). In development it runs on Vite. Once built, the backend serves it from `dist/`, so the whole site is one port.
- The **backend** (`server/src/`) is Express with SQLite through `better-sqlite3`. It holds the accounts, profiles, plans, chats, documents, the knowledge base and the user-test answers.
- **Ollama** runs three models:

  | Model | Used for |
  |---|---|
  | `qwen3:8b` | Writes the plan steps and the chat answers |
  | `bge-m3` | Embeds the sources and questions for search (multilingual, so English questions match German pages) |
  | `qwen3-vl:8b` | Reads uploaded documents and scanned pages |

- **Ingest** reads the 71 sources listed in `server/src/sources.ts`: web pages plus local notes in `server/knowledge/`. It splits them into passages, embeds them, and extracts *key facts* (figures such as work hours and deadlines). A person must approve those facts before the app uses them.

### The AI design in brief

1. **Rules decide the steps.** Ordinary code (`server/src/plan-rules.ts`) decides which steps a student gets, in what order, with which form and why. The model never chooses steps.
2. **Tools fetch the evidence.** Search, approved key facts, date arithmetic and a hand-checked forms list (`server/src/tools.ts`). The chat may call these tools for at most two rounds per question.
3. **The model only writes.** It explains each step in plain English from the evidence it is given, one step per call.
4. **Code checks the output.** It deletes numbers, deadlines and documents the evidence doesn't contain, and inserts approved facts (`server/src/grounding.ts`, `server/src/facts.ts`).

[`docs/AI-WORKFLOW.md`](docs/AI-WORKFLOW.md) explains why it was built this way, what was changed and how it was measured.

## Tech stack

| Part | Technology (version range from `package.json`) |
|---|---|
| Frontend | React `^19.0.0`, TypeScript `^5.7.0`, Vite `^8.0.5`, Tailwind CSS `^4.0.0` (`@tailwindcss/vite`), oxfmt for formatting |
| Backend | Node.js 22 (`.mise.toml`), Express `^4.21.2`, better-sqlite3 `^11.8.1`, tsx `^4.19.2`, unpdf `^1.9.1` and `@napi-rs/canvas` `^1.1.0` (PDF text and page images), cors `^2.8.5` |
| AI | Ollama with `qwen3:8b`, `bge-m3`, `qwen3-vl:8b`; optionally BFH's inference service (`qwen3.8-27b`) for chat option B |
| Live hosting | Tailscale Funnel, plus the Bash scripts in `deploy/` |

The project began as a Figma Make template. That is where `.figma/`, `AGENTS.md` and parts of `vite.config.ts` come from.

## Repository layout

| Path | What it holds |
|---|---|
| `src/` | The React app. `App.tsx` switches between the screens and builds the plan; `onboarding/` holds the sign-in and the questions, `dashboard/` the plan (`PlanView.tsx`, `useRoute.ts`), the chat (`AssistantDrawer.tsx`, `useChat.ts`) and the email draft, `documents/` the document reader, `profile/` "My profile", `how-it-works/` the "How HelvetiStart works" page, `feedback/` the user-test questionnaire, `ui/` the shared screen pieces (icons, header, close button…) and `lib/` the shared logic (`lib/api.ts` calls the backend); `index.css` holds the styles. |
| `server/src/index.ts`, `app.ts` | `index.ts` starts the backend and its background work; `app.ts` puts the password gate in front of the routes and serves `dist/` when that folder exists. |
| `server/src/routes/` | The API, one file per part of the app: `account.ts` (login, session, profile), `plan.ts`, `chatbot.ts`, `documents.ts`, `transparency.ts` ("How it works"), `feedback.ts` (the questionnaire) and `admin.ts` (the team's knowledge-base tools). |
| `server/src/chat/` | How a chat answer is made (`answer.ts`: gather the material, ask the model, check the answer), its checks (`guards.ts`) and what it knows about the app (`about-app.ts`). |
| `server/src/refresh.ts` | Re-reading the sources: the full refresh and the daily schedule. |
| `server/src/plan-rules.ts`, `plan.ts` | Which steps a student gets, and the plan workflow: evidence, one model call per step, checks, stored steps, writing steps ahead of time. |
| `server/src/sources.ts`, `knowledge.ts` | The source list, and reading, splitting, embedding and searching it. |
| `server/src/facts.ts`, `grounding.ts`, `tools.ts` | Key facts, the number checks, and the chat's tools. |
| `server/src/documents.ts` | Document upload and reading: PDF text, and scanned pages through the vision model. |
| `server/src/forms.ts`, `citizenship.ts`, `bfh-calendar.ts`, `allowlist.ts` | Official forms list, EU/EFTA classification, BFH semester dates, allowed source hosts. |
| `server/src/auth.ts`, `site_gate.ts`, `tester_codes.ts`, `user_test.ts` | The student login (passwords, the login cookie, own-data-only access), the team password gate, tester codes, and the questionnaire and its results. |
| `server/src/live_status.ts`, `db.ts`, `migrations.ts`, `llm.ts` | Idle status for the live updater, opening the SQLite database, every table as numbered migrations (each runs once, at start-up), the Ollama client. |
| `server/knowledge/` | Coordinator notes. `bfh/` holds eleven notes from the BFH International Office's material. |
| `server/scripts/` | `plan-bench.ts`, `retrieval-eval.ts`, `facts-review.ts` (see [Scripts](#scripts)). |
| `deploy/` | Scripts for running the live copy from a laptop, and its runbook [`deploy/README.md`](deploy/README.md). |
| `docs/` | [`AI-WORKFLOW.md`](docs/AI-WORKFLOW.md), [`REPRODUCE-LOCAL.md`](docs/REPRODUCE-LOCAL.md), `interviews/` (the student, expert and user-test workbooks, the interviewee info sheet, and the sample letters for the user test) and `report-paper/` (the course report, Word: git-ignored, because it holds the live link and its password). |
| `.figma/make/site.json` | The page's title, language and "don't index" setting, which the build puts into `index.html` (`vite.config.ts`). Left from the Figma Make template the project started from. |

## Quick start (development)

You need a Mac with Apple Silicon and about 16 GB of RAM or more, plus [Homebrew](https://brew.sh). Full step-by-step instructions, with the exact versions we used, are in [`docs/REPRODUCE-LOCAL.md`](docs/REPRODUCE-LOCAL.md).

1. Install the tools:
   ```bash
   brew install node@22 ollama
   ```
2. Install the dependencies:
   ```bash
   npm ci
   ```
   ```bash
   cd server && npm ci
   ```
3. Start Ollama and pull the three models:
   ```bash
   ollama serve
   ```
   ```bash
   ollama pull qwen3:8b && ollama pull bge-m3 && ollama pull qwen3-vl:8b
   ```
4. Start the backend on port 3001:
   ```bash
   cd server && npm run dev
   ```
5. Build the knowledge base, once. Our full run took about 10 minutes (see the reproduce guide):
   ```bash
   curl -X POST http://localhost:3001/api/ingest
   ```
6. Start the frontend:
   ```bash
   npm run dev
   ```
   Then open `http://localhost:8443`. Vite forwards `/api` and `/__gate` to the backend.

What you see: onboarding in three steps, then your plan. The steps appear at once, and each step's text is filled in as the model writes it. *Ask HelvetiStart* opens the chat; *Documents* opens the document reader.

There is no gate in development unless you create `server/site_password.txt` (see [Access and privacy](#access-and-privacy)).

## Scripts

**Root (`package.json`)**

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server (port `$PORT`, default 8443) |
| `npm run build` | Builds the frontend into `dist/` |
| `npm run check` | Build, type-check of both parts, and the backend tests. Run it before you push: GitHub (`.github/workflows/check.yml`) and the live updater run exactly this, and the updater puts nothing live that fails it. |
| `npm run preview` | Serves `dist/` with Vite |
| `npm run format` | Formats with oxfmt |
| `npm run live:start` / `live:stop` / `live:restart` / `live:status` | Starts or stops the whole live stack (Ollama, backend, Funnel, `caffeinate`, updater), or shows its status. `live:stop` also backs up the database. |
| `npm run live:freeze` / `live:unfreeze` | Pauses or resumes automatic updates |
| `npm run live:update` | One update check by hand |
| `npm run live:refresh` | Re-reads every source and re-extracts the key facts |
| `npm run live:restore` | Lists the backups; `-- <name>` puts one back (backs up the current database first, asks you to type `RESTORE`) |
| `npm run live:backup` | Backs up the live database (the updater also does, daily and before every update; backups older than 14 days are deleted) |
| `npm run live:reset` | Exports the results, backs up, then deletes user and test data (asks you to type `RESET`). Add `-- --keep-results` to keep testers and answers. |
| `npm run live:facts` / `live:usertest` | Run the `facts` and `usertest` scripts below against the live copy |

The `live:*` scripts act on the live clone (`~/helvetistart-live` by default). See [`deploy/README.md`](deploy/README.md).

**Backend (`server/package.json`, run inside `server/`)**

| Script | What it does |
|---|---|
| `npm run dev` | Backend with reload on change (`tsx watch`) |
| `npm start` | Backend without reload |
| `npm run bench` | Plan benchmark against a running backend (`API_BASE`, default `http://localhost:3001`) |
| `npm run eval:retrieval` | Search test; needs Ollama but not the backend |
| `npm test` | The tests in `server/tests/` (a few seconds; no AI needed) |
| `npm run facts` | Lists key facts with quotes; `-- approve <id> …`, `-- reject <id> …` or `-- approve all-pending`. Restart the backend afterwards, so the plan steps use them. |
| `npm run usertest -- …` | `codes add S0W S0E S0N`, `codes list`, `participants`, `summary`, `export results.csv` |

## Configuration

The backend reads its settings from environment variables and from `server/.env`, if there is one (git-ignored; copy `server/.env.example`). A variable set in the shell wins over the file. For the live copy, `deploy/config.sh` sets them. [`server/.env.example`](server/.env.example) explains each one in more detail.

| Variable | Default | What it does |
|---|---|---|
| `API_PORT` | `3001` | Backend port |
| `OLLAMA_URL` | `http://localhost:11434` | Where Ollama listens |
| `OLLAMA_MODEL` | `qwen3:8b` | Model for plans and chat |
| `EMBED_MODEL` | `bge-m3` | Embedding model; re-ingest after changing it |
| `VISION_MODEL` | `qwen3-vl:8b` | Model that reads images and scanned pages |
| `EXTRACT_MODEL` | same as `OLLAMA_MODEL` | Model that extracts key facts at ingest |
| `EXTRACT_THINK` | `true` | Reasoning pass during fact extraction (slower, more accurate) |
| `OLLAMA_KEEP_ALIVE` | `30m` | How long Ollama keeps a model loaded |
| `OLLAMA_NUM_CTX` | `12288` | Context size sent to Ollama |
| `OLLAMA_THINK` | `false` | Reasoning pass for general model calls |
| `PLAN_THINK` | `false` | Reasoning pass when writing plan steps |
| `PLAN_CONCURRENCY` | `2` | Plan steps sent to Ollama at once |
| `PLAN_PREWARM` | `true` | Writes every possible step in the background after start-up or ingest |
| `PLAN_AUDIENCES` | `eu,non-eu` | Citizenship groups that get a generated plan (`eu` turns non-EU plans off) |
| `CHAT_TOOLS` | `true` | Lets the chat call tools |
| `APP_INFO` | `auto` | Questions about the app itself get a description of it: `auto` (when the question is about the app), `always` or `off` |
| `BFH_API_KEY` | *(unset)* | Key for BFH's inference service. Set: chat option B is offered. Unset: only option A (the local model). Keep it in `server/.env`, never in git. |
| `BFH_URL` | `https://inference.proxy.ti.bfh.ch/v1` | Where BFH's inference service is |
| `BFH_CHAT_MODEL` | `qwen3.8-27b` | BFH's model for chat option B |
| `BFH_THINK` | `false` | Reasoning pass before BFH's answers (slower) |
| `BFH_CONCURRENCY` | `2` | Requests sent to BFH at once (a key allows 2) |
| `RETRIEVAL_LEXICAL_WEIGHT` | `0` | Weight of keyword search next to meaning-based search (0 = off) |
| `SOURCE_REFRESH_HOURS` | `24` | Re-reads the sources when older than this, only when the app has been idle for 10 minutes (0 = off) |
| `HELVETISTART_SITE_PASSWORD` | *(unset)* | Team password; takes precedence over the file below |
| `HELVETISTART_SITE_PASSWORD_FILE` | `server/site_password.txt` | Where the team password is read from |
| `HELVETISTART_GATE_DAYS` | `7` | How long the gate cookie lasts |
| `HELVETISTART_TESTER_CODES_FILE` | `server/tester_codes.txt` | Where the tester codes are read from |
| `HELVETISTART_TESTER_DAYS` | `7` | How long a tester session lasts |
| `HELVETISTART_LOGIN_DAYS` | `30` | How long a student login lasts |
| `CORS_ORIGINS` | *(empty)* | Other sites allowed to call the API (comma-separated); not needed normally |
| `LIVE_STATUS_FILE` | *(empty)* | Idle status file for the live updater; set by `deploy/` |
| `HELVETISTART_DB` | `server/data/app.db` | Where the database is (the tests use a throwaway one) |
| `API_BASE` | `http://localhost:3001` | `npm run bench` only: which backend to test |
| `BENCH_TARGET_SECONDS` | `120` | `npm run bench` only: slowest acceptable plan |

Frontend (Vite): `PORT` (default `8443`), `HELVETISTART_API` (where `/api` and `/__gate` are forwarded, default `http://localhost:3001`) and `VITE_API_BASE` (an address put before every API call, for a frontend hosted apart from the backend; empty by default). `FIGMA_PUBLIC_URL` and `FIGMA_DEV_SERVER_HOST` come from the Figma Make template (the site's base path and the dev server's host) and aren't needed.

**Git-ignored files** that you create yourself and must never commit:

| File | Holds |
|---|---|
| `server/.env` | Settings for this machine, such as `BFH_API_KEY` (copy `server/.env.example`) |
| `server/site_password.txt` | The team password (one line). With no password, there is no gate. |
| `server/tester_codes.txt` | Tester codes, one per line; the last letter is the group (W, E, N) |
| `deploy/config.local.sh` | Settings for the live copy on one machine only |
| `server/data/` | The SQLite database (`app.db`) |

## Access and privacy

- **Team password.** With `server/site_password.txt` present, every page and API call needs it first, at `/__gate`. Ten wrong tries from one address mean a 1-minute wait. Behind Tailscale Funnel the real visitor address is used, so one tester can't lock out everyone.
- **Tester codes.** Testers type a code instead of the password. They get the app and the questionnaire, but none of the team's tools (ingest, key-fact review, answer export). Each code entry becomes a participant number (T01, T02, …) with an anonymous account of its own. Testers don't see their group. Details are in [`server/README-user-test.md`](server/README-user-test.md).
- **Student accounts.** Email and password, at least 8 characters. Five wrong passwords for one email lock it for 15 minutes. A user can only open their own profile, plan, chat and documents.
- **What is stored.** Everything is in `server/data/app.db` on the machine running the backend: accounts, profiles, steps done, chat messages, the text and summary read from uploaded documents (not the files themselves), questionnaire answers, the knowledge base and stored plan steps. The key that signs login cookies is kept apart, in `server/data/login.key`, so database backups don't contain it. A student can delete their account and everything stored with it in "My profile"; on the live copy, backups and log files older than 14 days are deleted. Logs never contain chat questions or document names.
- **Where the AI runs.** All three models run in Ollama on the same machine: the plan, the document reader, the search and chat option A stay there.
- **Chat option B (BFH's model).** Offered only when the server has `BFH_API_KEY`. The student picks it per question, and the chat marks it "not yet safe for personal data". With B, the question, the last few messages, the onboarding answers without the first name (citizenship, age, studies, arrival date…; never the email address) and the passages the answer comes from (also from attached documents) go to BFH's inference service. Swiss social security (AHV) numbers are replaced before sending. The plan and the document reader never use B.
- **Other outgoing traffic.** The backend fetches the public official pages (ingest and the daily refresh). The two fonts are served by the app itself (`@fontsource` packages, `src/index.css`), so the browser contacts no font service.
- **During the user test,** the app showed a demo notice asking testers to upload samples, not real ID documents or personal letters.

## Evaluation

- **`npm run check`** (on every push, on GitHub, and before every deploy, by the live updater): the build, the type-check of both parts and the backend tests in `server/tests/`: the plan rules (the benchmark's 12 students, without the AI), the routes, the password gate, logins and tester codes, the chat's checks, citizenship, dates and the number check. No AI needed.
- **`npm run bench`** builds plans for 13 fixed student profiles. It checks the right steps and forms, the required figures, that every step has a source, and timing (`BENCH_TARGET_SECONDS`).
- **`npm run eval:retrieval`** asks 35 real student questions and checks whether a source holding the answer is in the top 3 passages.
- **User-test questionnaire** (`src/feedback/Feedback.tsx`): SUS (0–100), TAM usefulness, ease of use and intention (1–5), trust items, and whether HelvetiStart helps with each of eight known problems.

Latest numbers, each with its source:

| What | Result | Source |
|---|---|---|
| Retrieval, 35 questions | 35 of 35 with a right source in the top 3; 78% of top-3 passages from a right source | `docs/AI-WORKFLOW.md`, 4 Dec 2026 |
| Plan benchmark | 13 of 13 profiles passing | `docs/AI-WORKFLOW.md`, 11 Nov 2026, Apple M5 MacBook with 16 GB |
| Live setup: one fresh 22-step plan | 207 s | Our acceptance test, 8–9 Dec 2026, MacBook Pro M3 Pro with 18 GB |
| Live setup: document reader on a sample PNG | 59 s | Same test |
| User test, 9 Dec 2026 | **n = 1** (T05): SUS 67.5; usefulness 3.0; ease 3.67; intention 2.5; trust in the answers 1 / 5 | [`docs/interview/results/` on branch `user-test/results-2026-12-09`](https://github.com/davidgoodman333/helvetistart/tree/user-test/results-2026-12-09/docs/interview/results) |

With one participant, the user-test numbers are a single case, not a result.

## Deployment

For the user test, HelvetiStart ran from one MacBook: Ollama and the backend locally, published with Tailscale Funnel at `https://helvetistart.<tailnet>.ts.net`, and kept up to date from `main` by an updater script. [`docs/REPRODUCE-LOCAL.md`](docs/REPRODUCE-LOCAL.md) sets this up from scratch, and [`deploy/README.md`](deploy/README.md) is the day-to-day runbook.

## Known limitations

- **One request at a time.** Ollama runs with `OLLAMA_NUM_PARALLEL=1` and at most two models loaded (`deploy/config.sh`), so testers who use it at the same moment wait for each other. A fresh plan with no stored steps took several minutes on our laptop.
- **The laptop is the server.** If it sleeps, loses its connection or runs a VPN such as NordVPN, the site is down (`deploy/README.md`).
- **BFH Business School only.** Only incoming exchange and double-degree students get the *At BFH* section (`plan-rules.ts`). Bachelor's degree students get the Switzerland steps only, so the section tabs don't appear for them.
- **Canton of Bern only.** Zürich and Vaud are shown as "coming soon".
- **Key facts need a person.** Extracted figures are used only after someone approves them with `npm run facts`.
- **Sources change.** A new ingest can give different passages. The live copy re-reads the sources once a day (`SOURCE_REFRESH_HOURS=24`); a key fact whose figure changed goes back to pending until someone approves it (`npm run live:facts`).
- **The checks cover numbers, deadlines and documents only.** A wrong claim without a number can still get through (`docs/AI-WORKFLOW.md` §7).
- **BFH dates are hand-maintained** in `server/src/bfh-calendar.ts` and need updating each semester.
- **Tested on macOS with Apple Silicon only.**

## Team and course

*AI Applications in Industry*, BFH, December 2026.

Team, from the git history:

- David Matijevic Goodman
- Bozhidar Chobanov
- Karlis Kalnakarklis

License: not specified.
