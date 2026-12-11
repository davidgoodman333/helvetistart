// Keeping the knowledge base current: the full refresh (re-read every source,
// re-check the forms, re-extract the key facts), used by POST /api/ingest
// (routes/admin.ts), and the daily schedule that starts it by itself.

import { extractFacts } from "./facts.js";
import { verifyForms } from "./forms.js";
import { ingestAll, kbStatus, markFullRefresh } from "./knowledge.js";
import { idleFor, llmAvailable } from "./llm.js";
import { prewarmPlans } from "./plan.js";
import { STEP_TOPICS } from "./plan-rules.js";

// Which plan steps draw evidence from a source. Coordinator notes feed them all.
export function stepsUsing(src: { id: string; topic: string }): string[] {
  const coordinator = src.id.startsWith("coordinator-");
  return Object.entries(STEP_TOPICS)
    .filter(([, topics]) => coordinator || topics.some((t) => t === src.topic))
    .map(([id]) => id);
}

// The full refresh: re-read every source from the live sites, re-check the
// forms and re-extract the key facts. Used by POST /api/ingest and by the
// daily schedule below. Only one runs at a time.
let refreshing: ReturnType<typeof refreshKnowledge> | null = null;

async function refreshKnowledge() {
  const summary = await ingestAll();
  // A run where most pages failed (e.g. offline) doesn't count, so the hourly
  // check tries again instead of waiting a day.
  const failed = summary.perSource.filter((s) => !s.ok).length;
  if (failed < summary.perSource.length / 2) markFullRefresh();
  const forms = await verifyForms();
  // A changed source can change what its plan steps should say: list them so
  // a coordinator can check the new text (and the rules, if the law changed).
  const changed = summary.changed.map((src) => ({ ...src, affectsSteps: stepsUsing(src) }));
  if (changed.length) {
    console.warn(`Sources changed since last ingest: ${changed.map((c) => c.id).join(", ")}`);
  }
  // Key facts are re-extracted from the fresh sources; a changed figure is
  // reported for review ("6 months -> 3 months"). Until it is approved, the
  // changed fact is not used in answers or plans.
  const facts = await extractFacts();
  if (facts.changed.length) {
    console.warn(`Key facts changed: ${facts.changed.map((c) => `${c.id}: ${c.from} -> ${c.to}`).join("; ")}`);
  }
  // New source text means new evidence: write the plan steps for it now, in
  // the background, rather than while the next student waits.
  void prewarmPlans();
  return { ...summary, changed, forms, facts };
}

export function runRefresh() {
  refreshing ??= refreshKnowledge().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Whether a full refresh is running now (for the live copy's updater, live_status.ts). */
export const refreshRunning = () => refreshing !== null;

// --- Scheduled refresh --------------------------------------------------------
// The sources are re-read once they are older than SOURCE_REFRESH_HOURS
// (default 24; 0 turns it off). The age is checked every 15 minutes, rather
// than on a fixed 24-hour timer, so a laptop that was asleep or a server that
// was restarted still catches up. Skipped while Ollama isn't running.
//
// A refresh keeps the local model busy for a long time (re-reading every key
// fact, then re-writing the plan steps whose sources changed), which makes a
// laptop slow. So it only starts once nobody has used the app for a while,
// never right at start-up, when someone is about to use it.
export const REFRESH_HOURS = Number(process.env.SOURCE_REFRESH_HOURS ?? 24);
const REFRESH_WHEN_IDLE_MS = 10 * 60 * 1000;

export async function refreshIfStale() {
  if (!(REFRESH_HOURS > 0) || refreshing) return;
  if (idleFor() < REFRESH_WHEN_IDLE_MS) return; // someone is using the app: try again later
  const { lastFullRefresh } = kbStatus();
  // SQLite's datetime('now') is UTC without a zone marker.
  const ageHours = lastFullRefresh
    ? (Date.now() - Date.parse(`${lastFullRefresh.replace(" ", "T")}Z`)) / 3_600_000
    : Infinity;
  if (ageHours < REFRESH_HOURS) return;
  if (!(await llmAvailable())) return;
  console.log(`Sources last fully refreshed ${lastFullRefresh ?? "never"}: refreshing from the official sites...`);
  try {
    const result = await runRefresh();
    const failed = result.perSource.filter((s) => !s.ok).length;
    console.log(
      `Sources refreshed: ${result.perSource.length - failed} read, ${failed} failed, ` +
        `${result.changed.length} changed, ${result.facts.changed.length} key facts to review.`,
    );
  } catch (err) {
    console.error(`Scheduled source refresh failed: ${(err as Error).message}`);
  }
}
