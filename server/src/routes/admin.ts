// The team's tools for the knowledge base. No screen of the app uses them:
// they are called by hand (curl), by `npm run live:refresh` and by the live
// updater (deploy/). Testers can't reach them (site_gate.ts). Key facts are
// approved or rejected with `npm run facts` (scripts/facts-review.ts), followed
// by a restart, which rewrites the plan steps that use them.

import express from "express";
import { loadFacts } from "../facts.js";
import { ingestAll, recentSourceChanges } from "../knowledge.js";
import { aiUnreachable, llmAvailable } from "../llm.js";
import { runRefresh, stepsUsing } from "../refresh.js";

export const adminRouter = express.Router();

// Fetches the official sources (through the allow-list) and embeds them locally.
adminRouter.post("/api/ingest", async (req, res) => {
  if (!(await llmAvailable())) {
    return res.status(503).json({ error: `${aiUnreachable()} (Needed for embeddings.)` });
  }
  try {
    // `{ "only": ["source-id"] }` reads just those sources: for adding a new one
    // without fetching every page again. Key facts and plan steps are left as
    // they are; run a full ingest to refresh those.
    const only = Array.isArray(req.body?.only) ? req.body.only.map(String) : null;
    if (only) return res.json(await ingestAll(only));
    res.json(await runRefresh());
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// The key facts extracted from the official sources, with their quotes and
// review status. Only approved facts are used in answers and plans.
adminRouter.get("/api/kb/facts", (_req, res) => {
  res.json({ facts: loadFacts(null, { approvedOnly: false }) });
});

// Sources whose text changed at recent ingests, with the plan steps they feed.
adminRouter.get("/api/kb/changes", (_req, res) => {
  res.json({
    changes: recentSourceChanges().map((src) => ({ ...src, affectsSteps: stepsUsing(src) })),
  });
});
