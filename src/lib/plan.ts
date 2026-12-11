// The plan as the dashboard shows it: its stops, its two sections, and the
// starter list shown when no personalised plan could be built.

import { PlanStop } from "./api";

/** Map AI-generated stops onto the Task shape the timeline already renders. */
export function planToTasks(stops: PlanStop[]): Task[] {
  return stops.map((s, i) => ({
    id: i + 1,
    stepId: s.stepId || "",
    phase: s.phase || "Your steps",
    title: s.title || `Step ${i + 1}`,
    description: s.why || "",
    deadline: s.deadline || "",
    time: s.time || "",
    source: s.sourceTitle || "",
    sourceUrl: s.sourceUrl || "",
    documents: Array.isArray(s.documents) ? s.documents : [],
    emailTo: undefined,
    personalisedBecause: s.personalisedBecause || "",
    formUrl: s.formUrl || "",
    formLabel: s.formLabel || "",
    formLang: s.formLang || "",
    section: s.section === "bfh" ? "bfh" : "switzerland",
    alert: s.alert || "",
    caution: s.caution || "",
    pending: s.pending === true,
  }));
}

/** The two sections of the plan, as the BFH coordinators suggested. */
export type Section = "switzerland" | "bfh";
export const SECTION_LABELS: Record<Section, string> = {
  switzerland: "In Switzerland",
  bfh: "At BFH",
};

/** The same, on a phone's narrow tabs. */
export const SHORT_SECTION_LABELS: Record<Section, string> = {
  switzerland: "Switzerland",
  bfh: "BFH",
};

export type Task = {
  id: number;
  /** The rule's step id: what "done" is saved under, so it survives a rebuilt plan. */
  stepId?: string;
  phase: string;
  title: string;
  description: string;
  deadline: string;
  time: string;
  source: string;
  sourceUrl: string;
  documents: string[];
  emailTo?: string;
  /** True while the AI is still writing this stop's details. */
  pending?: boolean;
  /** Why this stop is in this student's plan. */
  personalisedBecause?: string;
  /** Official form/action page for this stop (resolved server-side from a curated list). */
  formUrl?: string;
  formLabel?: string;
  formLang?: string;
  /** Settling in Switzerland, or BFH Business School's own steps. */
  section?: Section;
  /** Set when the student is late for this stop (e.g. the visa lead time). */
  alert?: string;
  /** "Confirm with the authority" note where rules depend on the person. */
  caution?: string;
};

export const tasks: Task[] = [
  {
    id: 1,
    phase: "Before you arrive",
    title: "Apply for your student visa",
    description: "Submit your national visa D application to the Swiss representation in your country of residence.",
    deadline: "Start now",
    time: "6–12 weeks",
    source: "State Secretariat for Migration",
    sourceUrl: "https://www.sem.admin.ch/",
    documents: ["Admission letter", "Proof of funds", "Valid passport"],
    emailTo: "Swiss representation",
  },
  {
    id: 2,
    phase: "Before you arrive",
    title: "Secure accommodation",
    description: "Arrange a Bern address before arrival. You’ll need your rental agreement for local registration.",
    deadline: "Before 24 Aug",
    time: "2–4 weeks",
    source: "BFH International Office",
    sourceUrl: "https://www.bfh.ch/",
    documents: ["Admission letter", "Passport copy"],
    emailTo: "BFH Housing Office",
  },
  {
    id: 3,
    phase: "First week in Bern",
    title: "Register with your commune",
    description:
      "Visit your residents’ registration office within 14 days of arrival and before starting your studies.",
    deadline: "By 7 Sep",
    time: "45 min",
    source: "City of Bern",
    sourceUrl: "https://www.bern.ch/",
    documents: ["Passport", "Rental agreement", "Passport photo", "Admission letter"],
    emailTo: "Residents’ Registration Office",
  },
  {
    id: 4,
    phase: "First month",
    title: "Open a Swiss bank account",
    description: "Choose a student account for rent, health insurance, and everyday payments after registration.",
    deadline: "By 24 Sep",
    time: "30 min",
    source: "BFH Welcome Guide",
    sourceUrl: "https://www.bfh.ch/",
    documents: ["Passport", "Registration confirmation", "Student ID"],
  },
  {
    id: 5,
    phase: "First three months",
    title: "Arrange health insurance",
    description:
      "Take out Swiss basic insurance or request an exemption if your existing policy offers equivalent coverage.",
    deadline: "By 24 Nov",
    time: "1–2 hours",
    source: "Federal Office of Public Health",
    sourceUrl: "https://www.bag.admin.ch/",
    documents: ["Insurance policy", "Residence permit", "Confirmation of study"],
    emailTo: "Cantonal Health Insurance Office",
  },
  {
    id: 6,
    phase: "Settle in",
    title: "Get your student transport pass",
    description: "Compare the Libero network pass and the SBB Half Fare Travelcard for your regular journeys.",
    deadline: "When ready",
    time: "20 min",
    source: "SBB",
    sourceUrl: "https://www.sbb.ch/",
    documents: ["Passport", "Passport photo", "Student ID"],
  },
];
