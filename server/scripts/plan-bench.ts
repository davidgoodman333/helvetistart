// Plan benchmark: runs fixed student scenarios through /api/plan, times them,
// and checks each plan against what the form catalogue and coordinator notes
// require. Run it before and after a change to see whether it helped.
//
// Each scenario is built twice: first with nothing stored (every step written
// by the model — the slowest a student can ever wait; it must stay under
// TARGET_SECONDS), then again from the stored steps (what most students get).
//
//   npm run bench                 (backend must be running on :3001)
//   npm run bench -- exchange     (only scenarios whose name contains "exchange")
//
// Expectations come from forms.ts scopes, knowledge/coordinator-*.md and the BFH
// International Office's material (knowledge/bfh/). Have a coordinator confirm
// them before trusting the scores.

export {}; // top-level await needs this file to be a module

import { Scenario, SCENARIOS, Topic } from "./plan-scenarios.js";

const API = process.env.API_BASE ?? "http://localhost:3001";

// A student should never wait longer than this for a complete plan. With the
// BFH section a plan has up to ~20 steps, so a plan written from nothing takes
// longer than the old 60 s; the skeleton still appears at once, and pre-writing
// (prewarmPlans) means most students never wait for the model at all.
const TARGET_SECONDS = Number(process.env.BENCH_TARGET_SECONDS ?? 120);

// How a step's title shows which topic it covers.
const TOPIC_PATTERNS: Record<Topic, RegExp> = {
  housing: /accommodation|housing|room|flat|place to (live|stay)/i,
  permit: /visa/i,
  registration: /^register with/i,
  insurance: /insurance|exempt/i,
  work: /\bwork|job|employ/i,
  bank: /bank/i,
  phone: /phone|sim\b|mobile/i,
  payroll: /payslip/i,
  "household-fee": /radio|serafe/i,
  "permit-renewal": /^renew/i,
  departure: /^deregister/i,
  budget: /budget/i,
  transport: /travelcard/i,
  "tax-letter": /tax office/i,
  isa: /IS-Academia/i,
  "welcome-days": /welcome days/i,
  modules: /modules/i,
  exams: /exams/i,
};

type Stop = {
  title: string;
  why?: string;
  personalisedBecause?: string;
  deadline?: string;
  formId?: string;
  sourceUrl?: string;
  sourceTitle?: string;
};
type PlanResponse = {
  stops?: Stop[];
  unsupported?: boolean;
  cached?: boolean;
  written?: number;
  error?: string;
};

async function requestPlan(profile: Record<string, string>, fresh: boolean) {
  const started = performance.now();
  const res = await fetch(`${API}/api/plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile, fresh }),
  });
  const data = (await res.json()) as PlanResponse;
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return { data, seconds: (performance.now() - started) / 1000 };
}

function check(s: Scenario, plan: PlanResponse): string[] {
  const failures: string[] = [];
  if (s.unsupported) {
    if (!plan.unsupported) failures.push("expected 'unsupported'");
    return failures;
  }
  const stops = plan.stops ?? [];
  if (stops.length === 0) return ["no stops"];
  const formIds = new Set(stops.map((st) => st.formId).filter(Boolean));
  const covers = (t: Topic) => stops.some((st) => TOPIC_PATTERNS[t].test(st.title));

  for (const f of s.forms ?? []) if (!formIds.has(f)) failures.push(`missing form ${f}`);
  for (const f of s.noForms ?? []) if (formIds.has(f)) failures.push(`wrong form ${f}`);
  for (const t of s.topics ?? []) if (!covers(t)) failures.push(`missing ${t} step`);
  for (const t of s.noTopics ?? []) if (covers(t)) failures.push(`unneeded ${t} step`);
  const text = stops
    .map((st) => [st.title, st.why, st.personalisedBecause, st.deadline].join(" "))
    .join(" ");
  for (const re of s.mentions ?? []) if (!re.test(text)) failures.push(`doesn't mention ${re}`);
  for (const re of s.noMentions ?? []) if (re.test(text)) failures.push(`mentions ${re}`);
  const unsourced = stops.filter((st) => !st.sourceTitle).length;
  if (unsourced) failures.push(`${unsourced} step(s) without a source`);
  const wrongSource = stops.filter((st) => s.noSources?.test(st.sourceTitle ?? ""));
  for (const st of wrongSource) failures.push(`"${st.title}" cites ${st.sourceTitle}`);
  const unexplained = stops.filter((st) => !st.personalisedBecause).length;
  if (unexplained) failures.push(`${unexplained} step(s) without a reason`);
  return failures;
}

const filter = process.argv[2] ?? "";
const scenarios = SCENARIOS.filter((s) => s.name.includes(filter));
let passed = 0;
let totalSeconds = 0;
let slowest = 0;
let storedSeconds = 0;

for (const s of scenarios) {
  try {
    // Nothing stored: the model writes every step.
    const { data, seconds } = await requestPlan(s.profile, true);
    totalSeconds += seconds;
    slowest = Math.max(slowest, seconds);
    const failures = check(s, data);
    if (seconds > TARGET_SECONDS) failures.push(`took longer than ${TARGET_SECONDS}s`);
    // Again from the stored steps: the checks must hold there too.
    const again = await requestPlan(s.profile, false);
    storedSeconds += again.seconds;
    if (!s.unsupported && !again.data.cached) failures.push("second request wasn't served from stored steps");
    if (failures.length === 0) passed++;
    const status = failures.length ? `FAIL  ${failures.join("; ")}` : "ok";
    console.log(
      `${s.name.padEnd(32)} ${seconds.toFixed(1).padStart(6)}s new ${again.seconds.toFixed(2).padStart(6)}s stored  ${status}`,
    );
    for (const st of data.stops ?? []) {
      console.log(`    - ${st.title}${st.formId ? `  [${st.formId}]` : ""}${st.deadline ? `  · ${st.deadline}` : ""}`);
    }
  } catch (err) {
    console.log(`${s.name.padEnd(32)}  ERROR ${(err as Error).message}`);
  }
}

const n = Math.max(scenarios.length, 1);
console.log(
  `\n${passed}/${scenarios.length} passed. Nothing stored: ${(totalSeconds / n).toFixed(1)}s average, ` +
    `${slowest.toFixed(1)}s slowest (target: under ${TARGET_SECONDS}s). ` +
    `From stored steps: ${(storedSeconds / n).toFixed(2)}s average.`,
);

// What the app does: read the plan as a stream. How long until the student
// sees their steps, and until every step's details are written?
const first = scenarios.find((s) => !s.unsupported);
if (first) {
  const started = performance.now();
  const res = await fetch(`${API}/api/plan/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile: first.profile, fresh: true }),
  });
  let shown = 0;
  let firstDetail = 0;
  const decoder = new TextDecoder();
  for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
    const text = decoder.decode(bytes, { stream: true });
    const now = (performance.now() - started) / 1000;
    if (!shown && text.includes('"type":"plan"')) shown = now;
    if (!firstDetail && text.includes('"type":"step"')) firstDetail = now;
  }
  const finished = (performance.now() - started) / 1000;
  console.log(
    `Streamed ${first.name} with nothing stored: steps on screen after ${shown.toFixed(2)}s, ` +
      `first details after ${firstDetail.toFixed(1)}s, complete after ${finished.toFixed(1)}s.`,
  );
}
