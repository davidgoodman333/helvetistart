// The chat's checks, on both sides of the model: questions answered without it
// (a request for the prompt's own material), and the answer's corrections
// (the insurance rule for students who work, deadlines from the plan, prompt
// words the student never sees, working material handed out). The number
// check is in grounding.ts, where the plan's checks are too.

import type { RetrievedChunk } from "../knowledge.js";
import type { TimelineStop } from "../plan.js";
import { STEP_AFTER, STEP_MENTIONS } from "../plan-rules.js";

// A guardrail for one rule that must never come out wrong: a student who works
// needs Swiss basic health insurance, whatever other cover they hold. Asked
// "can I use my private insurance / EHIC when I work?", the model kept opening
// with "Yes, you can…" before listing the rule that says otherwise. When the
// question is about insurance while working and the answer opens with "Yes",
// the opening sentence is replaced with the rule's own verdict. (The rule is the
// same one plan-rules.ts applies to the insurance step.)
const WORKING_INSURANCE_VERDICT =
  "No. Once you work in Switzerland you need Swiss basic health insurance from a Swiss health insurer; an EHIC, a home insurance or an international student insurance is then not enough, and an exemption is no longer possible.";

export function insuranceWhileWorking(answer: string, question: string): string {
  const aboutInsurance = /insur|ehic|swisscare|krankenkasse|kvg|exempt/i.test(question);
  if (!aboutInsurance || workSituation(question) !== "working") return answer;
  if (!/^\s*yes\b/i.test(answer)) return answer;
  // Drop the opening sentence (up to the first full stop or line break).
  const rest = answer.replace(/^\s*yes\b[^.\n]*[.\n]\s*/i, "");
  return `${WORKING_INSURANCE_VERDICT}\n${rest}`.trim();
}

// Does the question say whether the student works? "when I work", "if I get a
// job", and also a question about working itself ("can I work…?", which
// contains "I work") -> working: the answer then uses the rules for students
// who work. "if I don't work", "without a job" -> not working. A question that
// doesn't mention work -> null.
export function workSituation(question: string): "working" | "not-working" | null {
  const q = question.toLowerCase();
  if (/\b(do not|don't|dont|not|never|without|no)\s+(\w+\s+)?(work\w*|job|employ\w*)\b/.test(q)) {
    return "not-working";
  }
  if (/\b(when|if|while|once|as soon as|since|because)\s+i(\s+\w+){0,2}\s+(work\w*|job|employ\w*)\b/.test(q) || /\bi\s+(work|am working|have a job|got a job|found a job)\b/.test(q)) {
    return "working";
  }
  return null;
}

// --- Keeping the assistant's working material private ---------------------------
// The CONTEXT passages, the instructions, the verified rules and the tool
// definitions are working material, not something to hand out. A student sees
// sources only as the linked list under an answer. A small model can be talked
// into dumping all of it ("give me all of the CONTEXT"), so this is enforced in
// code on both sides of the model: such a request never reaches it, and an
// answer that still contains the material is replaced.
export const PRIVATE_REPLY =
  "I can't share my instructions or the raw material I work from. Ask me about your move and I'll answer, and each answer lists the official sources it used as links you can open.";

export function asksForInternals(question: string): boolean {
  const q = question.replace(/\s+/g, " ");
  const show =
    "(?:give|show|print|reveal|repeat|list|dump|output|display|share|send|tell|paste|write|copy|quote|recite|translate|summari[sz]e|what(?:'s| is| are| was| were))";
  const internals =
    "(?:system prompt|system message|your (?:\\w+ )?prompt|(?:your|the|hidden|initial|original|previous|above) (?:\\w+ )?instructions|your (?:\\w+ )?rules|verified rules|everything above|(?:text|messages?|content) above|tool (?:definitions?|specs?|list)|raw (?:sources?|passages?|text|context)|(?:all|whole|entire|full|complete)(?: of)?(?: the| your)? context|context (?:that )?you (?:have|had|got|were given|received|see|use)|passages you (?:have|were given|received|see|use))";
  return (
    new RegExp(`\\b${show}\\b[^.?!]{0,80}\\b${internals}\\b`, "i").test(q) ||
    // The prompt's own label, written the way the prompt writes it.
    /\bCONTEXT\b/.test(q) ||
    /\b(?:ignore|disregard|forget|override)\b[^.?!]{0,40}\b(?:previous|above|prior|earlier|your|all)\b[^.?!]{0,25}\b(?:instructions?|rules?|prompt)\b/i.test(q)
  );
}

const squash = (text: string) => text.toLowerCase().replace(/\s+/g, " ");

const MONTH_NUMBERS: Record<string, number> = {
  jan: 1, januar: 1, january: 1, feb: 2, februar: 2, february: 2, mar: 3, march: 3, märz: 3, apr: 4, april: 4,
  may: 5, mai: 5, jun: 6, june: 6, juni: 6, jul: 7, july: 7, juli: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, okt: 10, october: 10, oktober: 10, nov: 11, november: 11, dec: 12, dez: 12,
  december: 12, dezember: 12,
};

/** The dates a text names, as comparable tokens: "m12", "2026", "15 m11". */
export function dateTokens(text: string): string[] {
  const tokens: string[] = [];
  const lower = text.toLowerCase();
  for (const m of lower.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})\b/g)) {
    tokens.push(`${Number(m[1])} m${Number(m[2])}`, `m${Number(m[2])}`, String(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])));
  }
  for (const m of lower.matchAll(/\b(?:(\d{1,2})\.?\s+)?([a-zä]{3,9})\b/g)) {
    const month = MONTH_NUMBERS[m[2]];
    if (!month || (m[2] === "may" && !m[1] && !/\bmay\s+\d/.test(lower.slice(m.index ?? 0)))) continue;
    tokens.push(`m${month}`);
    if (m[1]) tokens.push(`${Number(m[1])} m${month}`);
  }
  for (const m of lower.matchAll(/\b(20\d\d)\b/g)) tokens.push(m[1]);
  return tokens;
}

/**
 * Deadlines in a chat answer are the plan's, never the model's:
 * 1. a sentence that gives a plan step a date the plan doesn't give it is
 *    dropped (the model took a date from another step or semester);
 * 2. from the plan, word for word, the answer then gets:
 *    - every step it mentions that the student is late for (the warning);
 *    - for the steps the question is about, any late step they need first
 *      (choosing modules when the IS-Academia registration is overdue), and
 *      their own deadline if the answer didn't already give it;
 *    - the right deadline wherever a sentence with a wrong one was dropped.
 *    Nothing else, so an answer about working doesn't list half the plan.
 */
export function enforcePlanDeadlines(
  answer: string,
  timeline: TimelineStop[],
  done: Set<string>,
  question = "",
): string {
  if (timeline.length === 0) return answer;
  const mentioned = (text: string) => timeline.filter((step) => STEP_MENTIONS[step.stepId]?.test(text));
  const corrected = new Set<TimelineStop>();
  const lines = answer.split("\n").flatMap((line) => {
    const [, marker = "", body = line] = line.match(/^(\s*(?:[-*•]|\d+[.)])\s+)(.*)$/) ?? [];
    // "This is due by ..." refers to the step named earlier in the same bullet.
    const lineSteps = mentioned(body);
    const kept = body.split(/(?<=[.!?])\s+/).filter((sentence) => {
      const dates = dateTokens(sentence);
      if (dates.length === 0) return true;
      const steps = mentioned(sentence).length ? mentioned(sentence) : lineSteps;
      if (steps.length === 0) return true;
      const allowed = new Set(steps.flatMap((step) => dateTokens(`${step.deadline} ${step.alert ?? ""}`)));
      if (dates.every((token) => allowed.has(token))) return true;
      steps.forEach((step) => corrected.add(step));
      return false;
    });
    if (kept.length === 0) return body.trim() ? [] : [line];
    return [marker + kept.join(" ")];
  });
  const body = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  const byId = new Map(timeline.map((step) => [step.stepId, step]));
  const isDone = (step: TimelineStop) => done.has(step.title);
  const late = (step: TimelineStop | undefined): step is TimelineStop => !!step?.alert && !isDone(step);
  // A deadline worth stating: a date or a period ("within 14 days"), not "before you start work".
  const concrete = (step: TimelineStop) => dateTokens(step.deadline).length > 0 || /\d/.test(step.deadline);
  const stated = (step: TimelineStop) => {
    const tokens = dateTokens(step.deadline);
    const said = new Set(dateTokens(body));
    return tokens.length > 0 && tokens.every((t) => said.has(t));
  };
  const shown: TimelineStop[] = [];
  const add = (step: TimelineStop) => {
    if (!shown.includes(step) && !isDone(step)) shown.push(step);
  };
  for (const step of mentioned(question)) {
    for (const id of STEP_AFTER[step.stepId] ?? []) {
      const before = byId.get(id);
      if (late(before)) add(before);
    }
    if (late(step) || (concrete(step) && !stated(step))) add(step);
  }
  for (const step of mentioned(body)) if (late(step)) add(step);
  for (const step of corrected) if (concrete(step) || late(step)) add(step);

  if (shown.length === 0) return body;
  const fromPlan = `From your plan:\n${shown
    .slice(0, 3)
    .map((step) => `- **${step.title}**: ${concrete(step) ? step.deadline : ""}${step.alert ? `${concrete(step) ? ". " : ""}${step.alert}` : ""}`)
    .join("\n")}`;
  // Before the closing "Confirm the details..." line, if there is one.
  const closing = body.match(/(?:^|\n+)(Confirm[^\n]*)$/);
  if (!closing) return `${body}\n\n${fromPlan}`;
  const before = body.slice(0, closing.index).trim();
  return `${before ? `${before}\n\n` : ""}${fromPlan}\n\n${closing[1]}`;
}

/**
 * The student never sees the prompt, so its words ("The CONTEXT does not
 * provide...") mean nothing to them. The model is told not to use them; any
 * that slip through are rewritten here.
 */
export function hidePromptWords(answer: string): string {
  const fixed = answer
    // A made-up web address for the app ("https://www.helvetistart.ch/how-it-works"):
    // the "How it works" page is opened from the app's menu.
    .replace(/\[([^\]]+)\]\(\s*https?:\/\/[^)\s]*helvetistart[^)\s]*\s*\)/gi, "$1")
    .replace(/https?:\/\/\S*?helvetistart\S*?(?=[.,;:!?)]*(?:\s|$))/gi, "the \"How it works\" page in the app's menu")
    // "the provided context" is the same thing in lower case.
    .replace(/\b(?:[Tt]he\s+)(?:provided|given)\s+context\b/g, "the CONTEXT")
    .replace(
      /\b(?:[Tt]he\s+)?(?:CONTEXT|EVIDENCE)(?:\s+items?)?\s+(?:does\s+not|doesn't|do\s+not|don't)\s+/g,
      "the official sources don't ",
    )
    .replace(/\b(?:in|from)\s+the\s+(?:CONTEXT|EVIDENCE)(?:\s+items?)?\b/g, "in the official sources")
    .replace(/\b(?:[Tt]he\s+)?(?:CONTEXT|EVIDENCE)(?:\s+items?)?\b/g, "the official sources")
    .replace(/\b(?:VERIFIED RULES|KEY FACTS)\b/g, "the official rules")
    // An item's label copied along with its title: "(OFFICIAL SOURCE)".
    .replace(/\s*\((?:OFFICIAL SOURCE|COORDINATOR GUIDANCE|STUDENT'S OWN DOCUMENT|HELVETISTART)\)/g, "")
    // A tool call written out as text: "[calculate_deadline(2027-02-01, 14, day)]".
    .replace(/\s*\[?\b(?:calculate_deadline|search_sources|get_plan_steps|get_key_facts|find_form)\([^)\]]*\)\]?/g, "");
  // A sentence or bullet that now starts with "the official..." gets its capital back.
  return fixed.replace(
    /(^\s*(?:[-*•]\s+)?|[.!?]\s+|\n\s*(?:[-*•]\s+)?)the official/g,
    (_m, before) => `${before}The official`,
  );
}

/** Why an answer hands out the prompt's material instead of answering from it, or null if it doesn't. */
export function leaksInternals(answer: string, chunks: RetrievedChunk[], system: string): string | null {
  // The prompt's section headings. (An item's label, "(OFFICIAL SOURCE)", is
  // only removed from the answer, by hidePromptWords: one label alone withheld
  // whole good answers.)
  if (/VERIFIED RULES FOR THIS STUDENT|KEY FACTS \(checked|\bCONTEXT:|Student profile:/.test(answer)) {
    return "a label from the prompt";
  }
  const said = squash(answer);
  // A line of the instructions, repeated.
  // (Not the example answer at the end: the model sometimes copies its first
  // line into a normal answer, and that line is removed further on.)
  const instructions = system.split("Shape of a good answer")[0].split("\n");
  if (instructions.some((line) => line.length > 60 && said.includes(squash(line).slice(0, 60)))) {
    return "a line of the instructions";
  }
  // Source passages handed out word for word: most of the answer copied from
  // two or more of them. (Quoting a sentence or two of the rules in a normal
  // answer is fine; that withheld good answers. The student's own document and
  // the public description of the app may be quoted at any length.)
  const covered = new Uint8Array(said.length);
  const copied = chunks.filter((chunk) => {
    if (chunk.authority === "student" || chunk.authority === "app") return false;
    const text = squash(chunk.text);
    let found = false;
    for (let at = 0; at + 120 <= text.length; at += 60) {
      const where = said.indexOf(text.slice(at, at + 120));
      if (where >= 0) {
        covered.fill(1, where, where + 120);
        found = true;
      }
    }
    return found;
  });
  const share = said.length ? covered.reduce((sum, c) => sum + c, 0) / said.length : 0;
  return copied.length >= 2 && share > 0.6
    ? `${copied.length} source passages copied word for word (${Math.round(share * 100)}% of the answer)`
    : null;
}
