// The student scenarios of the plan benchmark (plan-bench.ts) and their
// expectations: which steps and official forms each student's plan must have
// or must not have. The tests (server/tests/plan-rules.test.ts) check the same
// expectations against the rules directly, without the AI.
//
// Expectations come from forms.ts scopes, knowledge/coordinator-*.md and the BFH
// International Office's material (knowledge/bfh/). Have a coordinator confirm
// them before trusting the scores.

export const base = {
  firstName: "Alex",
  nationality: "Croatia",
  age: "22",
  university: "BFH Business School",
  degree: "Exchange semester",
  canton: "Bern",
  arrival: "2026-08-24",
  stayLength: "One semester (about 4–6 months)",
  municipality: "City of Bern",
  housingStatus: "Still looking",
  plansToWork: "No",
  healthCoverage: "European Health Insurance Card (EHIC)",
};

// A non-EU student (visa and permit before travelling, different forms).
export const nonEu = {
  ...base,
  nationality: "United States",
  healthCoverage: "Private international insurance",
};

export type Topic =
  | "housing"
  | "permit"
  | "registration"
  | "insurance"
  | "work"
  | "bank"
  | "phone"
  | "payroll"
  | "household-fee"
  | "permit-renewal"
  | "departure"
  | "budget"
  | "transport"
  | "tax-letter"
  | "isa"
  | "welcome-days"
  | "modules"
  | "exams";

export type Scenario = {
  name: string;
  profile: Record<string, string>;
  unsupported?: boolean;
  forms?: string[];
  noForms?: string[];
  topics?: Topic[];
  noTopics?: Topic[];
  /** Facts the plan's text must contain. They are not in the rules, so they can only come from the sources. */
  mentions?: RegExp[];
  /** Facts that must NOT appear, e.g. another canton's rule. */
  noMentions?: RegExp[];
  /** No step may cite a source whose title matches (e.g. another university's pages). */
  noSources?: RegExp;
};

export const SCENARIOS: Scenario[] = [
  {
    name: "exchange-city-of-bern",
    profile: base,
    forms: ["bern-exchange-registration", "asv-online-tool", "bern-departure-abroad", "bfh-isa-registration"],
    noForms: ["bern-eu-student-registration"],
    topics: ["housing", "budget", "registration", "insurance", "transport", "household-fee", "tax-letter", "departure", "isa", "welcome-days", "modules", "exams"],
    noTopics: ["bank", "payroll", "permit-renewal"],
  },
  {
    name: "degree-city-of-bern",
    profile: { ...base, degree: "Bachelor’s degree", stayLength: "Longer than a year" },
    forms: ["bern-eu-student-registration"],
    noForms: ["bern-exchange-registration", "bern-departure-abroad", "bfh-isa-registration"],
    // Staying for years: the permit is renewed; leaving isn't planned yet.
    // The handbook's journey is for exchange and double degree students only.
    topics: ["housing", "registration", "insurance", "permit-renewal"],
    noTopics: ["departure", "isa", "welcome-days", "tax-letter"],
  },
  {
    // Double degree students choose modules with regular BFH students; their
    // Learning Agreement deadlines differ from exchange students'.
    name: "double-degree-city-of-bern",
    profile: { ...base, degree: "Double degree", stayLength: "Two semesters (about 10–12 months)" },
    forms: ["bern-eu-student-registration", "bfh-isa-registration"],
    noForms: ["bern-exchange-registration"],
    topics: ["registration", "insurance", "isa", "welcome-days", "modules", "exams", "departure"],
  },
  {
    name: "exchange-other-municipality",
    profile: { ...base, municipality: "Another municipality in the canton of Bern" },
    noForms: ["bern-exchange-registration", "bern-eu-student-registration", "bern-departure-abroad"],
    topics: ["registration", "insurance", "departure"],
  },
  {
    name: "exchange-housing-arranged",
    profile: { ...base, housingStatus: "Already arranged" },
    forms: ["bern-exchange-registration"],
    noTopics: ["housing"],
  },
  {
    name: "exchange-plans-to-work",
    profile: { ...base, plansToWork: "Yes" },
    forms: ["bern-exchange-registration", "bern-work-permits"],
    topics: ["registration", "insurance", "work", "bank", "payroll"],
    mentions: [/15 hours/i], // Bern's study-stay page: EU/EFTA students, during the semester
  },
  {
    name: "exchange-no-home-cover",
    profile: { ...base, healthCoverage: "None / not sure" },
    forms: ["asv-online-tool"],
    topics: ["insurance"],
  },
  {
    name: "exchange-short-stay",
    profile: { ...base, stayLength: "Up to 3 months" },
    topics: ["registration"],
  },
  {
    name: "dual-national-eu",
    profile: { ...base, nationality: "German / US" },
    forms: ["bern-exchange-registration"],
  },
  {
    name: "non-eu-exchange-city-of-bern",
    profile: { ...nonEu },
    forms: ["eda-representations", "bern-thirdcountry-registration", "asv-online-tool"],
    noForms: ["bern-exchange-registration", "bern-eu-student-registration"],
    topics: ["housing", "budget", "permit", "registration", "insurance", "isa", "welcome-days"],
    noTopics: ["bank"],
  },
  {
    name: "non-eu-plans-to-work",
    profile: { ...nonEu, plansToWork: "Yes" },
    forms: ["bern-thirdcountry-registration", "awi-job-start"],
    topics: ["permit", "registration", "insurance", "work", "bank", "payroll", "departure"],
    // SEM work FAQ / BFH: not before six months after the course starts, 15 hours a week.
    mentions: [/(six|6) months/i, /15 hours/i],
  },
  {
    // The EHIC is only for EU/EFTA citizens, so it can't support an exemption.
    name: "non-eu-chose-ehic",
    profile: { ...nonEu, healthCoverage: "European Health Insurance Card (EHIC)" },
    topics: ["insurance"],
  },
  {
    name: "unknown-citizenship-unsupported",
    profile: { ...base, nationality: "" },
    unsupported: true,
  },
];
