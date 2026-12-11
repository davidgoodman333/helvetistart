// The student's answers: their shape, the choices, the defaults for a new
// student, and merging what the server saved back in.

import { ApiProfile } from "./api";

/** Onboarding saves these at the end, so a saved profile with them was finished. */
export function finishedOnboarding(saved: ApiProfile): boolean {
  return Boolean(saved.firstName?.trim() && saved.nationality?.trim() && saved.age?.trim());
}

export type Profile = {
  email: string;
  firstName: string;
  nationality: string;
  age: string;
  status: string;
  university: string;
  degree: string;
  canton: string;
  arrival: string;
  // Answers the AI uses to personalise the plan.
  stayLength: string;
  municipality: string;
  housingStatus: string;
  plansToWork: string;
  healthCoverage: string;
};

/** Today on this device, as "2026-12-11". */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The Monday of ISO calendar week `week` in `year`, as "2027-02-15". */
function weekMonday(year: number, week: number): string {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + (week - 1) * 7);
  return monday.toISOString().slice(0, 10);
}

/**
 * The arrival date a new student starts with: two weeks before the next
 * semester's Welcome Days (calendar week 7 in spring, 37 in autumn, as in
 * server/src/bfh-calendar.ts). An arrival date can't be in the past.
 */
function defaultArrival(): string {
  const today = todayIso();
  const year = Number(today.slice(0, 4));
  const candidates = [weekMonday(year, 5), weekMonday(year, 35), weekMonday(year + 1, 5)];
  return candidates.find((date) => date >= today) ?? today;
}

export const ARRIVAL_IN_PAST = "Your arrival date can't be in the past.";

export const initialProfile: Profile = {
  email: "",
  firstName: "",
  nationality: "",
  age: "",
  status: "Determined from citizenship",
  university: "BFH Business School",
  degree: "Exchange semester",
  canton: "Bern",
  arrival: defaultArrival(),
  stayLength: "One semester (about 4–6 months)",
  municipality: "City of Bern",
  housingStatus: "Still looking",
  plansToWork: "No",
  healthCoverage: "European Health Insurance Card (EHIC)",
};

// Choices shared by onboarding and the "My profile" panel, so both always match.
export const OPTIONS = {
  // HelvetiStart is for BFH Business School only (coordinator interview, Dec 2026).
  university: ["BFH Business School"],
  // No Master's degree: BFH's rules for Master's students aren't known yet.
  degree: ["Exchange semester", "Double degree", "Bachelor’s degree"],
  // Only the City of Bern's procedures are covered so far (online registration,
  // its offices); the rest of the canton is listed as coming soon.
  municipality: ["City of Bern"],
  stayLength: ["One semester (about 4–6 months)", "Two semesters (about 10–12 months)", "Longer than a year"],
  housingStatus: ["Still looking", "Already arranged"],
  plansToWork: ["No", "Yes", "Not sure yet"],
  healthCoverage: ["European Health Insurance Card (EHIC)", "Private international insurance", "None / not sure"],
} satisfies Partial<Record<keyof Profile, string[]>>;

export const EHIC = "European Health Insurance Card (EHIC)";

/** The types of stay that get BFH's own steps (server/src/plan-rules.ts, `incoming`). */
export const INCOMING_DEGREES: readonly string[] = ["Exchange semester", "Double degree"];

// The usual length of each type of stay. Picking a type of stay picks its
// length too; the student can still change it.
const STAY_FOR_DEGREE: Record<string, string> = {
  "Exchange semester": "One semester (about 4–6 months)",
  "Double degree": "Two semesters (about 10–12 months)",
  "Bachelor’s degree": "Longer than a year",
};

/** The profile with another answer; a new type of stay brings its usual length with it. */
export function withAnswer<T extends Partial<Profile>>(current: T, field: keyof Profile, value: string): T {
  const next = { ...current, [field]: value };
  return field === "degree" && STAY_FOR_DEGREE[value] ? { ...next, stayLength: STAY_FOR_DEGREE[value] } : next;
}

/** Keep the frontend's default profile values unless the backend has a real
 * (non-empty) value saved for that field. This stops a brand-new empty profile
 * row from wiping the nice defaults (university, canton, arrival date). */
export function mergeProfile(current: Profile, saved: ApiProfile): Profile {
  const merged = { ...current };
  (Object.keys(saved) as (keyof ApiProfile)[]).forEach((key) => {
    const value = saved[key];
    // An answer that is no longer a choice (e.g. "University of Bern" or
    // "Doctorate", from before the app became BFH Business School-only)
    // keeps the default instead.
    const choices = (OPTIONS as Partial<Record<string, readonly string[]>>)[key];
    if (value && (!choices || choices.includes(value))) merged[key] = value;
  });
  // A length no longer offered ("Up to 3 months") becomes the usual one for the type of stay.
  if (saved.stayLength && !OPTIONS.stayLength.includes(saved.stayLength)) {
    merged.stayLength = STAY_FOR_DEGREE[merged.degree] ?? merged.stayLength;
  }
  return merged;
}
