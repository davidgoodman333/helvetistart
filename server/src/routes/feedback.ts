// The user test's questionnaire behind the "Feedback" button (src/feedback/Feedback.tsx):
// sending the answers, and, for the team only, the CSV export and the summary.
// Storing and scoring them is in user_test.ts.

import express from "express";
import { currentTester, isDeveloper } from "../site_gate.js";
import {
  DOCUMENT_LIKERT,
  exportCsv,
  FIT,
  FIT_CHOICES,
  LIKERT,
  OPEN,
  saveResponse,
  summary,
} from "../user_test.js";

const isAnswer = (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 5;
const sameKeys = (object: Record<string, unknown>, keys: string[]) =>
  Object.keys(object).length === keys.length && keys.every((key) => key in object);

export const feedbackRouter = express.Router();

feedbackRouter.post("/api/tester/responses", (req, res) => {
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
feedbackRouter.get("/api/tester/responses.csv", (req, res) => {
  if (!isDeveloper(req)) return res.status(403).json({ error: "For the team only." });
  res
    .set("Content-Disposition", 'attachment; filename="helvetistart-user-test.csv"')
    .set("Cache-Control", "no-store")
    .type("text/csv; charset=utf-8")
    .send(exportCsv());
});

feedbackRouter.get("/api/tester/summary", (req, res) => {
  if (!isDeveloper(req)) return res.status(403).json({ error: "For the team only." });
  res.set("Cache-Control", "no-store").type("text/plain; charset=utf-8").send(summary());
});
