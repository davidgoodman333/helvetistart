// The student's plan: building it (all at once or as a stream), preparing it
// during onboarding, the short feedback when a step is done, and which steps
// the student marked done. The rules and the workflow are in plan-rules.ts and
// plan.ts.

import express from "express";
import { userExists } from "../auth.js";
import { withServerStatus } from "../citizenship.js";
import { db } from "../db.js";
import { dropUnsupportedNumbers } from "../grounding.js";
import { audienceFor, retrieve, RetrievedChunk } from "../knowledge.js";
import { aiUnreachable, chat, llmAvailable, stripThinking } from "../llm.js";
import {
  buildContext,
  buildPlan,
  PLAN_AUDIENCES,
  PlanEvent,
  preparePlan,
  summarizeProfile,
} from "../plan.js";

export const planRouter = express.Router();

// --- Personalised relocation plan ---------------------------------------------
// Rules decide the steps, tools fetch their evidence, the model writes each
// step's text, checks ground it (see plan.ts).

// Can a plan be built for this profile? If not, the reply to send instead.
function planRefusal(audience: "eu" | "non-eu" | null) {
  // A plan needs a known citizenship group, since the rules differ for EU/EFTA
  // and non-EU students.
  if (audience && PLAN_AUDIENCES.has(audience)) return null;
  return {
    stops: [],
    sources: [],
    unsupported: true,
    note: audience
      ? "HelvetiStart doesn't build plans for your citizenship group yet."
      : "HelvetiStart couldn't tell your citizenship group from your answer. Check the spelling of your citizenship and try again.",
  };
}

// The whole plan in one reply (used by the benchmark and simple clients).
planRouter.post("/api/plan", async (req, res) => {
  // The citizenship group is always recomputed here, never trusted from the browser.
  const profile = withServerStatus(req.body?.profile ?? {});
  const audience = audienceFor(String(profile.status ?? ""));
  const refusal = planRefusal(audience);
  if (refusal || !audience) return res.json(refusal);
  try {
    // `fresh: true` ignores the stored steps (used by the benchmark script).
    res.json(await buildPlan(profile, audience, { fresh: req.body?.fresh === true }));
  } catch (err) {
    res.status(502).json({ error: `Could not build the plan: ${(err as Error).message}` });
  }
});

// Called on each "Continue" in onboarding with the answers so far: the steps
// this student will most likely need are written now, in the background, so
// the plan is (mostly) ready when they finish. Answers at once.
planRouter.post("/api/plan/prepare", (req, res) => {
  res.status(202).json({ ok: true });
  const profile = withServerStatus(req.body?.profile ?? {});
  const audience = audienceFor(String(profile.status ?? ""));
  if (planRefusal(audience) || !audience) return;
  const answered: string[] = Array.isArray(req.body?.answered) ? req.body.answered.map(String) : [];
  preparePlan(profile, audience, answered).catch((err) =>
    console.warn(`Preparing a plan failed: ${(err as Error).message}`),
  );
});

// The same plan as a stream of JSON lines: first every step with the parts the
// rules decide (and any text already written), then each remaining step as the
// model finishes it. The app shows the plan from the first line on.
planRouter.post("/api/plan/stream", async (req, res) => {
  const profile = withServerStatus(req.body?.profile ?? {});
  const audience = audienceFor(String(profile.status ?? ""));
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  const send = (event: PlanEvent | { type: "error"; error: string } | { type: "done"; plan: unknown }) =>
    res.write(`${JSON.stringify(event)}\n`);
  const refusal = planRefusal(audience);
  if (refusal || !audience) {
    send({ type: "done", plan: refusal });
    return res.end();
  }
  try {
    await buildPlan(profile, audience, { fresh: req.body?.fresh === true, onEvent: send });
  } catch (err) {
    send({ type: "error", error: `Could not build the plan: ${(err as Error).message}` });
  }
  res.end();
});

// --- Feedback when a stop is completed (recalculate / short note) ------------
planRouter.post("/api/plan/feedback", async (req, res) => {
  // The citizenship group is always recomputed here, never trusted from the browser.
  const profile = withServerStatus(req.body?.profile ?? {});
  const completedTitle = String(req.body?.completedTitle ?? "").trim();
  const remaining: string[] = Array.isArray(req.body?.remaining)
    ? req.body.remaining.map((s: unknown) => String(s))
    : [];
  if (!completedTitle) return res.status(400).json({ error: "completedTitle is required." });
  if (!(await llmAvailable())) {
    return res.status(503).json({ error: aiUnreachable() });
  }

  let chunks: RetrievedChunk[] = [];
  try {
    chunks = await retrieve(`After completing: ${completedTitle}. What comes next?`, {
      status: String(profile.status ?? ""),
      k: 4,
    });
  } catch {
    // feedback can still work without context
  }

  const system = [
    "You are HelvetiStart. The student just completed a relocation step.",
    "In 1-2 short, encouraging sentences, confirm what this unlocks and what to focus on next.",
    "Use ONLY the CONTEXT if provided; do not invent specific figures, offices, or deadlines. No URLs needed.",
  ].join("\n");
  const user = `${
    chunks.length ? `CONTEXT:\n${buildContext(chunks)}\n\n---\n` : ""
  }Student profile:\n${summarizeProfile(
    profile,
  )}\n\nJust completed: "${completedTitle}".\nRemaining steps: ${
    remaining.join(", ") || "(unknown)"
  }\n\nGive the short feedback now.`;

  try {
    const raw = await chat(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      { temperature: 0.3 },
    );
    res.json({
      feedback: dropUnsupportedNumbers(
        stripThinking(raw),
        `${chunks.map((c) => c.text).join(" ")} ${summarizeProfile(profile)}`,
      ),
    });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

// --- Steps the student marked complete --------------------------------------
// By the plan step's id (e.g. "isa"), not its position: a step stays done when
// the plan is rebuilt after a profile change and steps move around.
db.exec(`
  CREATE TABLE IF NOT EXISTS step_progress (
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    step_id      TEXT NOT NULL,
    completed_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, step_id)
  );
`);

planRouter.get("/api/steps-done/:userId", (req, res) => {
  const rows = db
    .prepare("SELECT step_id FROM step_progress WHERE user_id = ? ORDER BY completed_at")
    .all(Number(req.params.userId)) as { step_id: string }[];
  res.json({ done: rows.map((r) => r.step_id) });
});

// Replaces the whole set (the app sends every step that is done).
planRouter.put("/api/steps-done/:userId", (req, res) => {
  const userId = Number(req.params.userId);
  if (!userExists(userId)) return res.status(404).json({ error: "User not found." });
  const done: string[] = Array.isArray(req.body?.done)
    ? [...new Set<string>(req.body.done.map((s: unknown) => String(s).slice(0, 200)))].slice(0, 100)
    : [];
  db.transaction(() => {
    // Keep the first completion time of steps that stay done.
    const keep = db.prepare("SELECT step_id FROM step_progress WHERE user_id = ?").all(userId) as { step_id: string }[];
    for (const { step_id } of keep) {
      if (!done.includes(step_id)) db.prepare("DELETE FROM step_progress WHERE user_id = ? AND step_id = ?").run(userId, step_id);
    }
    const insert = db.prepare("INSERT OR IGNORE INTO step_progress (user_id, step_id) VALUES (?, ?)");
    for (const id of done) insert.run(userId, id);
  })();
  res.json({ ok: true, done });
});
