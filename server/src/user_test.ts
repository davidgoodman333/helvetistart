// The user test's questionnaire, as in Flatty, shaped by the "User test TEMPLATE"
// sheet of docs/interviews/user-tests/HelvetiStart_User_Tests.xlsx.
//
// Testers open it with the "Feedback" button (src/Feedback.tsx, where the wording
// of every item is). Answers are stored here under the participant number only
// (T01, ..., given when the entrance code is entered): no name, no e-mail address.
// The team can fill it in too (stored without a participant number).
//
//   sus1-sus10        System Usability Scale, plain wording           -> SUS score 0-100 (68 = average)
//   use1-use3         perceived usefulness (TAM, PU1-PU3)              -> mean
//   ease1-ease3       perceived ease of use (TAM, EU1-EU3)             -> mean
//   intent1-intent2   intention to use (TAM, IU1-IU2)                  -> mean
//   trust_answers     "I trust the assistant's answers."               -> share who agree (4-5)
//   trust_sources     "Seeing where an answer came from made me trust it more."
//   trust_deadlines   "I trust the deadlines shown in my plan."
//   privacy           "I would be comfortable uploading my real official letters."
//   uploaded_doc      yes / no; only after "yes":
//     trust_document    "I trust the explanation of my document."
//   fit1-fit8         "Does HelvetiStart help with this?" for the eight problem
//                     cards of the interviews: yes / partly / no / not_problem
//   confusing, change, missing, comment   open questions (free text, optional)
//
// Command line (from server/):
//
//   npm run usertest -- codes add S0W S0E S0N   # entrance codes; the last letter is the group
//   npm run usertest -- codes list
//   npm run usertest -- participants            # who entered when (T01, T02, ...), in which group
//   npm run usertest -- summary                 # SUS, the TAM means, trust and the problem fit, per group
//   npm run usertest -- export results.csv      # every answer, for the appendix
//
// The team can also download the CSV at /api/tester/responses.csv and see the
// summary at /api/tester/summary (testers can't).

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import express from "express";
import { db } from "./db.js";
import { currentTester, isDeveloper } from "./site_gate.js";
import * as testerCodes from "./tester_codes.js";

export const SUS = Array.from({ length: 10 }, (_, i) => `sus${i + 1}`);
export const SCALES = {
  usefulness: ["use1", "use2", "use3"],
  ease_of_use: ["ease1", "ease2", "ease3"],
  intention: ["intent1", "intent2"],
} as const;
export const TRUST = ["trust_answers", "trust_sources", "trust_deadlines", "privacy"];
export const LIKERT = [...SUS, ...Object.values(SCALES).flat(), ...TRUST];
// Asked only when uploaded_doc is "yes".
export const DOCUMENT_LIKERT = ["trust_document"];
export const FIT = Array.from({ length: 8 }, (_, i) => `fit${i + 1}`);
export const FIT_CHOICES = ["yes", "partly", "no", "not_problem"];
// The eight problem cards of the interviews, in the order of the questionnaire.
export const FIT_LABELS = [
  "Knowing what to do in which order",
  "Knowing the deadlines and not missing them",
  "Understanding official letters and websites in German",
  "Visa or residence permit: rules, documents and order",
  "Health insurance: what you need, and the exemption",
  "Information spread over many websites",
  "BFH admin (IS-Academia, modules, Learning Agreement)",
  "Money: bank account, costs, proof of financial means",
];
export const OPEN = ["confusing", "change", "missing", "comment"] as const;

type Stored = {
  likert: Record<string, number>;
  choices: Record<string, string>;
  open: Partial<Record<(typeof OPEN)[number], string>>;
};

db.exec(`
  CREATE TABLE IF NOT EXISTS test_responses (
    participant  TEXT NOT NULL,                       -- T01 ... (table testers); '' for the team outside the test
    test_group   TEXT NOT NULL,                       -- W, E or N from the entrance code; '' outside the test
    answers      TEXT NOT NULL,                       -- JSON: {"likert": {...}, "choices": {...}, "open": {...}}
    submitted_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

function saveResponse(participant: string, group: string, answers: Stored) {
  db.transaction(() => {
    // A tester who sends the questionnaire again replaces their earlier answers.
    if (participant) db.prepare("DELETE FROM test_responses WHERE participant = ?").run(participant);
    db.prepare("INSERT INTO test_responses (participant, test_group, answers) VALUES (?, ?, ?)").run(
      participant,
      group,
      JSON.stringify(answers),
    );
  })();
}

type Row = { participant: string; test_group: string; answers: Stored; submitted_at: string };

function responses(): Row[] {
  return (db
    .prepare("SELECT * FROM test_responses ORDER BY participant = '', participant, submitted_at")
    .all() as (Omit<Row, "answers"> & { answers: string })[]).map((row) => ({ ...row, answers: JSON.parse(row.answers) }));
}

const isAnswer = (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 5;
const sameKeys = (object: Record<string, unknown>, keys: string[]) =>
  Object.keys(object).length === keys.length && keys.every((key) => key in object);

export const userTestRouter = express.Router();

userTestRouter.post("/api/tester/responses", (req, res) => {
  const likert = (req.body?.likert ?? {}) as Record<string, unknown>;
  const choices = (req.body?.choices ?? {}) as Record<string, unknown>;
  const open = (req.body?.open ?? {}) as Record<string, unknown>;
  const incomplete = () => res.status(400).json({ error: "Please answer every question.", code: "incomplete" });

  const uploaded = choices.uploaded_doc;
  if (uploaded !== "yes" && uploaded !== "no") return incomplete();
  const likertIds = [...LIKERT, ...(uploaded === "yes" ? DOCUMENT_LIKERT : [])];
  if (!sameKeys(likert, likertIds) || !likertIds.every((id) => isAnswer(likert[id]))) return incomplete();
  const choiceIds = ["uploaded_doc", ...FIT];
  if (!sameKeys(choices, choiceIds) || !FIT.every((id) => FIT_CHOICES.includes(String(choices[id])))) {
    return incomplete();
  }
  const text = (value: unknown) => String(value ?? "").trim().slice(0, 4000);
  const tester = currentTester(req);
  saveResponse(tester?.id ?? "", tester?.group ?? "", {
    likert: likert as Record<string, number>,
    choices: choices as Record<string, string>,
    open: Object.fromEntries(OPEN.map((key) => [key, text(open[key])])),
  });
  res.status(201).json({ ok: true });
});

// The team only: the site gate keeps testers away from these, and without a gate
// (a developer laptop) everything is open anyway.
userTestRouter.get("/api/tester/responses.csv", (req, res) => {
  if (!isDeveloper(req)) return res.status(403).json({ error: "For the team only." });
  res
    .set("Content-Disposition", 'attachment; filename="helvetistart-user-test.csv"')
    .set("Cache-Control", "no-store")
    .type("text/csv; charset=utf-8")
    .send(exportCsv());
});

userTestRouter.get("/api/tester/summary", (req, res) => {
  if (!isDeveloper(req)) return res.status(403).json({ error: "For the team only." });
  res.set("Cache-Control", "no-store").type("text/plain; charset=utf-8").send(summary());
});

/** Brooke (1996): odd items count (answer - 1), even items (5 - answer); the sum times 2.5. */
export function susScore(likert: Record<string, number>): number {
  let sum = 0;
  for (let i = 1; i <= 10; i++) sum += i % 2 ? likert[`sus${i}`] - 1 : 5 - likert[`sus${i}`];
  return sum * 2.5;
}

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN);
const round2 = (value: number) => Math.round(value * 100) / 100;

function scored(row: Row) {
  const { likert, choices, open } = row.answers;
  return {
    participant: row.participant || "(team)",
    group: row.test_group ? testerCodes.GROUPS[row.test_group as testerCodes.Group] ?? row.test_group : "",
    submitted_at: row.submitted_at,
    sus: susScore(likert),
    usefulness: round2(mean(SCALES.usefulness.map((id) => likert[id]))),
    ease_of_use: round2(mean(SCALES.ease_of_use.map((id) => likert[id]))),
    intention: round2(mean(SCALES.intention.map((id) => likert[id]))),
    trust_answers: likert.trust_answers,
    trust_sources: likert.trust_sources,
    trust_deadlines: likert.trust_deadlines,
    privacy: likert.privacy,
    uploaded_doc: choices.uploaded_doc,
    trust_document: likert.trust_document ?? "",
    ...Object.fromEntries(FIT.map((id) => [id, choices[id]])),
    ...Object.fromEntries(OPEN.map((key) => [key, open[key] ?? ""])),
    // Every statement, for the appendix.
    ...Object.fromEntries(LIKERT.map((id) => [`item_${id}`, likert[id]])),
  };
}

function csvCell(value: unknown): string {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function exportCsv(): string {
  const rows = responses().map(scored);
  if (rows.length === 0) return "";
  const columns = Object.keys(rows[0]);
  return [columns.join(","), ...rows.map((row) => columns.map((c) => csvCell(row[c as keyof typeof row])).join(","))].join(
    "\n",
  );
}

export function summary(): string {
  const rows = responses()
    .filter((row) => row.participant) // testers only
    .map(scored);
  if (rows.length === 0) return "No answers from testers yet.";
  const pad = (text: string, width: number) => text.padStart(width);
  const lines = [
    `${"Group".padEnd(9)}${pad("n", 3)}${pad("SUS", 8)}${pad("Useful", 8)}${pad("Ease", 7)}${pad("Intent", 8)}` +
      `${pad("Trust agree", 13)}${pad("Sources", 9)}${pad("Deadlines", 11)}${pad("Upload OK", 11)}`,
  ];
  const groups: [string | null, string][] = [
    ...Object.values(testerCodes.GROUPS).map((label) => [label, label] as [string, string]),
    [null, "All"],
  ];
  for (const [group, label] of groups) {
    const part = rows.filter((row) => group === null || row.group === group);
    if (part.length === 0) continue;
    const share = (key: "trust_answers" | "privacy") => part.filter((row) => row[key] >= 4).length / part.length;
    lines.push(
      `${label.padEnd(9)}${pad(String(part.length), 3)}${pad(mean(part.map((r) => r.sus)).toFixed(1), 8)}` +
        `${pad(mean(part.map((r) => r.usefulness)).toFixed(2), 8)}${pad(mean(part.map((r) => r.ease_of_use)).toFixed(2), 7)}` +
        `${pad(mean(part.map((r) => r.intention)).toFixed(2), 8)}${pad(`${Math.round(share("trust_answers") * 100)}%`, 13)}` +
        `${pad(mean(part.map((r) => r.trust_sources)).toFixed(2), 9)}${pad(mean(part.map((r) => r.trust_deadlines)).toFixed(2), 11)}` +
        `${pad(`${Math.round(share("privacy") * 100)}%`, 11)}`,
    );
  }
  lines.push(
    "",
    "SUS 0-100 (68 = average). Useful, Ease, Intent: TAM means, 1-5. Trust agree and Upload OK: share answering 4 or 5.",
    "Sources: 'seeing the source made me trust it more'. Deadlines: 'I trust the deadlines in my plan' (both means, 1-5).",
  );
  const docs = rows.filter((row) => row.uploaded_doc === "yes");
  lines.push(
    "",
    `Documents (${docs.length} of ${rows.length} testers uploaded one):` +
      (docs.length ? ` trust in the explanation, mean ${mean(docs.map((r) => Number(r.trust_document))).toFixed(2)}` : ""),
  );
  lines.push("", "Does HelvetiStart help with this? (yes / partly / no / not a problem for me)");
  FIT.forEach((id, i) => {
    const count = (value: string) => rows.filter((row) => row[id as keyof typeof row] === value).length;
    lines.push(
      `  ${FIT_LABELS[i].padEnd(56)} ${count("yes")} / ${count("partly")} / ${count("no")} / ${count("not_problem")}`,
    );
  });
  return lines.join("\n");
}

function main(args: string[]): number {
  if (args[0] === "codes" && args[1] === "add" && args.length > 2) {
    try {
      for (const [code, created] of testerCodes.add(args.slice(2))) {
        const group = testerCodes.GROUPS[code.at(-1) as testerCodes.Group];
        console.log(`${code}   (group ${code.at(-1)}: ${group})${created ? "" : "  already existed"}`);
      }
    } catch (err) {
      console.error((err as Error).message);
      return 1;
    }
    console.log(`\nSaved in ${testerCodes.CODES_FILE}. Testers type the code on the password page.`);
    return 0;
  }
  if (args[0] === "codes" && args[1] === "list") {
    const found = [...testerCodes.codes()];
    console.log(
      found.length
        ? found.map(([code, group]) => `${code}   (group ${group}: ${testerCodes.GROUPS[group]})`).join("\n")
        : `No entrance codes yet (${testerCodes.CODES_FILE}).`,
    );
    return 0;
  }
  if (args[0] === "participants") {
    const answered = new Set(responses().map((row) => row.participant));
    const rows = testerCodes.testers();
    for (const row of rows) {
      console.log(
        `${row.id}   ${testerCodes.GROUPS[row.group].padEnd(8)}   entered ${row.enteredAt}` +
          (answered.has(row.id) ? "   questionnaire sent" : ""),
      );
    }
    if (rows.length === 0) console.log("Nobody has entered an entrance code yet.");
    return 0;
  }
  if (args[0] === "summary") {
    console.log(summary());
    return 0;
  }
  if (args[0] === "export" && args.length <= 2) {
    const text = exportCsv();
    if (args[1]) {
      fs.writeFileSync(path.resolve(args[1]), text);
      console.log(`Wrote ${args[1]}.`);
    } else {
      process.stdout.write(text);
    }
    return 0;
  }
  console.error(
    [
      "npm run usertest -- codes add S0W S0E S0N   # entrance codes; the last letter is the group (W, E, N)",
      "npm run usertest -- codes list",
      "npm run usertest -- participants",
      "npm run usertest -- summary",
      "npm run usertest -- export results.csv",
    ].join("\n"),
  );
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
