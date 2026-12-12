> About HelvetiStart itself, see [README.md](README.md). This file is the short guide for AI coding agents working on the code.

# HelvetiStart: notes for AI coding agents

A React + Vite frontend (`src/`) and an Express + SQLite backend (`server/`), with the AI running locally in Ollama. The project began as a Figma Make template; `.figma/make/site.json` and parts of `vite.config.ts` come from it.

## Running it

Nothing starts by itself. In two terminals:

- the backend: `cd server && npm run dev` (port 3001; Ollama on port 11434 for the AI);
- the frontend: `npm run dev` (port `$PORT`, default 8443; Vite forwards `/api` and `/__gate` to the backend).

Before pushing, run `npm run check` in the project root: the build, the type-check of both parts and the backend tests. GitHub (`.github/workflows/check.yml`) and the live updater (`deploy/updater.sh`) run exactly this, and the updater puts nothing live that fails it.

## Project Structure

Start with task-relevant files below. Only follow imports or inspect other files when required, when a documented path is missing, or when the repository contradicts this guide.

- `src/main.tsx` - React entrypoint; imports `src/index.css` and mounts `src/App.tsx` into the `#root` element
- `src/App.tsx` - The app's screens (onboarding, loading, dashboard) and building the plan; each screen's code is in its own folder: `src/onboarding/`, `src/dashboard/` (the plan, the chat, the email draft), `src/documents/`, `src/profile/`, `src/how-it-works/`, `src/feedback/`, with shared screen pieces in `src/ui/` and shared logic in `src/lib/` (`src/lib/api.ts` calls the backend)
- `src/index.css` - All of the app's styles, as plain CSS classes (see Styling)
- `index.html` - Vite HTML shell containing the `#root` element and loading `src/main.tsx`
- `package.json` - Dependencies and the scripts (`dev`, `build`, `check`, `format`, and the `live:*` scripts for the live copy)
- `vite.config.ts` - Vite configuration: React and Tailwind plugins, `site.json` applied to `index.html`, two development-server helpers from the template, the `@` alias for `src`, and the forwarding of `/api` to the backend
- `.mise.toml` - The Node.js version (22)
- `server/src/index.ts` - Starts the backend; `server/src/app.ts` sets it up, and the API is in `server/src/routes/`, one file per part of the app (see README.md)
- `server/tests/` - The backend tests (`npm test` in `server/`); add or update them when you change the backend
- `docs/specs/data.md` - What personal data the app stores, why, for how long and who else gets it, with the rules and the tests that check them. Update it first when that changes; never log what a student wrote or uploaded
- `server/src/migrations.ts` - Every database table. Change the database only by adding a new numbered migration at the end; never edit one that is already on `main`, and only add (columns, tables), never rename or remove what the running version reads, because a rollback restores the code, not the database

## Backend, developer password and user test

`server/` is the backend (Express + SQLite + a local model through Ollama; the chat can also use BFH's inference service when the student picks option B; see `server/src/llm.ts` and `server/.env.example`, and never read `server/.env`, which holds the API key). `src/how-it-works/HowItWorks.tsx` (at /how-it-works) explains every step to students, with live figures from `GET /api/transparency`: keep it true when behaviour changes. An optional developer password (`server/site_password.txt`, git-ignored) locks the site, and the same page takes the user test's entrance codes, one per group (W = EU West, E = EU East, N = Non-EU; `server/tester_codes.txt`, git-ignored). The questionnaire behind the "Feedback" button is `src/feedback/Feedback.tsx`, checked by `server/src/routes/feedback.ts` and stored and scored by `server/src/user_test.ts`. See `server/README-user-test.md`.

## Dependencies

- Runtime: React 19 and React DOM 19
- Styling: plain CSS in `src/index.css`; Tailwind CSS v4 is installed (see Styling)
- Build tooling: Vite 8, TypeScript 5.7, and `@vitejs/plugin-react`
- Formatting: oxfmt

## Styling

The app's styles are plain CSS classes in `src/index.css` (for example `dashboard-main`, `task-row`), not Tailwind utility classes: follow that. `src/index.css` still imports Tailwind (`@import "tailwindcss";`), so Tailwind's base styles apply to every page; removing it would change how the app looks. Tailwind also scans every project file for words that look like its class names, comments included, and adds a style for each one it finds.

`src/main.tsx` imports `src/index.css`, so global font wiring belongs in `src/index.css`. Keep CSS `@import` statements first, then add any `@font-face` rules and font-family defaults there.

## Code quality

- Use double quotes for strings containing apostrophes (`"We're here to help"`), or escape them in single-quoted strings. An unescaped apostrophe in a single-quoted string breaks the build.
- Ensure JSX tags are closed and braces are balanced.
- Export components as default exports.
