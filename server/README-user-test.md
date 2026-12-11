# User test and developer password

The same setup as Flatty: a developer password in front of the site, one entrance code per group for the user test, a **Feedback** questionnaire, and commands for the team. The questionnaire follows the "User test TEMPLATE" sheet of `docs/interviews/user-tests/HelvetiStart_User_Tests.xlsx`.

## Developer password

Put one password for the whole team in `server/site_password.txt` on the machine that runs the backend (git ignores it: never commit it). `HELVETISTART_SITE_PASSWORD` overrides the file. Without either there is no gate and everything works as before.

With a password, the API answers `401 site_locked` until someone enters it, and the app opens the password page at `/__gate`. The right password sets a cookie for 7 days (`HELVETISTART_GATE_DAYS`). "Lock site" (in the sidebar and the menu) forgets it on that device. Changing the password logs everyone out. Ten wrong tries from one address within a minute make it wait a minute (each wrong try also takes a second).

In development Vite forwards `/api` and `/__gate` to the backend, so the app and the API share one address. When `dist/` exists (`npm run build` in the project root), the backend serves the app itself, and the gate covers the pages too.

## Entrance codes (one per group)

The groups are the ones of the interviews; the last letter of a code is its group:

| Letter | Group |
|---|---|
| W | EU West |
| E | EU East |
| N | Non-EU |

```bash
cd server
npm run usertest -- codes add S0W S0E S0N
npm run usertest -- codes list
```

The codes are kept in `server/tester_codes.txt` (git-ignored, like the password; `HELVETISTART_TESTER_CODES_FILE` points elsewhere). The letter O counts as the digit 0, so `SOW` and `S0W` are the same code. Deleting a code from the file ends the sessions of its group at once.

The tester types the code on the password page instead of the password. Each time a code is entered, the tester gets the next participant number (T01, T02, ...). It shows on the first onboarding screen, in the sidebar or menu ("User test · Session T03"; the group is not shown to the tester) and at the top of the questionnaire, so it can go next to the session notes.

What a tester gets (`src/site_gate.ts`, `TESTER_API`):

- the whole app: onboarding, the plan, the assistant, documents, marking steps done, and the questionnaire;
- no e-mail address: they sign in with an anonymous account of their own (`t03@user-test.helvetistart`), whatever they type;
- only their own data: another user's plan, chat or documents answer `403`;
- none of the team's tools: ingest, key-fact review, source changes, forms, and the answer export.

"End test session" removes the code and the saved login from the device, so the next tester on a shared laptop starts fresh. A new code on a device that still has another tester's login also starts fresh.

## The questionnaire

The **Feedback** button (bottom left, `src/feedback/Feedback.tsx`) opens it, in plain language, about 5 minutes:

| Part | Items | Scored as |
|---|---|---|
| Using HelvetiStart | SUS, 10 statements | SUS 0-100 (68 = average) |
| HelvetiStart for your move | TAM: usefulness 3, ease of use 3, intention 2 (PU1-3, EU1-3, IU1-2 of the template) | means, 1-5 |
| Trust | the assistant's answers; seeing the source made me trust it more; the plan's deadlines; uploading real letters; and, only for testers who uploaded a document, trust in its explanation | 1-5 |
| Does HelvetiStart help with this? | the eight problem cards of the interviews | yes / partly / no / not a problem for me |
| In your own words | what was confusing, what to change first, what is missing, anything else | free text, optional |

Answers are stored under the participant number only; sending again replaces a tester's earlier answers. The team can fill it in too (stored without a number, left out of the summary). Time on task is not measured: the moderator notes task success on the sheet.

## Commands for the team

```bash
cd server
npm run usertest -- participants          # who entered when, in which group, and who sent the questionnaire
npm run usertest -- summary               # SUS, the TAM means, trust and the problem fit, per group
npm run usertest -- export results.csv    # every answer, for the appendix
```

With the password entered, the team can also open `/api/tester/summary` and download `/api/tester/responses.csv` in the browser (testers can't).

## A session

1. Give the tester the code of their group.
2. Run the tasks of the "User test TEMPLATE" sheet with think-aloud, noting success and where they got stuck.
3. Ask them to open **Feedback** and fill it in.
