# Spec: personal data in HelvetiStart

What HelvetiStart stores about students, why, for how long, and who else gets it. **Change this file first** when the data the app collects, keeps or sends changes; then the code and the tests follow (`AGENTS.md`). The privacy policy will be written from this file, so it must stay true.

Status: December 2026. The app runs for a user test from one laptop (`deploy/README.md`).

## What is stored, and why

Everything is in one SQLite file, `server/data/app.db`, on the machine that runs the backend. The tables are defined in `server/src/migrations.ts`.

| Data | Table | Why it is needed | Kept until |
|---|---|---|---|
| Email address | `users` only (the profile shows it from there) | To log in again and find the plan | the account is deleted |
| Password | `users.password_hash`: only a salted scrypt hash, never the password | To log in | the account is deleted |
| First name | `profiles` | To greet the student; the local plan model sees it | the account is deleted |
| Nationality | `profiles` | Decides EU/EFTA or non-EU steps (decided by code, `citizenship.ts`) | the account is deleted |
| Age | `profiles` | Only "under 25 or not" is used (`plan-rules.ts`) | the account is deleted |
| Studies: university, degree, status, canton, municipality | `profiles` | Decide which steps and sources apply | the account is deleted |
| Arrival date, length of stay, housing, work plans, health coverage | `profiles` | Decide steps and turn "within 14 days" into a date | the account is deleted |
| Steps marked done | `step_progress` | Show progress | the account is deleted |
| Chat questions and answers | `chat_messages` | Continue the conversation; the assistant remembers context | the student clears the chat, or the account is deleted |
| Uploaded documents: the text read from them, a summary, a title, a deadline (never the file itself) | `user_documents`, `user_document_chunks` | Answer questions about the student's own letters | the student deletes the document, or the account is deleted |
| User test: participant number (T01…), group (W/E/N), questionnaire answers | `testers`, `test_responses` | Evaluate the app | `npm run live:reset` (anonymous: no email, no name) |

Not personal data, also in the database: the knowledge base (official pages), approved key facts, stored plan step texts.

**Kept apart from the database:** the key that signs login cookies, in `server/data/login.key` (readable only by its owner), so backups don't contain it.

## Copies

| Where | What | Kept for |
|---|---|---|
| Backups (`deploy/backups/` in the live copy) | The whole database | 14 days, then deleted automatically (`BACKUP_KEEP_DAYS`). Made daily while live, before every update and at `live:stop`. They stay on the same laptop. |
| Logs (`deploy/logs/`) | Technical events only: never chat questions, document names, emails or profile answers | 14 days for earlier runs' files |
| The student's browser | Login cookie (HttpOnly, 30 days); the user id and email in local storage; the chosen chat model; for testers, an unsent questionnaire draft | until logout or account deletion (cookie, id and email), or the browser's data is cleared |

## Who else receives data

| Who | What | When |
|---|---|---|
| Nobody, by default | The plan, the document reader, search and chat option A run in Ollama on the same machine | always |
| BFH's inference service (MLMP) | The question, the last few messages, the profile without the first name and never the email, and the passages used, including from attached documents. Swiss AHV numbers are replaced first. | only when a student picks chat option B, per question; offered only when `BFH_API_KEY` is set. MLMP asks not to send personal data: the option is labelled "not yet safe for personal data". |
| Official websites | Nothing about students: the backend only downloads public pages | ingest and the daily refresh |

## Rules (acceptance criteria) and the tests that check them

- **Own data only.** Given a logged-in student, when they ask for another student's profile, chat, steps or documents, then they get 401. *(tests/routes.test.ts: "another user's profile can't be opened", "the chat refuses another user's id"; tests/gate.test.ts: "someone else's data is closed to them")*
- **Deleting an account deletes everything.** Given a student with a profile, steps, chat and documents, when they delete their account, then none of it is left, another student's data is untouched, and they are logged out. *(tests/account-deletion.test.ts)*
- **One email per student, kept with the account.** Given a profile save that contains an email, then it is ignored: the profile shows the account's email and stores none. *(tests/routes.test.ts: "the email is kept only with the account…"; migration 3 emptied the old copies)*
- **No passwords in the database.** Given a sign-up, then only a salted hash is stored. *(tests/security.test.ts: "stored only as a salted scrypt hash")*
- **Backups can't sign logins.** The login key is never in the database. *(tests/security.test.ts: "the key is in its own file…")*
- **Structure changes keep data.** Given a database from an earlier version, when the backend starts, then it is brought up to date and no row is lost. *(tests/migrations.test.ts)*
- **No personal data in logs.** Log lines name ids and error types, never what the student wrote or uploaded. *(checked in review; no automatic test yet)*

## Open questions (decisions for the team)

1. **Retention of inactive accounts.** Accounts, chats and documents stay until the student deletes them. Should they be deleted automatically, e.g. 12 months after the last visit? That needs a "last seen" date, which isn't stored yet.
2. **Drop the empty `profiles.email` column.** Step 1 is done (December 2026): nothing reads or writes it, and migration 3 emptied it. Step 2, a migration that drops the column, comes once the version before step 1 can no longer return through a rollback, i.e. after step 1 has been live without problems.
3. **Age.** Only "under 25" is used. Asking that instead of the age would store less.
4. **"Download my data".** Not built yet.
5. **Backups on the same laptop.** If the laptop is lost, data and backups go together; copying them elsewhere isn't possible for now.
