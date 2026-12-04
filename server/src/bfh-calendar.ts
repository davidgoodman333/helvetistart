// BFH Business School's calendar for incoming exchange and double degree
// students: the dates and periods shown on the plan's BFH steps (IS-Academia
// registration, name card, SEMP, modules, Welcome Days, exams).
//
// This is DATA, not rules: plan-rules.ts decides which BFH steps a student
// gets; this file says when they are due. It is the one file to update when
// the International Office publishes a new semester's dates (they review their
// material at the start of every semester).
//
// Sources (International Office, Dec 2026):
//   - Incoming Exchange Student Journey handbook, pages 1-2: the recurring
//     periods (IS-A by 15 May / 15 Nov, name card Jun-Jul / Nov, SEMP Jul-Aug /
//     Dec, modules Jul-Aug / Dec-Jan, mentors Aug / Jan, Welcome Days CW37 / CW7)
//     and the visa lead time (apply 3-4 months before arrival; page 5: contact
//     the embassy "at least 3 months before your planned arrival").
//   - Mobility Factsheet 2026/27, page 3, and the AS26 Academic Matters slides:
//     the exact 2026/27 dates.

export type SemesterKind = "autumn" | "spring";

export type Semester = {
  kind: SemesterKind;
  /** e.g. "autumn semester 2026/27" */
  label: string;
  /** First day of the Welcome Days (exact when published, else the Monday of CW37 / CW7). */
  welcomeStart: string;
  /** Last day of the Welcome Days; only when BFH has published the dates. */
  welcomeEnd?: string;
  /** Exam period, when published (ISO dates). */
  examsStart?: string;
  examsEnd?: string;
  /** IS-Academia registration deadline (ISO). */
  isaRegistration: string;
  /** Periods as BFH gives them ("June–July 2026"). */
  nameCard: string;
  semp: string;
  modules: string;
  examsPeriod: string;
  /** Last moment to drop a module, when BFH has announced it. */
  moduleDrop?: string;
};

/** Visa lead time, in months before arrival (handbook p. 1 and p. 5). */
export const VISA_START_MONTHS = 4;
export const VISA_LATEST_MONTHS = 3;

// Exact dates BFH has published, by semester. Add a semester here when the
// Mobility Factsheet for the next academic year comes out.
const PUBLISHED: Record<string, Partial<Semester>> = {
  "autumn-2026": {
    welcomeStart: "2026-09-07",
    welcomeEnd: "2026-09-11",
    examsStart: "2027-01-18",
    examsEnd: "2027-02-06",
    // AS26 Academic Matters slides and the Welcome Days follow-up.
    moduleDrop: "24 Sep 2026, 12:00",
  },
  "spring-2027": {
    welcomeStart: "2027-02-15",
    welcomeEnd: "2027-02-19",
    examsStart: "2027-06-21",
    examsEnd: "2027-07-10",
  },
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Monday of ISO calendar week `week` in `year`. */
function mondayOfWeek(year: number, week: number): string {
  // 4 January is always in week 1.
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + (week - 1) * 7);
  return iso(monday);
}

/** The semester starting in `year` (autumn: September; spring: February). */
function semester(kind: SemesterKind, year: number): Semester {
  const recurring: Semester =
    kind === "autumn"
      ? {
          kind,
          label: `autumn semester ${year}/${String(year + 1).slice(2)}`,
          welcomeStart: mondayOfWeek(year, 37),
          isaRegistration: `${year}-05-15`,
          nameCard: `June–July ${year}`,
          semp: `July–August ${year}`,
          modules: `July–August ${year}`,
          examsPeriod: `January–February ${year + 1}`,
        }
      : {
          kind,
          label: `spring semester ${year}`,
          welcomeStart: mondayOfWeek(year, 7),
          isaRegistration: `${year - 1}-11-15`,
          nameCard: `November ${year - 1}`,
          semp: `December ${year - 1}`,
          modules: `December ${year - 1} – January ${year}`,
          examsPeriod: `June–July ${year}`,
        };
  return { ...recurring, ...PUBLISHED[`${kind}-${year}`] };
}

/**
 * The semester a student arriving on `arrivalIso` starts in: the first one
 * whose Welcome Days begin no more than a month before they arrive (so a
 * student arriving a few days late still belongs to that semester).
 */
export function semesterFor(arrivalIso: string): Semester | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(arrivalIso)) return undefined;
  const arrival = new Date(`${arrivalIso}T00:00:00Z`);
  if (Number.isNaN(arrival.getTime())) return undefined;
  const year = arrival.getUTCFullYear();
  const monthBefore = new Date(arrival);
  monthBefore.setUTCDate(monthBefore.getUTCDate() - 30);
  const candidates = [year - 1, year, year + 1]
    .flatMap((y) => [semester("spring", y), semester("autumn", y)])
    .sort((a, b) => a.welcomeStart.localeCompare(b.welcomeStart));
  return candidates.find((s) => s.welcomeStart >= iso(monthBefore));
}

/** `months` calendar months before an ISO date (31 May - 3 months = 28/29 Feb). */
export function monthsBefore(dateIso: string, months: number): string {
  const date = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "";
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return iso(date);
}
