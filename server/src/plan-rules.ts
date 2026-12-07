// Which steps a student's plan contains, in what order, and which form each one
// links to. These decisions are made here, in code, from the onboarding
// answers — not by the AI. The AI only writes each step's text (see /api/plan).
//
// Rules decide STRUCTURE only. They never state facts such as hour limits,
// deadlines or fees: those change with the law, so they come from the sources
// (official pages, BFH's own material and coordinator notes), and a re-ingest
// picks up a change. A brief says WHAT to explain; the evidence says what it is.
// BFH Business School's own dates (IS-Academia, Welcome Days, exams) come from
// bfh-calendar.ts, the one file the International Office's dates live in.
//
// Two more things are decided here because the rules know them exactly and the
// model would only guess: WHY a step is in this student's plan (`reason`, built
// from the answer that put it there) and roughly how long it takes (`time`, a
// coordinator's estimate, not a rule).
//
// The plan has two sections, as the coordinators asked in the interview
// (Dec 2026): settling in Switzerland, and BFH Business School's own steps
// (the Incoming Exchange Student Journey handbook). Within each phase the
// steps keep the order they are added in.
//
// The rules follow knowledge/coordinator-*.md, knowledge/bfh/*.md and the
// scopes in forms.ts. The benchmark (npm run bench) checks plans against the
// same expectations.

import { institutionFor, type Topic } from "./sources.js";
import {
  monthsBefore,
  semesterFor,
  Semester,
  VISA_LATEST_MONTHS,
  VISA_START_MONTHS,
} from "./bfh-calendar.js";

type Profile = Record<string, unknown>;

export type Section = "switzerland" | "bfh";

export type PlanStep = {
  id: string;
  phase: string;
  /** Settling in Switzerland, or BFH Business School's own procedures. */
  section: Section;
  title: string;
  /** Search query for this step's evidence. */
  query: string;
  /** Source topics the evidence may come from (coordinator notes are always included). */
  topics: Topic[];
  /** What the AI's text for this step must cover, given this student's answers. */
  brief: string;
  /** Shown if the AI returns nothing usable for this step. */
  fallbackWhy: string;
  /** Curated form id from forms.ts, or undefined for no form. */
  formId?: string;
  /** Why this step is in THIS student's plan: the answer that put it there. */
  reason: string;
  /** Rough effort, a coordinator's estimate (not a rule). */
  time: string;
  /**
   * Profile answers the step's text depends on, beyond what the brief already
   * says. Only these are shown to the model for this step, so two students who
   * differ elsewhere share the same written step (see plan.ts).
   */
  uses?: string[];
  /**
   * Key facts (facts.ts) that state this step's deadline, most specific first.
   * An approved one sets the deadline in code instead of leaving it to the model.
   */
  deadlineFacts?: string[];
  /** What the deadline counts from. Only "arrival" can be turned into a date. */
  deadlineFrom?: "arrival" | "job-start";
  /**
   * A date or period from BFH's calendar or the visa lead time, worked out
   * here from the arrival date. It is shown as the step's deadline and wins
   * over any other. Never shown to the model, so the written text stays
   * shared between semesters.
   */
  fixedDeadline?: string;
  /** Shown prominently when the student is late for this step (depends on today's date). */
  alert?: string;
  /** Where rules depend on the person and change fast (visa, work, insurance): confirm officially. */
  caution?: string;
  /** Order within its phase: lower comes first (default 0). */
  rank?: number;
  /**
   * Nothing is brought or sent for this step, so no "Bring with you" list
   * (the model otherwise lists things like "SWITCH edu-ID" or "budget breakdown").
   */
  noDocuments?: boolean;
};

// BFH's material gives one semester's exact dates (autumn 2026); a student
// starting in another semester must not be given them. Their own dates are
// shown with the step (fixedDeadline), so the text stays date-free.
const NO_DATES = "Don't state any dates: this student's dates are shown with the step.";

/**
 * Steps that must be done before another. When the later step comes up in the
 * chat and the earlier one is late, the chat says so (a module can't be chosen
 * without the IS-Academia account whose deadline has passed).
 */
export const STEP_AFTER: Record<string, string[]> = {
  // Registering needs a Swiss address (coordinator notes).
  registration: ["housing"],
  // Course registrations are made on IS-Academia (knowledge/bfh/journey.md).
  modules: ["isa"],
  "module-check": ["isa", "modules"],
};

/**
 * How a question or an answer refers to each step. The chat uses it to find the
 * steps a question is about, and to check every deadline an answer gives for a
 * step against the student's plan.
 */
export const STEP_MENTIONS: Record<string, RegExp> = {
  housing: /\b(accommodation|housing|flat|apartment|student lodge|rental (agreement|contract))\b/i,
  budget: /\b(budget|proof of (funds|financial means)|living costs?|cost of living)\b/i,
  permit: /\b(visa|entry permit)\b/i,
  registration: /\bregist\w*\b[^.\n]{0,40}\b(city|municipality|commune|residents|migration office)\b|\bresidence permit\b|\bL permit\b|\bB permit\b/i,
  phone: /\b(phone (number|plan)|sim card|mobile (plan|number|provider))\b/i,
  insurance: /\b(health insurance|insurer|exemption|krankenkasse|EHIC|basic insurance)\b/i,
  transport: /\b(travelcard|half[- ]fare|libero|SBB|GA travelcard|transport pass)\b/i,
  work: /\b(work(ing)? (while|during|in switzerland|hours)|part-time job|student job|work permit)\b/i,
  bank: /\b(bank account|bank|TWINT)\b/i,
  payroll: /\b(pay ?slip|payroll|tax at source|salary)\b/i,
  "household-fee": /\b(serafe|radio and tv|household fee)\b/i,
  "tax-letter": /\btax (letter|return|form|declaration)\b/i,
  "permit-renewal": /\b(renew\w*|extend\w*)\b[^.\n]{0,30}\bpermit\b/i,
  departure: /\b(deregist\w*|leav(e|ing) switzerland|moving away)\b/i,
  isa: /\bIS-?Academia\b|\bIS-A\b/i,
  "name-card": /\b(name card|international family)\b/i,
  semp: /\b(SEMP|mobility grant)\b/i,
  modules: /\b(modules?|learning agreement|module selection)\b/i,
  "bfh-account": /\b(BFH account|edu-?ID|campus app|multi-factor)\b/i,
  "welcome-days": /\bwelcome days?\b/i,
  "module-check": /\b(moodle|(add|drop)\w* (a )?modules?)\b/i,
  exams: /\bexams?\b/i,
  "leaving-bfh": /\b(transcript of records|end of (your )?stay|confirmation of stay)\b/i,
};

/** Phases in time order. Steps are shown grouped by phase, in this order. */
export const PHASES = [
  "Before you arrive",
  "First two weeks",
  "First three months",
  "Before you start a job",
  "Settling in",
  "During the semester",
  "Each year",
  "Before you leave",
];

/** Source topics each step draws its evidence from (coordinator notes always count). */
export const STEP_TOPICS: Record<string, Topic[]> = {
  housing: ["housing"],
  // Living costs (BFH money note) and the proof of funds (BFH visa note).
  budget: ["bank", "visa"],
  permit: ["visa", "registration"],
  registration: ["registration", "visa"],
  // A phone number has no official rule behind it: the evidence is the
  // coordinator notes only. (A university page that merely mentions a phone
  // made the model drift into other subjects.)
  phone: ["phone"],
  insurance: ["insurance"],
  transport: ["transport"],
  // Hour limits for students sit on study-stay (registration) and university (general) pages.
  work: ["work", "registration", "general"],
  // BFH's list of banks for students, plus the coordinator notes.
  bank: ["bank"],
  payroll: ["tax", "social-insurance"],
  "household-fee": ["household-fee"],
  "tax-letter": ["tax"],
  "permit-renewal": ["registration", "visa"],
  departure: ["departure", "registration", "general"],
  // BFH Business School's own steps.
  isa: ["academic"],
  "name-card": ["academic"],
  semp: ["academic"],
  modules: ["academic"],
  "bfh-account": ["campus", "academic"],
  "welcome-days": ["academic", "campus"],
  "module-check": ["academic"],
  exams: ["academic"],
  "leaving-bfh": ["academic", "campus"],
};

// Shown on steps whose rules depend on the person and change quickly. The
// coordinators asked for this explicitly: "always say that this is just
// information and that you still need to check the official information".
const VISA_CAUTION =
  "Visa rules depend on your nationality and can change, and the procedure can take longer than planned. Confirm everything with the Swiss embassy or consulate.";
const WORK_CAUTION =
  "Work rules depend on your permit and can change. Check the official page before you start a job, and ask the migration office first if you want to work more than allowed.";
const INSURANCE_CAUTION =
  "The canton's Social Insurance Office decides on every exemption case by case. Your result in the online tool is what counts.";

const answer = (profile: Profile, key: string) =>
  typeof profile[key] === "string" ? (profile[key] as string) : "";

const EHIC = "European Health Insurance Card (EHIC)";

/** "2026-08-24" -> "24 Aug 2026"; anything else -> "". */
export function formatDate(iso: string): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "7–11 Sep 2026" for two dates in the same month, else "28 Sep – 2 Oct 2026". */
function formatRange(startIso: string, endIso: string): string {
  const start = formatDate(startIso);
  const end = formatDate(endIso);
  if (!start || !end) return start || end;
  const [sd, sm, sy] = start.split(" ");
  const [ed, em, ey] = end.split(" ");
  if (sy === ey && sm === em) return `${sd}–${ed} ${em} ${ey}`;
  if (sy === ey) return `${sd} ${sm} – ${ed} ${em} ${ey}`;
  return `${start} – ${end}`;
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Build the ordered list of steps. EU/EFTA and non-EU students differ in
 * structure: non-EU students apply for a visa before travelling, use a
 * different registration form, and the EHIC doesn't apply to them.
 * `today` decides the late-step warnings only; it never changes the steps.
 */
export function planSteps(
  profile: Profile,
  audience: "eu" | "non-eu",
  today: Date = new Date(),
): PlanStep[] {
  const degree = answer(profile, "degree");
  const municipality = answer(profile, "municipality");
  const housing = answer(profile, "housingStatus");
  const work = answer(profile, "plansToWork");
  const coverage = answer(profile, "healthCoverage");
  const stay = answer(profile, "stayLength");
  const university = answer(profile, "university");
  const arrivalIso = answer(profile, "arrival");
  const age = Number(answer(profile, "age"));

  const nonEu = audience === "non-eu";
  const group = nonEu ? "non-EU/EFTA" : "EU/EFTA";
  const isExchange = degree === "Exchange semester";
  const isDoubleDegree = degree === "Double degree";
  // The handbook's journey is for incoming exchange and double degree students.
  const incoming = isExchange || isDoubleDegree;
  const kind = isExchange ? "exchange" : isDoubleDegree ? "double degree" : "degree";
  const atBfh = institutionFor(university) === "bfh";
  const inCityOfBern = municipality === "City of Bern";
  const working = work === "Yes";
  const maybeWorking = work === "Yes" || work === "Not sure yet";
  // The EHIC only covers EU/EFTA citizens, so for non-EU students it isn't home cover.
  const hasHomeCover = nonEu
    ? coverage === "Private international insurance"
    : coverage !== "" && coverage !== "None / not sure";
  const homeCover = nonEu ? "their private insurance from home" : "home cover such as an EHIC";
  const shortStay = stay === "Up to 3 months";
  const longStay = stay === "Longer than a year";
  const twoSemesters = stay === "Two semesters (about 10–12 months)";
  const arrival = formatDate(arrivalIso);
  const todayIso = isoDay(today);
  const notYetArrived = arrival !== "" && todayIso < arrivalIso;
  const under25 = Number.isFinite(age) && age > 0 ? age < 25 : undefined;
  const semester: Semester | undefined = semesterFor(arrivalIso);
  const beforeSemester = semester ? todayIso < semester.welcomeStart : false;

  // Visa lead time (bfh-calendar.ts): start 4 months before arrival, apply at
  // the latest 3 months before.
  const visaStart = arrival ? monthsBefore(arrivalIso, VISA_START_MONTHS) : "";
  const visaLatest = arrival ? monthsBefore(arrivalIso, VISA_LATEST_MONTHS) : "";
  const visaAlert = !nonEu || !notYetArrived
    ? undefined
    : todayIso > visaLatest
      ? `Your arrival is less than ${VISA_LATEST_MONTHS} months away. Contact the Swiss embassy or consulate today: the visa can take longer than the time you have left.`
      : todayIso > visaStart
        ? `Start now: BFH recommends applying ${VISA_LATEST_MONTHS}–${VISA_START_MONTHS} months before you arrive.`
        : undefined;

  const steps: PlanStep[] = [];
  const push = (step: Omit<PlanStep, "section"> & { section?: Section }) =>
    steps.push({ section: "switzerland", ...step });

  // ── In Switzerland ─────────────────────────────────────────────────────────

  // Housing comes first: a visa application needs a rental agreement, and
  // registering needs an address.
  if (housing !== "Already arranged") {
    push({
      id: "housing",
      phase: "Before you arrive",
      title: "Find accommodation",
      query: "finding accommodation, a room or flat as a student in Bern: student lodges, shared flats",
      topics: STEP_TOPICS.housing,
      brief: nonEu
        ? "Students arrange housing themselves; BFH has no campus housing. The visa application needs a rental agreement, so this comes first. Explain the options the evidence gives (student lodges, platforms) and that they must book early."
        : "Students arrange housing themselves; BFH has no campus housing. A confirmed address is needed to register, so start early. Explain the options the evidence gives (student lodges, platforms) and that they must book early.",
      fallbackWhy: nonEu
        ? "Your visa application needs a rental agreement, so find accommodation first."
        : "You need a Swiss address before you can register with your municipality.",
      formId: atBfh ? "bfh-housing" : undefined,
      reason: nonEu
        ? "You're still looking for a place to live, and your visa application needs a rental agreement."
        : "You told us you're still looking for a place to live.",
      time: "A few weeks",
      // A visa needs the rental agreement, so the visa's latest date is this step's too.
      fixedDeadline: nonEu && visaLatest ? `Before your visa: by ${formatDate(visaLatest)}` : undefined,
      alert: nonEu && visaAlert ? "Your visa application needs a rental agreement: secure accommodation now." : undefined,
    });
  }

  // Living costs surprise many students (coordinators); non-EU students also
  // need proof of funds for the visa and permit.
  push({
    id: "budget",
    phase: "Before you arrive",
    title: nonEu ? "Plan your budget and proof of funds" : "Plan your budget",
    query: nonEu
      ? "proof of sufficient financial means for the visa and residence permit per month, bank statement or sponsor letter; monthly living costs for a student in Bern"
      : "monthly living costs for a student in Bern: rent, food, insurance, transport; personal liability insurance",
    topics: STEP_TOPICS.budget,
    brief: nonEu
      ? "The student is not an EU/EFTA citizen. Explain the proof of sufficient financial means the visa and residence permit need (the minimum per month and which documents count, from the evidence) and that it is best handed in with the visa application. Then give the typical monthly living costs in Bern from the evidence."
      : "Give the typical monthly living costs in Bern from the evidence, so the student can plan before arriving, and that personal liability insurance is recommended but not compulsory. Mention proof of financial means only as the evidence states it (it does not apply to Erasmus/SEMP students).",
    fallbackWhy: "Switzerland is expensive: work out your monthly budget before you arrive.",
    reason: nonEu
      ? "You are not an EU/EFTA citizen, so your visa and permit need proof that you can pay for your stay."
      : "Many students are surprised by Swiss living costs; plan them before you come.",
    time: "1 hour",
    noDocuments: true,
  });

  // Non-EU students apply for their visa (if their nationality needs one) before they travel.
  if (nonEu) {
    push({
      id: "permit",
      phase: "Before you arrive",
      title: "Check visa requirements and apply for your visa",
      query:
        "non-EU student applying for a visa and residence permit for studies at the Swiss embassy or consulate before entry: when to apply, documents (rental agreement, financial proof) and processing time",
      topics: STEP_TOPICS.permit,
      brief:
        "The student is not an EU/EFTA citizen, so they must check whether their nationality needs a visa and apply before travelling, right after their Letter of Acceptance. Explain where to apply, how long before arrival to apply (from the evidence), which documents are needed (including the rental agreement and proof of financial means), and what changes if they already hold a Schengen residence permit or D visa. Whether their nationality needs a visa comes only from the evidence; if it doesn't say, tell them to check with the Swiss representation.",
      fallbackWhy: "As a non-EU student you need a permit for your studies before you travel to Switzerland.",
      formId: "eda-representations",
      reason: `You are not an EU/EFTA citizen, so your visa has to be arranged before you travel${arrival ? ` (you plan to arrive on ${arrival})` : ""}.`,
      time: "3–4 months",
      fixedDeadline: visaLatest ? `Apply by ${formatDate(visaLatest)}` : undefined,
      alert: visaAlert,
      caution: VISA_CAUTION,
    });
  }

  // Registration with the municipality. In the City of Bern it is online, and
  // EU/EFTA students ideally do it before they arrive (BFH residence permit
  // sheet; coordinators). Everyone else registers after arriving.
  const registrationForm = !inCityOfBern
    ? undefined
    : nonEu
      ? "bern-thirdcountry-registration"
      : isExchange
        ? "bern-exchange-registration"
        : "bern-eu-student-registration";
  const registerBeforeArrival = inCityOfBern && !nonEu;
  push({
    id: "registration",
    phase: registerBeforeArrival ? "Before you arrive" : "First two weeks",
    title: inCityOfBern
      ? registerBeforeArrival
        ? "Register with the City of Bern online"
        : "Register with the City of Bern"
      : "Register with your municipality",
    query: `registering with the municipality and applying for the residence permit as a ${group} student: online registration, appointment, biometric data, AHV number, fee`,
    topics: STEP_TOPICS.registration,
    brief: [
      inCityOfBern
        ? nonEu
          ? "After arriving, register with the City of Bern using its registration for non-EU/EFTA nationals, within the deadline the evidence gives; explain the steps after submitting (confirmation, the appointment with biometric data where they get their AHV number, the fee for non-EU/EFTA nationals, the permit by post)."
          : `Register online with the City of Bern's form for ${isExchange ? "exchange" : "EU/EFTA"} students, ideally before arriving and at the latest within the deadline after arrival the evidence gives; this also starts the residence permit. Explain the steps after submitting (confirmation, the appointment with biometric data where they get their AHV number, the fee for EU/EFTA nationals — never the higher non-EU/EFTA fee — and the permit by post).`
        : municipality === "Not sure yet"
          ? "Register with the municipality where you end up living; it isn't known yet, so don't name one."
          : "Register in person with the municipality in the canton of Bern where you live (not the City of Bern), within the deadline the evidence gives, and say which documents to bring according to the evidence.",
      "The AHV number they receive is needed for the health insurance online tool.",
      shortStay &&
        "The student has a short stay: explain whether and how the evidence says short stays must register; if it doesn't say, tell them to check with the municipality.",
    ]
      .filter(Boolean)
      .join(" "),
    fallbackWhy: "Registering where you live after arriving is required.",
    formId: registrationForm,
    reason: inCityOfBern
      ? registerBeforeArrival
        ? `You'll live in the City of Bern as an EU/EFTA ${kind} student, so you can register online, ideally before you arrive.`
        : "You'll live in the City of Bern as a non-EU/EFTA student; you register after you arrive."
      : municipality === "Not sure yet"
        ? "You don't know yet where you'll live; you register with whichever municipality that turns out to be."
        : "You'll live outside the City of Bern, so you register in person with your own municipality.",
    time: "About 1 hour",
    deadlineFacts: ["registration-deadline"],
    deadlineFrom: "arrival",
  });

  // A Swiss number: optional if a home plan works here; students from outside
  // Europe usually need one; TWINT needs one (coordinators).
  push({
    id: "phone",
    phase: "First two weeks",
    title: nonEu ? "Get a Swiss phone number" : "Get a Swiss phone number (if you need one)",
    query: "getting a Swiss phone number or prepaid SIM card as a student; roaming; TWINT",
    topics: STEP_TOPICS.phone,
    brief: nonEu
      ? "Explain why a local number helps (registrations, landlords, banks, TWINT) and the simplest way to get one for this stay."
      : "Explain that a Swiss number may not be needed if their phone plan from home already works in Switzerland, when one helps (offices, landlords, banks, TWINT), and the simplest way to get one.",
    fallbackWhy: "A Swiss number makes registrations, landlords and banking easier.",
    reason: nonEu
      ? "Students from outside Europe usually need a Swiss number: offices, landlords and banks ask for one."
      : "Your phone plan may already work here; a Swiss number still helps with offices, landlords, banks and TWINT.",
    time: "30 minutes",
    noDocuments: true,
  });

  // Health insurance. Every student in the canton of Bern uses the canton's
  // online tool within three months (BFH health insurance sheet). Working in
  // Switzerland makes Swiss basic insurance compulsory (federal health
  // insurance law), so working, like having no home cover, rules out the
  // exemption. Deadlines come from the sources.
  const onlineTool =
    "Every student must use the canton of Bern's online tool within the deadline the evidence gives, whatever their insurance; it needs the AHV number from registration.";
  if (!hasHomeCover) {
    push({
      id: "insurance",
      phase: "First three months",
      title: "Get Swiss health insurance",
      query: "compulsory Swiss basic health insurance for students who are not insured at home; the canton's online tool",
      topics: STEP_TOPICS.insurance,
      brief: `The student has no home cover${nonEu ? " that counts (the EHIC is only for EU/EFTA citizens)" : ""} or isn't sure, so they can't count on an exemption. ${onlineTool} Explain that they need Swiss basic health insurance (or must first confirm their home cover), how to compare insurers, the deadline for taking it out, and what happens if they miss it.`,
      fallbackWhy: "Health insurance is compulsory for people living in Switzerland.",
      formId: "asv-online-tool",
      reason: nonEu && coverage === EHIC
        ? "You chose the EHIC, but it only covers EU/EFTA citizens, so it can't replace Swiss insurance for you."
        : "You told us you have no health cover from home, or aren't sure.",
      time: "1–2 hours",
      deadlineFacts: ["insurance-deadline"],
      deadlineFrom: "arrival",
      caution: INSURANCE_CAUTION,
    });
  } else if (working) {
    push({
      id: "insurance",
      phase: "First three months",
      title: "Take out Swiss health insurance",
      query: "compulsory Swiss basic health insurance when taking up work in Switzerland",
      topics: STEP_TOPICS.insurance,
      brief: `The student will work in Switzerland, which makes Swiss basic health insurance compulsory even with ${homeCover}, so they cannot be exempted. ${onlineTool} Explain the deadline for taking it out, from when it applies, and what happens if they miss it. Never say they are exempt.`,
      fallbackWhy: "Working in Switzerland makes Swiss basic health insurance compulsory.",
      formId: "asv-online-tool",
      reason: "You plan to work in Switzerland, and a job ends the option of staying on your home insurance.",
      time: "1–2 hours",
      // Counted from the start of the job, which isn't known: no date.
      deadlineFacts: ["insurance-deadline"],
      deadlineFrom: "job-start",
      caution: INSURANCE_CAUTION,
    });
  } else if (maybeWorking) {
    push({
      id: "insurance",
      phase: "First three months",
      title: "Use the online tool and apply for an exemption",
      query: "exemption from Swiss compulsory health insurance for students through the canton's online tool, and what changes when taking up work",
      topics: STEP_TOPICS.insurance,
      brief: `The student has ${homeCover} but may work. ${onlineTool} Explain both cases: while not working they can apply there for the exemption${nonEu ? " if their insurer confirms what the evidence requires" : ""}; if they take a job, Swiss basic health insurance becomes compulsory, with the deadline for taking it out and what happens if they miss it.`,
      fallbackWhy: "You can stay on your home insurance only while you don't work in Switzerland.",
      formId: "asv-online-tool",
      reason: "You have cover from home but may take a job, and a job would change which insurance you need.",
      time: "1–2 hours",
      deadlineFacts: ["exemption-deadline", "insurance-deadline"],
      deadlineFrom: "arrival",
      caution: INSURANCE_CAUTION,
    });
  } else {
    push({
      id: "insurance",
      phase: "First three months",
      title: "Use the online tool and apply for an exemption",
      query: "exemption from Swiss compulsory health insurance for students insured in their home country, through the canton's online tool",
      topics: STEP_TOPICS.insurance,
      brief: `The student has ${homeCover} and won't work, so they can normally be exempted from Swiss compulsory health insurance. ${onlineTool} Explain applying for the exemption there${nonEu ? " and what their insurer must confirm (per the evidence)" : ""}, and the deadline.`,
      fallbackWhy: "Without an exemption you would have to take out Swiss health insurance.",
      formId: "asv-online-tool",
      reason: "You have health cover from home and don't plan to work, so you can ask to keep it.",
      time: "1–2 hours",
      deadlineFacts: ["exemption-deadline", "insurance-deadline"],
      deadlineFrom: "arrival",
      caution: INSURANCE_CAUTION,
    });
  }

  // Getting around: public transport questions are among the most common
  // after arrival (coordinators). Prices differ for people under 25.
  push({
    id: "transport",
    phase: "First two weeks",
    title: "Choose a travelcard",
    query: "travelcards for students in Bern: Half Fare Travelcard, Libero monthly pass, GA Night, SwissPass, prices",
    topics: STEP_TOPICS.transport,
    brief: `${
      under25 === true
        ? "The student is under 25. Explain the travelcards the evidence recommends for exchange students (the Half Fare Travelcard, the Libero monthly pass for Bern and the GA Night) with the prices for people under 25"
        : under25 === false
          ? "The student is 25 or older. Explain the travelcards the evidence recommends for exchange students (the Half Fare Travelcard and the Libero monthly pass for Bern) with the adult prices"
          : "Explain the travelcards the evidence recommends for exchange students (the Half Fare Travelcard, the Libero monthly pass for Bern, and the GA Night for people under 25) with their prices"
    }, what the SwissPass needs, and that the Half Fare Travelcard renews automatically unless cancelled.`,
    fallbackWhy: "A travelcard makes daily travel in Bern and trips around Switzerland much cheaper.",
    reason:
      under25 === true
        ? "You're under 25, so the cheaper youth travelcards apply to you."
        : "You'll travel to BFH every day; a travelcard costs much less than single tickets.",
    time: "30 minutes",
  });

  // Work and a bank account only matter if the student will work.
  if (maybeWorking) {
    push({
      id: "work",
      phase: "Before you start a job",
      title: "Check the rules for working",
      query: nonEu
        ? "foreign students from non-EU countries working part-time while studying: months after the start of the course, hours per week, employer application and cantonal approval"
        : "can I work during my studies as an EU/EFTA student: hours per week during the semester and in the holidays",
      topics: STEP_TOPICS.work,
      brief: nonEu
        ? "The student is not an EU/EFTA citizen. Explain from when after the start of their studies they may work, the weekly hour limit during the semester, what conditions apply to working more during semester breaks, and the approvals needed before starting (university, employer's application, cantonal authority). Compare that waiting period with their length of stay, and say plainly if they likely can't work during it. Never say they can start right away. Starting a job makes Swiss basic health insurance compulsory (see the insurance step)."
        : "Explain how many hours a week EU/EFTA students may work during the semester and during semester breaks, and what to check before taking up a job. Starting a job makes Swiss basic health insurance compulsory (see the insurance step).",
      fallbackWhy: nonEu
        ? "As a non-EU student you need approval before you take a job, and limits apply."
        : "There are limits on how much you may work while studying; check them before taking a job.",
      // Non-EU: the employer's application to the canton, wherever they live.
      formId: nonEu ? "awi-job-start" : inCityOfBern ? "bern-work-permits" : undefined,
      reason: working
        ? "You told us you plan to work in Switzerland."
        : "You told us you might work in Switzerland.",
      time: "1–2 hours",
      // The waiting period is compared with how long the student stays.
      uses: nonEu ? ["stayLength"] : undefined,
      caution: WORK_CAUTION,
    });
  }
  if (working) {
    push({
      id: "bank",
      phase: "Settling in",
      title: "Open a Swiss bank account",
      query: "opening a Swiss bank account as a student and receiving a salary; banks for students in Bern; TWINT",
      topics: STEP_TOPICS.bank,
      brief: "Explain when a Swiss account is needed, which banks the evidence lists for students and what opening one involves, and that with it (and a Swiss number) they can use TWINT.",
      fallbackWhy: "You'll need a Swiss account to receive your salary.",
      reason: "You plan to work, and a Swiss salary is paid into a Swiss account.",
      time: "About 1 hour",
    });
    // What comes off a Swiss salary. The figures come from the AHV/IV leaflets
    // and the tax administrations, never from here.
    push({
      id: "payroll",
      phase: "Settling in",
      title: "Understand your payslip deductions",
      query:
        "deductions from a student's salary in Switzerland: tax at source (Quellensteuer) for foreign employees and AHV/IV/EO contributions",
      topics: STEP_TOPICS.payroll,
      brief:
        "Explain what is taken off a foreign student's Swiss salary before it is paid out: tax at source for foreign employees without a settlement permit, and social insurance contributions (AHV/IV/EO). Say that the employer deducts them, and that the student should check their payslip. Give a rate or amount only if the evidence states it.",
      fallbackWhy:
        "Your employer deducts tax at source and social insurance contributions from your salary; check them on your payslip.",
      reason: "You plan to work, so tax at source and social insurance will come off your salary.",
      time: "30 minutes",
    });
  }

  // The radio and TV fee is charged per household, whoever lives in it.
  push({
    id: "household-fee",
    phase: "Settling in",
    title: "Know about the radio and TV fee (Serafe)",
    query:
      "radio and television fee per household collected by Serafe: who pays, private households and collective households such as student hostels",
    topics: STEP_TOPICS["household-fee"],
    brief:
      "Explain that Switzerland charges a radio and television fee per household, collected by Serafe, and that the bill arrives without registering. Explain the difference the evidence makes between a private household (one bill for the whole flat, to be shared) and a collective household such as a student hostel (the residents pay nothing themselves). Give the amount only if the evidence states it.",
    fallbackWhy:
      "Every Swiss household is billed a radio and TV fee; in a shared flat it is one bill for everyone.",
    reason:
      housing === "Already arranged"
        ? "You have a place to live, and the fee depends on what kind of household it is."
        : "Whichever place you find, the fee depends on what kind of household it is.",
    time: "15 minutes",
    noDocuments: true,
  });

  // The City of Bern's tax office sends some exchange students a questionnaire
  // in German; BFH explains how exchange and double degree students answer it
  // (ISBS Moodle page).
  if (inCityOfBern && incoming) {
    push({
      id: "tax-letter",
      phase: "Settling in",
      title: "Answer the tax office's letter, if you get one",
      query:
        "letter from the City of Bern tax administration with a tax at source questionnaire for exchange students: how to fill it in and send it back",
      topics: STEP_TOPICS["tax-letter"],
      brief: working
        ? "Some exchange students get a letter from the tax office (in German) with a questionnaire to return within the deadline in the evidence. The student plans to work: explain that they should contact BFH's international office, which gives working students individual instructions."
        : `Some exchange students get a letter from the tax office (in German) with a questionnaire to return within the deadline in the evidence. The student ${maybeWorking ? "may work but doesn't yet" : "won't work"}: explain exactly how to answer it when not working (which box, what to write, date and signature) and where to send it.${maybeWorking ? " If they start working, they contact BFH's international office instead." : ""}`,
      fallbackWhy: "If the tax office writes to you, answer within the deadline; BFH explains how.",
      reason: "You'll live in the City of Bern, whose tax office sends some exchange students a questionnaire.",
      time: "15 minutes",
    });
  }

  // Students who stay for years renew their permit; everyone else leaves first.
  if (longStay) {
    push({
      id: "permit-renewal",
      phase: "Each year",
      title: "Renew your residence permit",
      query:
        "extending or renewing a residence permit (Aufenthaltsbewilligung verlängern): when the notice arrives and where to hand it in",
      topics: STEP_TOPICS["permit-renewal"],
      brief:
        "The student stays longer than a year. Explain how renewing the residence permit works according to the evidence: what notice they receive and when, and where and with which documents they hand it in. Don't state how long a permit is valid unless the evidence says so for students.",
      fallbackWhy: "A residence permit is issued for a limited time and has to be renewed before it runs out.",
      reason: "You're staying longer than a year, so your permit will need renewing while you're here.",
      time: "About 1 hour",
    });
  } else {
    push({
      id: "departure",
      phase: "Before you leave",
      title: inCityOfBern ? "Deregister with the City of Bern" : "Deregister with your municipality",
      query:
        "deregistering with the municipality when moving abroad at the end of the stay (Abmeldung, Wegzug ins Ausland): when, how, and returning the residence permit",
      topics: STEP_TOPICS.departure,
      brief: `When the stay ends, the student must deregister with ${inCityOfBern ? "the City of Bern" : "their municipality"} before leaving Switzerland. Explain how to deregister, the earliest it can be done before departure according to the evidence (that is a start date, not a deadline), and what happens to the residence permit card. A rule the evidence gives for the City of Bern applies only to students living there.`,
      fallbackWhy: "Before leaving Switzerland you have to deregister with the municipality where you live.",
      formId: inCityOfBern ? "bern-departure-abroad" : undefined,
      // The evidence gives the earliest date ("up to one month before"), which
      // the model kept turning into a deadline.
      fixedDeadline: "Before you leave Switzerland",
      reason: `Your stay is ${stay ? stay.toLowerCase().replace(/\s*\(.*\)/, "") : "temporary"}, so you'll be leaving Switzerland again.`,
      time: "30 minutes",
    });
  }

  // ── At BFH Business School ───────────────────────────────────────────────────
  // The International Office's Incoming Exchange Student Journey, for incoming
  // exchange and double degree students. Dates come from bfh-calendar.ts.
  if (atBfh && incoming) {
    const bfh = (step: Omit<PlanStep, "section">) => push({ ...step, section: "bfh" });
    const passed = (deadlineIso: string, what: string) =>
      beforeSemester && todayIso > deadlineIso
        ? `The ${what} deadline (${formatDate(deadlineIso)}) has passed. If you haven't done it yet, write to international.business@bfh.ch today.`
        : undefined;

    bfh({
      id: "isa",
      phase: "Before you arrive",
      title: "Register on IS-Academia",
      query: "IS-Academia registration for incoming exchange students: deadline, creating an account, the online form, passport photo and passport upload",
      topics: STEP_TOPICS.isa,
      brief:
        "Explain what IS-Academia is and how to register: setting up an account the first time (MoveOn data isn't transferred and the MoveOn login doesn't work), and the form fields that matter (status incoming, field of study from the Letter of Acceptance, photo and both passport pages).",
      fallbackWhy: "IS-Academia is BFH's official academic platform; you register on it yourself before your stay.",
      formId: "bfh-isa-registration",
      reason: `Every incoming ${kind} student registers on IS-Academia, BFH's official academic platform.`,
      time: "30 minutes",
      fixedDeadline: semester ? `By ${formatDate(semester.isaRegistration)}` : "15 May (autumn) or 15 Nov (spring)",
      alert: semester ? passed(semester.isaRegistration, "IS-Academia registration") : undefined,
    });

    bfh({
      id: "name-card",
      phase: "Before you arrive",
      title: "Send your name card for the International Family",
      query: "International Family mentor programme: name card template, when to send it, when mentors get in touch and what they help with",
      topics: STEP_TOPICS["name-card"],
      brief:
        "Explain the International Family: create the name card from the template BFH e-mails and send it back by e-mail, when the mentors get in touch, and what the mentors can help with.",
      fallbackWhy: "Your name card puts you in touch with your International Family and its local mentors.",
      reason: `BFH Business School puts every ${kind} student in an International Family with local student mentors.`,
      time: "20 minutes",
      fixedDeadline: semester ? semester.nameCard : "June–July (autumn) or November (spring)",
    });

    bfh({
      id: "semp",
      phase: "Before you arrive",
      title: "Apply for a SEMP grant (if you're eligible)",
      query: "SEMP grant for exchange students from European partner universities: eligibility, amount per semester, application on MoveOn, second part after the stay",
      topics: STEP_TOPICS.semp,
      brief:
        "Explain who can get a SEMP grant: it depends on the home university, not on citizenship (only students from European partner universities who get no grant from home, with the other conditions in the evidence). Then the two amounts per semester (they depend on the home university's country; don't list the countries), and the two parts of the process on MoveOn, including the deadline after the stay for the second part.",
      fallbackWhy: "Students from European partner universities may get a SEMP grant from BFH.",
      formId: "bfh-exchange-info",
      reason: "If your home university is a European partner of BFH and you get no grant from home, BFH may pay you a SEMP grant.",
      time: "1 hour",
      fixedDeadline: semester ? semester.semp : "July–August (autumn) or December (spring)",
    });

    bfh({
      id: "modules",
      phase: "Before you arrive",
      title: isDoubleDegree
        ? "Choose your modules (double degree)"
        : "Choose your modules and finalise your Learning Agreement",
      query: isDoubleDegree
        ? "double degree students: module registration with regular BFH students, 60 ECTS including the bachelor thesis and specialisation, Learning Agreement"
        : "module selection and Learning Agreement for exchange students: final module list, limited places, prerequisites, ECTS per semester, overlapping classes",
      topics: STEP_TOPICS.modules,
      brief: isDoubleDegree
        ? "The student is a double degree student. Explain that they register for modules at the same time as regular BFH students, after the exchange students' deadline, how many ECTS they complete (including the bachelor thesis and specialisation, per the evidence), and that their Learning Agreement has its own deadlines."
        : "Explain when the final module list is published and how to choose: limited places filled first come, first served, prerequisites, the minimum and maximum ECTS per semester (from the evidence), no overlapping classes, and that the Learning Agreement needs the home university's and BFH's approval.",
      fallbackWhy: "Your modules and Learning Agreement must be agreed by your home university and BFH before the semester.",
      formId: "bfh-exchange-info",
      reason: isDoubleDegree
        ? "As a double degree student you choose your modules together with regular BFH students."
        : "Your Learning Agreement has to be approved by your home university and BFH before the semester.",
      time: "2–3 hours",
      // Double degree students follow the regular students' timetable, which isn't in BFH's material.
      fixedDeadline: isDoubleDegree ? undefined : semester ? semester.modules : "July–August (autumn) or Dec–Jan (spring)",
    });

    bfh({
      id: "bfh-account",
      phase: "Before you arrive",
      title: "Set up your BFH account",
      query: "activate the BFH account, multi-factor authentication, SWITCH edu-ID, BFH e-mail and the Campus App before the Welcome Days",
      topics: STEP_TOPICS["bfh-account"],
      brief:
        "Explain the three set-up steps to do shortly before the Welcome Days (activate the account, set up MFA, create a SWITCH edu-ID and link it), how to log in to BFH e-mail with the short address, that official BFH communication only goes there, and to download the Campus App.",
      fallbackWhy: "Moodle, IS-Academia, e-mail and the Campus App all need your BFH account.",
      formId: "bfh-it-first-steps",
      reason: "BFH asks you to set up your account before the Welcome Days; e-mail, Moodle and IS-Academia depend on it.",
      time: "30 minutes",
      noDocuments: true,
      fixedDeadline: semester ? `Before ${formatDate(semester.welcomeStart)}` : "Before the Welcome Days",
    });

    const welcomeDates = semester
      ? semester.welcomeEnd
        ? formatRange(semester.welcomeStart, semester.welcomeEnd)
        : `Week of ${formatDate(semester.welcomeStart)}`
      : "Calendar week 37 (autumn) or 7 (spring)";
    bfh({
      id: "welcome-days",
      phase: "First two weeks",
      title: "Attend the Welcome Days (mandatory)",
      query: "Welcome Days for incoming exchange students: mandatory attendance, programme, BFH card, IT session, paperwork session, buddies",
      topics: STEP_TOPICS["welcome-days"],
      brief: `Explain that the Welcome Days are mandatory and the student must arrive before they start, what happens there (BFH card and welcome bag, the IT session on IS-Academia and Moodle with a laptop, the paperwork session on the residence permit and health insurance, meeting the buddies), and whom to tell if they are late. ${NO_DATES}`,
      fallbackWhy: "The Welcome Days are mandatory for all incoming exchange and double degree students.",
      reason: "The Welcome Days are mandatory for every incoming exchange and double degree student.",
      time: "3 days",
      noDocuments: true,
      // On arrival, before registering and everything else in the first weeks.
      rank: -1,
      fixedDeadline: welcomeDates,
      alert:
        semester && arrivalIso > semester.welcomeStart && todayIso <= (semester.welcomeEnd ?? semester.welcomeStart)
          ? `You plan to arrive after the Welcome Days start (${formatDate(semester.welcomeStart)}), and they are mandatory. Arrive earlier, or tell international.business@bfh.ch now.`
          : undefined,
    });

    bfh({
      id: "module-check",
      phase: "First two weeks",
      title: "Check your modules on IS-Academia and Moodle",
      query: "check module enrolments on IS-Academia, enrol in Moodle courses, adding or dropping a module in the Learning Agreement: deadlines",
      topics: STEP_TOPICS["module-check"],
      brief: `Explain checking the module enrolments on IS-Academia, enrolling in the Moodle courses before lectures start, and until when (in the semester, not as a date) a module can be added or dropped, which needs the home university's approval and a signed Learning Agreement. ${NO_DATES}`,
      fallbackWhy: "BFH enrols you in your modules; checking them and enrolling on Moodle is up to you.",
      formId: "bfh-moodle",
      reason: "BFH enrols you in your modules, but checking them and joining the Moodle courses is up to you.",
      time: "1 hour",
      noDocuments: true,
      fixedDeadline: semester?.moduleDrop
        ? `Drop a module by ${semester.moduleDrop}`
        : "Before lectures start",
    });

    bfh({
      id: "exams",
      phase: "During the semester",
      title: "Be in Bern for your exams",
      query: "exam schedule in the Campus App, exams on site in Bern, missing an exam, doctor's certificate, permitted calculator and dictionary",
      topics: STEP_TOPICS.exams,
      brief: [
        "Explain that exams are on campus in Bern, so the student must be there in person, that the exam schedules come out in the Campus App and overlaps must be reported, what happens if they miss an exam or a mandatory session (and the deadline for a doctor's certificate), and the permitted aids.",
        NO_DATES,
        (twoSemesters || longStay) && "The student stays for more than one semester, so this applies to every semester's exams.",
      ]
        .filter(Boolean)
        .join(" "),
      fallbackWhy: "Exams take place on campus in Bern: plan your travel and departure around them.",
      reason: "Exams can't be taken remotely, so plan trips and your departure around the exam period.",
      time: "About 3 weeks",
      fixedDeadline: semester
        ? semester.examsStart && semester.examsEnd
          ? `Exams ${formatRange(semester.examsStart, semester.examsEnd)}`
          : `Exams in ${semester.examsPeriod}`
        : undefined,
    });

    bfh({
      id: "leaving-bfh",
      phase: "Before you leave",
      title: "Finish your stay at BFH",
      query: "end of the exchange at BFH: return library books, calculator and locker key, feedback session, Transcript of Records, SEMP second part, BFH account deleted after the semester",
      topics: STEP_TOPICS["leaving-bfh"],
      brief:
        "Explain what to do before leaving BFH: return library books, borrowed calculators and the locker key, the feedback session, the SEMP second part and its deadline if they have a SEMP grant, when and where the Transcript of Records is available, and that the BFH account is deleted some time after the semester ends (save their files) while IS-Academia access stays.",
      fallbackWhy: "Return what you borrowed and save your files: your BFH account is deleted after the semester.",
      reason: "Before you go, BFH needs its things back, and your BFH account is deleted after the semester.",
      time: "1 hour",
      noDocuments: true,
      fixedDeadline: semester?.examsEnd ? `After your last exam (${formatDate(semester.examsEnd)})` : undefined,
    });
  }

  // Group by phase, in time order; within a phase, by rank, then in the order
  // the steps were added (Array.prototype.sort is stable).
  return steps.sort(
    (a, b) => PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase) || (a.rank ?? 0) - (b.rank ?? 0),
  );
}
