import { createContext, FormEvent, useContext, useEffect, useMemo, useRef, useState } from "react";
import CloseButton from "./CloseButton";
import Feedback from "./Feedback";
import HowItWorks from "./HowItWorks";
import Presence, { EXIT_MS } from "./Presence";
import SwissMark from "./SwissMark";
import {
  ApiProfile,
  askAssistant,
  ChatMessage,
  ChatModel,
  Citizenship,
  classifyCitizenship,
  clearChatHistory,
  getChatHistory,
  getKbStatus,
  getProfileDetails,
  generatePlan,
  getProfile,
  clearSession,
  getDoneSteps,
  getHealth,
  getSiteSession,
  SiteSession,
  getStopFeedback,
  loadSession,
  preparePlan,
  login,
  LoginError,
  logout,
  Plan,
  PlanStop,
  saveDoneSteps,
  saveProfile,
  saveSession,
  warmUpModels,
  DOCUMENT_ACCEPT,
  deleteDocument,
  listDocuments,
  MAX_DOCUMENT_MB,
  saveDocument,
  UploadedDocument,
  uploadDocument,
  waitForDocuments,
} from "./api";

/**
 * Where the AI runs (server/src/llm.ts): on HelvetiStart's own server (the
 * developer's) or on BFH's, and whether the chat may use BFH's model. The
 * privacy notes name it. Local until the server says otherwise.
 */
const AiHost = createContext<{ host: "bfh" | "local"; bfhChat: boolean }>({ host: "local", bfhChat: false });

/** Where the "How HelvetiStart works" page is (src/HowItWorks.tsx). */
export const HOW_IT_WORKS_URL = `${import.meta.env.BASE_URL}how-it-works`;
const isHowPath = () => window.location.pathname.replace(/\/+$/, "").endsWith("/how-it-works");

/** What the dashboard's main area shows, each at its own address. */
type View = "path" | "how" | "documents";
const VIEW_URLS: Record<View, string> = {
  path: import.meta.env.BASE_URL,
  how: HOW_IT_WORKS_URL,
  documents: `${import.meta.env.BASE_URL}documents`,
};
function viewFromAddress(): View {
  const path = window.location.pathname.replace(/\/+$/, "");
  return path.endsWith("/how-it-works") ? "how" : path.endsWith("/documents") ? "documents" : "path";
}

// Screens with the sidebar (index.css: wider than 1050px) show Documents as a
// page; narrower ones keep it as a drawer, like the chat and Feedback.
const WIDE_QUERY = "(min-width: 1051px)";
function useWideScreen(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE_QUERY);
    const onChange = () => setWide(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return wide;
}

// The student's choice of chat model, remembered on this device.
const CHAT_MODEL_KEY = "helvetistart.chatModel";

/** Map AI-generated stops onto the Task shape the timeline already renders. */
function planToTasks(stops: PlanStop[]): Task[] {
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
type Section = "switzerland" | "bfh";
const SECTION_LABELS: Record<Section, string> = {
  switzerland: "In Switzerland",
  bfh: "At BFH",
};

/** The same, on a phone's narrow tabs. */
const SHORT_SECTION_LABELS: Record<Section, string> = {
  switzerland: "Switzerland",
  bfh: "BFH",
};

type Screen = "onboarding" | "loading" | "dashboard" | "resuming";

/** Onboarding saves these at the end, so a saved profile with them was finished. */
function finishedOnboarding(saved: ApiProfile): boolean {
  return Boolean(saved.firstName?.trim() && saved.nationality?.trim() && saved.age?.trim());
}

// Plan time limits (see buildPlan): measured outline 1–12 s, ~15–30 s per step.
const OUTLINE_TIMEOUT_MS = 25_000;
const STALL_TIMEOUT_MS = 90_000;
// The AI animation after onboarding, and the skiing one after a profile
// update, show at least this long, even when the plan is ready at once.
const MIN_INTRO_MS = 3_000;
// When the outline comes after the bar would have been full, the bar takes
// this long to go from 90% to 100% before the plan appears.
const OUTLINE_FINISH_MS = 400;
// The full bar stays on screen this long, so the student sees it reach 100%.
const HOLD_FULL_MS = 250;
const MIN_UPDATE_MS = 2_400;

type Profile = {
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

type Task = {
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

/** Today on this device, as "2026-12-11". */
function todayIso(): string {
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

const ARRIVAL_IN_PAST = "Your arrival date can't be in the past.";

const initialProfile: Profile = {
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

const tasks: Task[] = [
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

/** The answers each onboarding step asks for (step 0 is the email sign-in). */
const ANSWERED_BY_STEP: (keyof Profile)[][] = [
  [],
  ["firstName", "age", "nationality"],
  ["degree", "municipality", "stayLength"],
  ["arrival", "housingStatus", "plansToWork", "healthCoverage"],
];

const onboardingCopy = [
  {
    eyebrow: "Your Swiss start",
    title: "Let’s build your path.",
    body: "No generic lists. We’ll ask a few questions and turn official Swiss guidance into a plan made for you.",
  },
  {
    eyebrow: "Step 1 of 3",
    title: "First, who are you?",
    body: "Your citizenship group and age affect which permit and insurance rules apply.",
  },
  {
    eyebrow: "Step 2 of 3",
    title: "Tell us about your studies.",
    body: "We’ll match your plan to BFH Business School’s own steps, your type of stay and your local authorities.",
  },
  {
    eyebrow: "Step 3 of 3",
    title: "When do you arrive?",
    body: "Your deadlines will be calculated from this date. You can change it at any time.",
  },
];

function ArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <path d="M3 10h13M11 5l5 5-5 5" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg className="chevron-icon" aria-hidden="true" viewBox="0 0 20 20">
      <path d="M6 8l4 4 4-4" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <rect x="5" y="5" width="10" height="10" fill="currentColor" stroke="none" />
    </svg>
  );
}

function PaperclipIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M21 11.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l8.6-8.6a3.7 3.7 0 015.2 5.2l-8.6 8.6a1.8 1.8 0 01-2.6-2.6l7.9-7.9"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MatterhornOutline() {
  return (
    <svg aria-hidden="true" className="matterhorn-outline" viewBox="0 0 760 620" preserveAspectRatio="xMidYMax meet">
      <path d="M28 570L116 526L174 470L232 436L276 364L320 324L350 252L374 218L396 128L423 57L450 166L476 228L503 260L530 336L574 388L608 462L656 503L733 552" />
      <path d="M174 470L260 474L320 412L350 252L388 308L423 57L450 166L428 246L476 228L456 326L530 336L496 400L608 462" />
      <path d="M320 412L372 390L407 332L456 326" />
      <path className="snow-line" d="M350 252L388 308L407 272L428 246L450 166" />
      <path className="ground-line" d="M10 570H214L242 558H508L548 570H750" />
      <g className="mountain-pixels">
        <rect x="91" y="510" width="8" height="8" />
        <rect x="551" y="420" width="8" height="8" />
        <rect x="620" y="494" width="8" height="8" />
        <rect x="243" y="420" width="8" height="8" />
      </g>
    </svg>
  );
}

/**
 * The assistant's mark: an edelweiss. While the assistant is thinking, the
 * flower turns and closes a little, then opens again.
 */
function EdelweissIcon({ thinking = false, size = 22 }: { thinking?: boolean; size?: number }) {
  // Edelweiss bracts are uneven: four long ones and four shorter ones between them.
  const petal = (length: number) =>
    `M16 16C${16 - length * 0.2} ${16 - length * 0.3} ${16 - length * 0.17} ${16 - length * 0.75} 16 ${16 - length}` +
    `C${16 + length * 0.17} ${16 - length * 0.75} ${16 + length * 0.2} ${16 - length * 0.3} 16 16Z`;
  return (
    <svg
      aria-hidden="true"
      className={`edelweiss ${thinking ? "thinking" : ""}`}
      height={size}
      viewBox="0 0 32 32"
      width={size}
    >
      <g className="edelweiss-petals">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle, i) => (
          <path d={petal(i % 2 === 0 ? 13.5 : 10)} key={angle} transform={`rotate(${angle} 16 16)`} />
        ))}
      </g>
      <g className="edelweiss-heart">
        <circle cx="16" cy="16" r="2.3" />
        <circle cx="13.3" cy="14.6" r="1.6" />
        <circle cx="18.7" cy="14.6" r="1.6" />
        <circle cx="14.1" cy="18.4" r="1.6" />
        <circle cx="17.9" cy="18.4" r="1.6" />
      </g>
    </svg>
  );
}

function BurgerIcon({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" className={`burger-icon ${open ? "open" : ""}`} viewBox="0 0 20 20" width="20" height="20">
      <path className="burger-top" d="M2 5h16" />
      <path className="burger-middle" d="M2 10h16" />
      <path className="burger-bottom" d="M2 15h16" />
    </svg>
  );
}

/** One entry of the dashboard's navigation (the sidebar, or the menu on smaller screens). */
type NavItem = {
  id: string;
  label: string;
  icon: string;
  active: boolean;
  onClick: () => void;
};

function NavIcon({ icon }: { icon: string }) {
  return icon === "edelweiss" ? (
    <span className="nav-icon">
      <EdelweissIcon size={16} />
    </span>
  ) : (
    <span className={`nav-icon ${icon}`} />
  );
}

const SKI_LINES = [
  "Waxing the skis with your new answers",
  "Carving a fresh route through the rules",
  "Checking the official piste map",
  "Dodging the paperwork moguls",
  "Almost down at the valley station",
];

// The mountain from the start page (MatterhornOutline), and the skier's line
// down its right flank, from the summit.
const SKI_RIDGE =
  "M28 570L116 526L174 470L232 436L276 364L320 324L350 252L374 218L396 128L423 57L450 166L476 228L503 260L530 336L574 388L608 462L656 503L733 552";
const SKI_SLOPE = "M423 57L450 166L476 228L503 260L530 336L574 388L608 462L656 503L733 552";

/**
 * Shown over the route while a profile update rebuilds the plan: the start
 * page's mountain, and a skier coming down from its summit, leaving a trail.
 */
function SkiUpdate() {
  const [line, setLine] = useState(0);
  const still = useMemo(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false, []);
  useEffect(() => {
    const timer = window.setInterval(() => setLine((current) => (current + 1) % SKI_LINES.length), 1600);
    return () => window.clearInterval(timer);
  }, []);
  // The skis turn with each part of the slope; the body stays upright.
  const motion = (turn: boolean) =>
    still ? (
      <animateMotion
        path={SKI_SLOPE}
        keyPoints="0.55;0.55"
        keyTimes="0;1"
        dur="1s"
        fill="freeze"
        rotate={turn ? "auto" : "0"}
      />
    ) : (
      <animateMotion
        path={SKI_SLOPE}
        dur="2.8s"
        repeatCount="indefinite"
        rotate={turn ? "auto" : "0"}
        keyPoints="0;1;1"
        keyTimes="0;0.82;1"
        calcMode="spline"
        keySplines="0.4 0 0.8 1;0 0 1 1"
      />
    );
  return (
    <div className="ski-update" role="status" aria-live="polite">
      <svg className="ski-scene" viewBox="0 30 760 560" aria-hidden="true">
        <path className="ski-mountain" d={SKI_RIDGE} vectorEffect="non-scaling-stroke" />
        <path className="ski-ridge" d="M320 412L372 390L407 332L456 326" vectorEffect="non-scaling-stroke" />
        <path className="ski-snowline" d="M350 252L388 308L407 272L428 246L450 166" vectorEffect="non-scaling-stroke" />
        <path className="ski-trail" d={SKI_SLOPE} pathLength={1} vectorEffect="non-scaling-stroke">
          {!still && (
            <animate
              attributeName="stroke-dashoffset"
              values="1;0;0"
              keyTimes="0;0.82;1"
              dur="2.8s"
              repeatCount="indefinite"
            />
          )}
        </path>
        <g>
          <path className="ski-skis" d="M-36 -8H32Q40 -8 42 -16" vectorEffect="non-scaling-stroke" />
          {motion(true)}
        </g>
        <g>
          {/* A skier pictogram in lines: slightly crouched, facing downhill. */}
          <g transform="translate(0 -10) scale(4)">
            <path
              className="ski-figure"
              d="M0 -0.5L2.6 -4.6L-0.4 -8.2L1.6 -12.6M1.3 -11.6L5.4 -8.6"
              vectorEffect="non-scaling-stroke"
            />
            <circle className="ski-head" cx="2.9" cy="-15.4" r="2" />
          </g>
          {motion(false)}
        </g>
      </svg>
      <div className="ski-copy">
        <p className="eyebrow">Updating your path</p>
        <h3>Skiing down your new details…</h3>
        <p className="ski-line" key={line}>
          {SKI_LINES[line]}
        </p>
      </div>
    </div>
  );
}

function AppHeader({
  compact = false,
  onReset,
  onOpenProfile,
  profileActive = false,
  initials = "",
  nav = [],
  menuFooter,
  onMenuButton,
  /** Shown in the menu that replaces the sidebar on smaller screens. */
  /** Called when the menu button is pressed (the dashboard closes its drawers). */
}: {
  compact?: boolean;
  onReset?: () => void;
  onOpenProfile?: () => void;
  profileActive?: boolean;
  initials?: string;
  nav?: NavItem[];
  menuFooter?: React.ReactNode;
  onMenuButton?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  // The menu closes with Escape, as a dropdown should.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <header className={`app-header ${compact ? "compact" : ""}`}>
      <button className="brand" onClick={onReset} type="button" aria-label="Start over">
        <SwissMark dark />
        <span>HelvetiStart</span>
      </button>
      {compact && (
        <div className="header-actions">
          <button
            className={`profile-button ${profileActive ? "active" : ""}`}
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenProfile?.();
            }}
          >
            <span className="profile-initials" aria-hidden="true">
              {initials || "Me"}
            </span>
            My profile
          </button>
          {nav.length > 0 && (
            <button
              className="burger-button"
              type="button"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="app-menu"
              onClick={() => {
                onMenuButton?.();
                setMenuOpen((open) => !open);
              }}
            >
              <BurgerIcon open={menuOpen} />
            </button>
          )}
        </div>
      )}
      <Presence show={compact && menuOpen}>
        {() => (
          <>
            <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
            <nav className="app-menu" id="app-menu" aria-label="Main">
              {nav.map((item) => (
                <button
                  key={item.id}
                  className={`nav-item ${item.active ? "active" : ""}`}
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    item.onClick();
                  }}
                >
                  <NavIcon icon={item.icon} /> {item.label}
                </button>
              ))}
              {menuFooter && <div className="app-menu-footer">{menuFooter}</div>}
            </nav>
          </>
        )}
      </Presence>
    </header>
  );
}

// Choices shared by onboarding and the "My profile" panel, so both always match.
const OPTIONS = {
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

const EHIC = "European Health Insurance Card (EHIC)";

/** The types of stay that get BFH's own steps (server/src/plan-rules.ts, `incoming`). */
const INCOMING_DEGREES: readonly string[] = ["Exchange semester", "Double degree"];

/** **bold** inside a line; everything else stays plain text. */
function inlineMarks(text: string): React.ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part, i) =>
      part.length > 4 && part.startsWith("**") && part.endsWith("**") ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : (
        part
      ),
    );
}

/**
 * The assistant's light formatting: paragraphs, "- " bullets, "1. " numbered
 * lists and **bold**. It builds React elements only, never HTML, so nothing the
 * model writes can inject markup into the page.
 */
function RichText({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((item, i) => <li key={i}>{inlineMarks(item)}</li>);
    blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    const item = bullet?.[1] ?? numbered?.[1];
    if (item !== undefined) {
      if (list && list.ordered !== Boolean(numbered)) flush();
      list ??= { ordered: Boolean(numbered), items: [] };
      list.items.push(item);
      continue;
    }
    flush();
    // Headings aren't asked for; if one slips through, show it as plain bold text.
    if (line) blocks.push(<p key={blocks.length}>{inlineMarks(line.replace(/^#+\s*/, ""))}</p>);
  }
  flush();
  return <div className="rich-text">{blocks}</div>;
}

/** "2026-10-30 11:49:05" or an ISO date -> "30 Oct 2026". */
function formatDay(value: string): string {
  const date = new Date(value.replace(" ", "T"));
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
}

const DOCUMENTS_INTRO =
  "Upload a letter, contract or form in any language. HelvetiStart translates it and explains what it means for you.";

// The usual length of each type of stay. Picking a type of stay picks its
// length too; the student can still change it.
const STAY_FOR_DEGREE: Record<string, string> = {
  "Exchange semester": "One semester (about 4–6 months)",
  "Double degree": "Two semesters (about 10–12 months)",
  "Bachelor’s degree": "Longer than a year",
};

/** The profile with another answer; a new type of stay brings its usual length with it. */
function withAnswer<T extends Partial<Profile>>(current: T, field: keyof Profile, value: string): T {
  const next = { ...current, [field]: value };
  return field === "degree" && STAY_FOR_DEGREE[value] ? { ...next, stayLength: STAY_FOR_DEGREE[value] } : next;
}

// Shown in a choice, but not selectable yet.
const COMING_SOON: Partial<Record<keyof typeof OPTIONS, string[]>> = {
  municipality: ["Elsewhere in the canton of Bern"],
};

function Options({ field, exclude = [] }: { field: keyof typeof OPTIONS; exclude?: string[] }) {
  return (
    <>
      {OPTIONS[field]
        .filter((option) => !exclude.includes(option))
        .map((option) => (
          <option key={option}>{option}</option>
        ))}
      {COMING_SOON[field]?.map((option) => (
        <option key={option} disabled>
          {option} — coming soon
        </option>
      ))}
    </>
  );
}

/**
 * Ask the server which citizenship group a nationality belongs to (the server
 * is the single source of truth), shortly after the student stops typing.
 */
function useCitizenship(nationality: string): Citizenship | null {
  const [result, setResult] = useState<Citizenship | null>(null);
  useEffect(() => {
    const value = nationality.trim();
    if (!value) {
      setResult(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      classifyCitizenship(value)
        .then((r) => !cancelled && setResult(r))
        .catch(() => {
          // backend unreachable — the server re-checks on save anyway
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [nationality]);
  return result;
}

function Onboarding({
  profile,
  setProfile,
  onSignIn,
  onComplete,
  site,
}: {
  profile: Profile;
  setProfile: React.Dispatch<React.SetStateAction<Profile>>;
  onSignIn: (email: string, password: string, mode: "signup" | "login") => Promise<boolean>;
  onComplete: () => void | Promise<void>;
  site: SiteSession;
}) {
  const { host: aiHost, bfhChat } = useContext(AiHost);
  const [step, setStep] = useState(0);
  // In the user test there is no e-mail address: the tester's anonymous account.
  const tester = site.tester;
  // "Log in" on the first screen: for students who already have a plan.
  const [loggingIn, setLoggingIn] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Kept only here, never in the profile: sent once to the backend, which stores a hash.
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = onboardingCopy[step];
  const citizenship = useCitizenship(profile.nationality);
  const detectedCountry = citizenship?.country ?? null;

  function update(field: keyof Profile, value: string) {
    setProfile((current) => withAnswer(current, field, value));
  }

  // Keep the profile's citizenship group in sync with what the server detected.
  // The EHIC is only for EU/EFTA citizens, so a non-EU student can't keep it as
  // their answer (it's the default); they pick their actual cover instead.
  useEffect(() => {
    setProfile((current) => {
      const status = citizenship?.group ?? "Determined from citizenship";
      const nonEu = status === "Non-EU / EFTA";
      return {
        ...current,
        status,
        healthCoverage: nonEu && current.healthCoverage === EHIC ? "None / not sure" : current.healthCoverage,
      };
    });
  }, [citizenship, setProfile]);

  async function next(event: FormEvent) {
    event.preventDefault();
    setError(null);
    // The date field refuses a past date itself; this covers browsers that don't.
    if (ANSWERED_BY_STEP[step]?.includes("arrival") && profile.arrival < todayIso()) {
      setError(ARRIVAL_IN_PAST);
      return;
    }

    // Step 0 signs in (a new account with the password chosen now, or an
    // existing one). A finished plan opens straight away; otherwise onboarding goes on.
    if (step === 0) {
      setBusy(true);
      try {
        const opened = await onSignIn(
          tester ? tester.email : profile.email,
          tester ? "" : password,
          loggingIn ? "login" : "signup",
        );
        if (opened) return;
      } catch (err) {
        const problem = err as LoginError;
        // Signing up with an email that already has an account: offer the login instead.
        if (problem.code === "account_exists") setLoggingIn(true);
        setError(problem.message);
        setBusy(false);
        return;
      }
      setBusy(false);
      setPassword("");
      if (loggingIn) {
        setLoggingIn(false);
        setNotice("Welcome back! Your plan isn't finished yet, so let's pick up where you left off.");
      }
    }

    if (step < 3) {
      // Start writing this student's plan now, from the answers so far, so it
      // is (mostly) ready by the time they press "Create my plan".
      if (step >= 1) preparePlan(profile, ANSWERED_BY_STEP.slice(0, step + 1).flat());
      setStep((current) => current + 1);
    } else {
      setBusy(true);
      await onComplete();
      setBusy(false);
    }
  }

  return (
    <main className="onboarding-shell">
      <AppHeader onReset={() => setStep(0)} />
      <div className="onboarding-grid">
        <section className="intro-panel">
          <MatterhornOutline />
          <div className="pixel-grid" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
          <div>
            <p className="eyebrow">{copy.eyebrow}</p>
            <h1>{copy.title}</h1>
            <p className="intro-copy">{copy.body}</p>
          </div>
          <div className="route-graphic" aria-hidden="true">
            <span className="route-line" />
            <span className="route-stop start" />
            <SwissMark />
            <span className="route-stop end" />
            <p>Home</p>
            <p>Bern</p>
          </div>
          <p className="fine-print">
            Grounded in official federal, cantonal, and university sources.
            <br />
            Private by design ·{" "}
            {aiHost === "bfh" ? "The AI runs on BFH's servers" : "The AI runs on HelvetiStart's own server"}
            <br />
            <a className="how-link" href={HOW_IT_WORKS_URL}>
              How HelvetiStart works
            </a>
          </p>
        </section>

        <section className="form-panel">
          <div className="progress-row">
            {onboardingCopy.map((_, index) => (
              <span key={index} className={index <= step ? "active" : ""} />
            ))}
          </div>

          <form onSubmit={next}>
            {step === 0 && (
              <div className="form-content">
                <div className="mini-mark">
                  <SwissMark dark />
                </div>
                <h2>{loggingIn ? "Welcome back." : "Welcome to Switzerland."}</h2>
                {tester ? (
                  <p className="tester-welcome">
                    User test · session <strong>{tester.id}</strong>. Thank you for taking part! Nothing you enter is
                    linked to your name.
                  </p>
                ) : (
                  <>
                    <p>
                      {loggingIn
                        ? "Log in with your email and password to see your plan."
                        : "Use the email of your university application and choose a password, so you can come back to your plan."}
                    </p>
                    <label>
                      Email address
                      <input
                        autoFocus
                        required
                        type="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={profile.email}
                        onChange={(event) => update("email", event.target.value)}
                      />
                    </label>
                    <label>
                      {loggingIn ? "Password" : "Create a password"}
                      <input
                        required
                        type="password"
                        autoComplete={loggingIn ? "current-password" : "new-password"}
                        minLength={loggingIn ? undefined : 8}
                        placeholder={loggingIn ? "" : "At least 8 characters"}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                      />
                    </label>
                  </>
                )}
                {error && <p className="form-error">{error}</p>}
                <button className="primary-button" type="submit" disabled={busy}>
                  {busy ? (loggingIn ? "Logging in…" : "Signing in…") : loggingIn ? "Log in" : "Continue"} <ArrowIcon />
                </button>
                {!tester && (
                  <p className="login-switch">
                    {loggingIn ? "New to HelvetiStart?" : "Already have a plan?"}{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setLoggingIn((current) => !current);
                        setError(null);
                      }}
                    >
                      {loggingIn ? "Create one" : "Log in"}
                    </button>
                  </p>
                )}
                <p className="terms">
                  By continuing, you agree to our privacy policy. Your answers are used only to create this plan.
                </p>
              </div>
            )}

            {step === 1 && (
              <div className="form-content">
                <h2>A little about you</h2>
                <p>Only the details that change your relocation requirements.</p>
                {notice && <p className="login-notice">{notice}</p>}
                <div className="two-columns">
                  <label>
                    First name
                    <input
                      autoFocus
                      required
                      placeholder="Alex"
                      value={profile.firstName}
                      onChange={(event) => update("firstName", event.target.value)}
                    />
                  </label>
                  <label>
                    Age
                    <input
                      required
                      min="16"
                      max="99"
                      type="number"
                      placeholder="24"
                      value={profile.age}
                      onChange={(event) => update("age", event.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Citizenship (as on your passport)
                  <input
                    required
                    placeholder="e.g. Croatia or German"
                    value={profile.nationality}
                    onChange={(event) => update("nationality", event.target.value)}
                  />
                </label>
                <p className="field-note">
                  Your passport decides the visa and permit rules, not the country of your home university.
                </p>
                {profile.nationality.trim() && profile.status !== "Determined from citizenship" && (
                  <p className="citizenship-hint">
                    {detectedCountry ? `${detectedCountry} · ` : ""}
                    <strong>{profile.status}</strong>
                    {!detectedCountry &&
                      " — if you hold an EU/EFTA passport, check the spelling or type the country name."}
                  </p>
                )}
                <FormNavigation step={step} setStep={setStep} />
              </div>
            )}

            {step === 2 && (
              <div className="form-content">
                <h2>Your studies</h2>
                <p>HelvetiStart is made for incoming students at BFH Business School in Bern.</p>
                <div className="fixed-field">
                  <span>University</span>
                  <strong>BFH Business School, Bern</strong>
                </div>
                <label>
                  Type of stay
                  <select value={profile.degree} onChange={(event) => update("degree", event.target.value)}>
                    <Options field="degree" />
                  </select>
                </label>
                <label>
                  Canton
                  <select value={profile.canton} onChange={(event) => update("canton", event.target.value)}>
                    <option>Bern</option>
                    <option disabled>Zürich — coming soon</option>
                    <option disabled>Vaud — coming soon</option>
                  </select>
                </label>
                <div className="two-columns even">
                  <label>
                    Where will you live?
                    <select
                      value={profile.municipality}
                      onChange={(event) => update("municipality", event.target.value)}
                    >
                      <Options field="municipality" />
                    </select>
                  </label>
                  <label>
                    Length of stay
                    <select value={profile.stayLength} onChange={(event) => update("stayLength", event.target.value)}>
                      <Options field="stayLength" />
                    </select>
                  </label>
                </div>
                <FormNavigation step={step} setStep={setStep} />
              </div>
            )}

            {step === 3 && (
              <div className="form-content">
                <h2>A few last details</h2>
                <p>These decide which steps you need and in what order.</p>
                <div className="two-columns even">
                  <label>
                    Arrival date
                    <input
                      required
                      type="date"
                      min={todayIso()}
                      value={profile.arrival}
                      onChange={(event) => update("arrival", event.target.value)}
                    />
                  </label>
                  <label>
                    Accommodation
                    <select
                      value={profile.housingStatus}
                      onChange={(event) => update("housingStatus", event.target.value)}
                    >
                      <Options field="housingStatus" />
                    </select>
                  </label>
                </div>
                <div className="two-columns even">
                  <label>
                    Work in Switzerland?
                    <select value={profile.plansToWork} onChange={(event) => update("plansToWork", event.target.value)}>
                      <Options field="plansToWork" />
                    </select>
                  </label>
                  <label>
                    Current health insurance
                    <select
                      value={profile.healthCoverage}
                      onChange={(event) => update("healthCoverage", event.target.value)}
                    >
                      <Options field="healthCoverage" exclude={profile.status === "Non-EU / EFTA" ? [EHIC] : []} />
                    </select>
                  </label>
                </div>
                <div className="privacy-card">
                  <span className="privacy-pixel" aria-hidden="true" />
                  <div>
                    <strong>Your data</strong>
                    {/* Keep this true to what the server does (see the "How HelvetiStart works" page). */}
                    <p>
                      Your email, your answers, your plan, your chat and the text read from documents you upload (not
                      the files themselves) are kept in your account on HelvetiStart’s own server
                      {aiHost === "local"
                        ? ", where the AI runs too"
                        : "; the AI that reads them runs on BFH’s servers"}
                      . Nothing is sold, shared or used to train AI.
                      {bfhChat &&
                        " Only chat questions you choose to send to BFH’s model leave the server, without your name."}{" "}
                      You can clear your chat and delete documents at any time; to delete your account, ask the
                      HelvetiStart team.{" "}
                      <a className="how-link" href={HOW_IT_WORKS_URL}>
                        How HelvetiStart works
                      </a>
                    </p>
                  </div>
                </div>
                <FormNavigation step={step} setStep={setStep} final />
              </div>
            )}
          </form>
        </section>
      </div>
    </main>
  );
}

function FormNavigation({
  step,
  setStep,
  final = false,
}: {
  step: number;
  setStep: React.Dispatch<React.SetStateAction<number>>;
  final?: boolean;
}) {
  return (
    <div className="form-navigation">
      <button className="back-button" type="button" onClick={() => setStep(step - 1)}>
        Back
      </button>
      <button className="primary-button" type="submit">
        {final ? "Create my plan" : "Continue"} <ArrowIcon />
      </button>
    </div>
  );
}

/** After a refresh, while the student's plan is fetched again. */
function ResumeScreen() {
  return (
    <main className="loading-screen resume-screen" role="status" aria-live="polite">
      <div className="loading-brand">
        <SwissMark />
        <span>HelvetiStart</span>
      </div>
      <section className="loading-content">
        <EdelweissIcon thinking size={44} />
        <p className="loading-status">Loading your path…</p>
      </section>
    </main>
  );
}

function LoadingScreen({
  profile,
  plan,
  startedAt,
  outlineAt,
  /** When the plan was requested. */
  /** When its outline arrived (or the build gave up), or null while waiting. */
}: {
  profile: Profile;
  plan: Plan | null;
  startedAt: number;
  outlineAt: number | null;
}) {
  const { host: aiHost } = useContext(AiHost);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 50);
    return () => window.clearInterval(interval);
  }, []);

  // The bar fills steadily to 100% over MIN_INTRO_MS, and App shows the
  // dashboard when it is full. Without an outline yet it stops at 90%; once
  // the outline is in, it completes in OUTLINE_FINISH_MS (the same timing App
  // uses, so the bar is always full when the plan appears).
  const elapsed = now - startedAt;
  const waiting = Math.min(90, (90 * elapsed) / MIN_INTRO_MS);
  const pct =
    outlineAt === null
      ? waiting
      : Math.min(
          100,
          outlineAt - startedAt >= MIN_INTRO_MS - OUTLINE_FINISH_MS
            ? 90 + (10 * (now - outlineAt)) / OUTLINE_FINISH_MS
            : (100 * elapsed) / MIN_INTRO_MS,
        );
  const steps = plan?.stops ?? [];
  const status =
    pct >= 100
      ? "Your path is ready"
      : outlineAt !== null
        ? "Putting your steps in order"
        : elapsed < MIN_INTRO_MS / 2
          ? "Matching your profile to Swiss rules"
          : elapsed < MIN_INTRO_MS
            ? `Checking ${profile.canton} forms, deadlines and dependencies`
            : "Reading the official sources for your steps";

  return (
    <main className="loading-screen">
      <div className="loading-brand">
        <SwissMark />
        <span>HelvetiStart</span>
      </div>
      <section className="loading-content">
        <div className="loader-map" aria-hidden="true">
          <div className="map-shape">
            <span className="scan-line" />
            <span className="map-dot one" />
            <span className="map-dot two" />
            <span className="map-dot three" />
          </div>
        </div>
        <p className="eyebrow">Your plan is taking shape</p>
        <h1>AI is configuring your path.</h1>
        <p className="loading-status">{status}</p>
        <div className="loading-bar">
          <span style={{ width: `${Math.round(pct)}%` }} />
        </div>
        <div className="loading-meta">
          <span>{Math.round(pct)}%</span>
          <span>Runs privately on your device · under a minute</span>
        </div>
        {steps.length > 0 && (
          <ol className="loading-steps" aria-label="Your steps">
            {steps.map((step, index) => (
              <li key={index} className={step.pending ? "pending" : "done"}>
                <span className="loading-step-mark" aria-hidden="true">
                  {step.pending ? "" : "✓"}
                </span>
                {step.title}
              </li>
            ))}
          </ol>
        )}
      </section>
      <p className="source-note">{aiHost === "bfh" ? "AI hosted by BFH" : "Local AI"} · Official Swiss sources only</p>
    </main>
  );
}

/**
 * The student's uploaded documents. While any is still being read by the local
 * AI, the list is refreshed every few seconds. `onReady` is called once for each
 * document that finishes reading during this visit.
 */
function useDocuments(userId: number | null, onReady: (document: UploadedDocument) => void) {
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [uploadError, setUploadError] = useState("");
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const statuses = useRef(new Map<number, UploadedDocument["status"]>());

  const refresh = async () => {
    if (userId == null) return;
    const next = await listDocuments(userId).catch(() => null);
    if (!next) return;
    for (const document of next) {
      if (statuses.current.get(document.id) === "processing" && document.status !== "processing") {
        onReadyRef.current(document);
      }
      statuses.current.set(document.id, document.status);
    }
    setDocuments(next);
  };

  useEffect(() => {
    statuses.current.clear();
    setDocuments([]);
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const processing = documents.some((document) => document.status === "processing");
  useEffect(() => {
    if (!processing) return;
    const timer = window.setInterval(refresh, 2500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processing, userId]);

  async function upload(files: FileList | File[], options: { saved?: boolean } = {}): Promise<UploadedDocument[]> {
    if (userId == null) {
      setUploadError("Sign in to upload documents.");
      return [];
    }
    setUploadError("");
    const added: UploadedDocument[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const document = await uploadDocument(userId, file, options);
        statuses.current.set(document.id, document.status);
        added.push(document);
        setDocuments((current) => [document, ...current]);
      } catch (err) {
        errors.push((err as Error).message);
      }
    }
    setUploadError(errors.join(" "));
    return added;
  }

  async function remove(documentId: number) {
    if (userId == null) return;
    setDocuments((current) => current.filter((document) => document.id !== documentId));
    statuses.current.delete(documentId);
    await deleteDocument(userId, documentId).catch(() => refresh());
  }

  /** Keep a document shared in the chat in the Documents section. */
  async function keep(documentId: number) {
    if (userId == null) return;
    setDocuments((current) =>
      current.map((document) => (document.id === documentId ? { ...document, saved: true } : document)),
    );
    await saveDocument(userId, documentId).catch(() => refresh());
  }

  /** Newer copies of some documents (e.g. just read for the chat): shown at once. */
  function merge(fresh: UploadedDocument[]) {
    for (const document of fresh) statuses.current.set(document.id, document.status);
    setDocuments((current) => current.map((document) => fresh.find((f) => f.id === document.id) ?? document));
  }

  return { documents, upload, remove, keep, merge, uploadError, processing };
}

/**
 * Rows that open on hover (with a mouse) or on a tap, like the plan's stops.
 * A row opened by hovering closes when the mouse leaves; one opened by a tap or
 * click stays open until it's tapped again (otherwise layout shifts under a
 * resting cursor would close it at once).
 */
function useExpandable<Id extends string | number>() {
  const [expanded, setExpanded] = useState<Id | null>(null);
  const hoverOpened = useRef<Id | null>(null);
  // The open row, for the pointer handlers (they mustn't re-open a pinned row).
  const expandedRef = useRef<Id | null>(null);
  expandedRef.current = expanded;
  // Hover-to-open only where there is a real hovering pointer (mouse, trackpad).
  // Phones and tablets use taps only.
  const canHover = useMemo(() => window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? true, []);
  const rowProps = (id: Id, onOpen?: () => void) => ({
    onClick: () => {
      // A click on a row the mouse just opened keeps it open (before, the
      // click closed it again, so its details only showed while hovering).
      if (hoverOpened.current === id) {
        hoverOpened.current = null;
        return;
      }
      onOpen?.();
      setExpanded((current) => (current === id ? null : id));
    },
    // On touch screens a tap fires "enter" and then the click, which closed it again.
    onPointerEnter: (event: React.PointerEvent) => {
      // In the phone layout rows open on a tap or click only, even with a mouse
      // (a narrow window): opening under a passing pointer felt random there.
      if (!canHover || event.pointerType !== "mouse" || window.matchMedia("(max-width: 820px)").matches) return;
      // Already open (pinned by a click): hovering it again changes nothing,
      // so the next click closes it.
      if (expandedRef.current === id) return;
      hoverOpened.current = id;
      onOpen?.();
      setExpanded(id);
    },
    onPointerLeave: (event: React.PointerEvent) => {
      if (event.pointerType !== "mouse" || hoverOpened.current !== id) return;
      hoverOpened.current = null;
      setExpanded((current) => (current === id ? null : current));
    },
  });
  return { expanded, rowProps };
}

/**
 * On a phone, an opened stop can start above the screen (a stop above it
 * closed at the same time) or run below it. Once it has opened, scroll so
 * its start sits just under the header.
 */
function scrollToStopOnPhones(row: HTMLElement) {
  if (!window.matchMedia("(max-width: 820px)").matches) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // After the open/close animation (0.32s), when the layout has settled.
  window.setTimeout(
    () =>
      row.scrollIntoView({
        behavior: reduce ? "auto" : "smooth",
        block: "start",
      }),
    340,
  );
}

type Urgency = "overdue" | "soon" | "upcoming" | "later" | "none";

/** How close a document's deadline is: what colours its row. */
function deadlineUrgency(deadline: string, today = new Date()): { urgency: Urgency; days: number | null } {
  const due = deadline ? new Date(`${deadline}T00:00:00`) : null;
  if (!due || Number.isNaN(due.getTime())) return { urgency: "none", days: null };
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((due.getTime() - midnight.getTime()) / 86_400_000);
  const urgency = days < 0 ? "overdue" : days <= 7 ? "soon" : days <= 30 ? "upcoming" : "later";
  return { urgency, days };
}

function deadlineLabel(deadline: string, days: number | null): string {
  if (days === null) return "";
  if (days < 0) return `Overdue · ${formatDay(deadline)}`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days <= 7) return `Due in ${days} days`;
  return `Due ${formatDay(deadline)}`;
}

const URGENCY_LEGEND: [Urgency, string][] = [
  ["soon", "≤ 7 days"],
  ["upcoming", "≤ 30 days"],
  ["later", "Later"],
  ["none", "No deadline"],
];

/** Documents with a deadline first, soonest first; then the rest, newest first. */
function byDeadline(a: UploadedDocument, b: UploadedDocument): number {
  if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
  if (a.deadline || b.deadline) return a.deadline ? -1 : 1;
  return b.id - a.id;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Drop zone + file picker for documents. */
function DocumentDropzone({ onFiles, disabled }: { onFiles: (files: FileList) => void; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div
      className={`document-dropzone ${dragging ? "dragging" : ""} ${disabled ? "disabled" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (!disabled && event.dataTransfer.files.length) onFiles(event.dataTransfer.files);
      }}
    >
      <p>
        <strong>Drop files here</strong> or{" "}
        <button type="button" disabled={disabled} onClick={() => input.current?.click()}>
          choose files
        </button>
      </p>
      <small>
        PDF, photo (JPG, PNG) or text file, up to {MAX_DOCUMENT_MB} MB. For a paper letter, a phone photo works.
      </small>
      <small>Demo version: please use a sample, not a real ID or a letter with your personal data.</small>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={DOCUMENT_ACCEPT}
        onChange={(event) => {
          if (event.target.files?.length) onFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </div>
  );
}

/**
 * One uploaded document, as a row that opens like a plan stop: its English
 * title, the original file name, and its deadline (which colours the row).
 */
function DocumentRow({
  document,
  expanded,
  rowProps,
  onAsk,
  onDelete,
}: {
  document: UploadedDocument;
  expanded: boolean;
  rowProps: ReturnType<ReturnType<typeof useExpandable<number>>["rowProps"]>;
  onAsk: () => void;
  onDelete: () => void;
}) {
  const { host: aiHost } = useContext(AiHost);
  const ready = document.status === "ready";
  const unrelated = ready && !document.relevant;
  const { urgency, days } = deadlineUrgency(ready ? document.deadline : "");
  const title = ready ? document.title || document.documentType || document.filename : document.filename;
  return (
    <li className={`document-row urgency-${urgency} ${document.status} ${expanded ? "expanded" : ""}`} {...rowProps}>
      <div className="document-row-summary">
        <div className="document-row-titles">
          <strong>{title}</strong>
          {ready && title !== document.filename && <span>{document.filename}</span>}
        </div>
        <span className={`document-row-meta ${document.status}`}>
          {document.status === "processing"
            ? "Reading…"
            : document.status === "failed"
              ? "Couldn't read"
              : unrelated
                ? "Not about your move"
                : deadlineLabel(document.deadline, days)}
        </span>
        <span className="expand-symbol" aria-hidden="true">
          {expanded ? "−" : "+"}
        </span>
      </div>
      <div className="task-expand" aria-hidden={!expanded}>
        <div className="task-expand-inner">
          <div className="document-row-body">
            {document.status === "processing" && (
              <p className="document-note">
                Being read and translated {aiHost === "bfh" ? "by BFH's AI" : "on HelvetiStart's server"}. Typed PDFs
                take seconds; photos and scans can take a few minutes.
              </p>
            )}
            {document.status === "failed" && <p className="document-note error">{document.error}</p>}
            {unrelated && (
              <p className="document-note">
                This doesn't look like something about your move to Switzerland, so HelvetiStart hasn't gone through it.
                Upload letters, contracts, forms or policies to get them explained.
              </p>
            )}
            {ready && !unrelated && document.deadline && (
              <p className={`document-deadline urgency-${urgency}`}>
                <span>Deadline</span>
                {formatDay(document.deadline)}
                {document.deadlineNote && ` · ${document.deadlineNote}`}
              </p>
            )}
            {ready && !unrelated && document.summary && <p className="document-summary">{document.summary}</p>}
            {ready && !unrelated && document.keyDetails.length > 0 && (
              <dl className="document-details">
                {document.keyDetails.map((detail, index) => (
                  <div key={index}>
                    <dt>{detail.label}</dt>
                    <dd>{detail.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="document-actions">
              {ready && !unrelated && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onAsk();
                  }}
                >
                  Ask about it
                </button>
              )}
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onDelete();
                }}
              >
                Delete
              </button>
              <small>{formatSize(document.size)}</small>
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

function Dashboard({
  profile,
  plan,
  userId,
  onReset,
  onLogout,
  onSaveProfile,
  onRebuildPlan,
  onRetryPlan,
  updatingPlan,
  planProblem,
  onDismissProblem,
  site,
  /** A profile update is rebuilding the plan: the skiing animation covers the route. */
  /** Why the plan couldn't be updated (the old plan is still shown). */
}: {
  profile: Profile;
  plan: Plan | null;
  userId: number | null;
  onReset: () => void;
  onLogout: () => void;
  onSaveProfile: (draft: Profile) => Promise<void>;
  onRebuildPlan: () => void;
  onRetryPlan: () => void;
  updatingPlan: boolean;
  planProblem: string | null;
  onDismissProblem: () => void;
  site: SiteSession;
}) {
  const { host: aiHost } = useContext(AiHost);
  // Use the AI-generated stops when available; otherwise fall back to the
  // built-in starter list so the dashboard always renders something.
  const stops = useMemo<Task[]>(() => (plan && plan.stops.length > 0 ? planToTasks(plan.stops) : tasks), [plan]);

  // Done steps are saved by step id (the title for the built-in starter stops),
  // so they survive a refresh and a plan rebuilt after a profile change.
  const [doneSteps, setDoneSteps] = useState<string[]>([]);
  const doneKey = (task: Task) => task.stepId || task.title;
  const completed = useMemo(
    () => stops.filter((task) => doneSteps.includes(doneKey(task))).map((task) => task.id),
    [stops, doneSteps],
  );
  useEffect(() => {
    if (userId == null) return;
    getDoneSteps(userId)
      .then(setDoneSteps)
      .catch(() => {
        // backend unreachable: start with nothing done
      });
  }, [userId]);
  const [selectedTask, setSelectedTask] = useState<Task>(stops[0]);
  // Stops and documents open on hover (mouse) or tap, the same way.
  const { expanded: expandedTask, rowProps: stopRowProps } = useExpandable<number>();
  const { expanded: expandedDocument, rowProps: documentRowProps } = useExpandable<number>();
  const [showEmail, setShowEmail] = useState(false);
  const [showAssistant, setShowAssistant] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [emailCopied, setEmailCopied] = useState(false);

  const [showDocuments, setShowDocuments] = useState(false);
  // The questionnaire (src/Feedback.tsx), for testers and the team.
  const [showFeedback, setShowFeedback] = useState(false);

  // One drawer at a time; "My path" closes them all.
  function openDrawer(drawer: "assistant" | "profile" | "documents" | "feedback" | null) {
    setShowAssistant(drawer === "assistant");
    setShowProfile(drawer === "profile");
    setShowDocuments(drawer === "documents");
    setShowFeedback(drawer === "feedback");
  }
  const openAssistant = () => openDrawer("assistant");
  const anyDrawerOpen = showAssistant || showProfile || showDocuments || showFeedback;

  // The main area shows the plan ("My path"), "How HelvetiStart works" or (on
  // wide screens) Documents, each at its own address, so the browser's back
  // button and a reload keep it.
  const [view, setView] = useState<View>(viewFromAddress);
  useEffect(() => {
    const onHistory = () => setView(viewFromAddress());
    window.addEventListener("popstate", onHistory);
    return () => {
      window.removeEventListener("popstate", onHistory);
      // Leaving the dashboard (log out): the address goes back to the start.
      if (viewFromAddress() !== "path") window.history.replaceState(null, "", import.meta.env.BASE_URL);
    };
  }, []);
  function showView(next: View, section = "") {
    openDrawer(null);
    const url = `${VIEW_URLS[next]}${section ? `#${section}` : ""}`;
    if (`${window.location.pathname}${window.location.hash}` !== url) window.history.pushState(null, "", url);
    if (next === view && section) document.getElementById(section)?.scrollIntoView();
    else if (!section) window.scrollTo(0, 0);
    setView(next);
  }

  // Documents: a page on wide screens, a drawer otherwise. Crossing the width
  // (a resized window, a link opened on a phone) moves it to the other form.
  const wide = useWideScreen();
  const openDocuments = () => (wide ? showView("documents") : openDrawer("documents"));
  useEffect(() => {
    if (!wide && view === "documents") {
      window.history.replaceState(null, "", VIEW_URLS.path);
      setView("path");
      openDrawer("documents");
    } else if (wide && showDocuments) {
      showView("documents");
    }
    // showView and openDrawer only set state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide, view, showDocuments]);

  const activeNav = showAssistant
    ? "assistant"
    : showProfile
      ? "profile"
      : showDocuments
        ? "documents"
        : showFeedback
          ? "feedback"
          : view;

  // The "Ask HelvetiStart" button in the title scrolls away with the page; once
  // it's out of view, the same button floats at the bottom of the screen.
  const titleAskButton = useRef<HTMLButtonElement>(null);
  const [titleAskVisible, setTitleAskVisible] = useState(true);
  useEffect(() => {
    const button = titleAskButton.current;
    if (!button || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setTitleAskVisible(entry.isIntersecting), {
      // The fixed header covers the top 72px of the page.
      rootMargin: "-72px 0px 0px 0px",
    });
    observer.observe(button);
    return () => observer.disconnect();
    // Each view has its own copy of the button.
  }, [view]);

  // When the knowledge base was last checked against the official sources.
  const [sourcesChecked, setSourcesChecked] = useState<string | null>(null);
  useEffect(() => {
    getKbStatus()
      .then((status) => setSourcesChecked(status.lastChecked))
      .catch(() => setSourcesChecked(null));
  }, []);

  // Short AI feedback shown inside a stop once it's marked complete.
  const [feedback, setFeedback] = useState<
    Record<
      number,
      {
        loading: boolean;
        text?: string;
      }
    >
  >({});

  // "Ask HelvetiStart" chat state. A signed-in student's conversation is saved on
  // the server, so it is loaded back when they return.
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  // Lets the student stop an answer that is still being written.
  const chatStop = useRef<AbortController | null>(null);

  useEffect(() => {
    if (userId == null) return;
    getChatHistory(userId)
      .then(setMessages)
      .catch(() => {
        // backend unreachable — start with an empty conversation
      });
  }, [userId]);

  async function clearChat() {
    if (userId != null) await clearChatHistory(userId).catch(() => {});
    setMessages([]);
  }

  // Uploaded documents. One attached in the chat is uploaded at once, so the
  // local AI reads it while the student is still typing. It waits in the
  // composer and is sent together with the text, as one message.
  const [attachedIds, setAttachedIds] = useState<number[]>([]);
  const [attaching, setAttaching] = useState(false);
  const chatTextInput = useRef<HTMLInputElement>(null);
  // Who answers in the chat: A, the model on HelvetiStart's own (the
  // developer's) server, or B, BFH's model, which isn't cleared for personal
  // data yet. B is only offered when the server has it.
  const bfhChatModel = site.chatModels?.bfh ?? null;
  const [chatModelChoice, setChatModelChoice] = useState<ChatModel>(() =>
    localStorage.getItem(CHAT_MODEL_KEY) === "bfh" ? "bfh" : "local",
  );
  const chatModel: ChatModel = bfhChatModel ? chatModelChoice : "local";
  const [modelMenu, setModelMenu] = useState(false);
  function chooseChatModel(model: ChatModel) {
    setChatModelChoice(model);
    localStorage.setItem(CHAT_MODEL_KEY, model);
    setModelMenu(false);
  }
  // What the assistant is doing for the message just sent.
  const [chatStage, setChatStage] = useState<"reading" | "answering">("answering");
  const chatFileInput = useRef<HTMLInputElement>(null);
  const {
    documents: uploads,
    upload,
    remove: removeUpload,
    keep: keepUpload,
    merge: mergeUploads,
    uploadError,
  } = useDocuments(userId, () => {});
  const attachedDocs = uploads.filter((document) => attachedIds.includes(document.id));
  // The Documents section lists the files the student chose to keep there.
  const savedDocs = useMemo(() => uploads.filter((document) => document.saved).sort(byDeadline), [uploads]);
  // Files shared in the chat: after the answer, the student is asked whether to
  // keep each one in Documents.
  const [saveOffers, setSaveOffers] = useState<number[]>([]);
  // Files the student was already asked about: never asked twice, whether they
  // said no, or just went on chatting.
  const askedToSave = useRef(new Set<number>());
  const offeredDocs = uploads.filter(
    (document) => saveOffers.includes(document.id) && !document.saved && document.status === "ready",
  );

  async function attachInChat(files: FileList) {
    setAttaching(true);
    const added = await upload(files, { saved: false });
    setAttaching(false);
    setAttachedIds((current) => [...current, ...added.map((document) => document.id)]);
  }

  // What a document is, from what the AI worked out while reading it (no new
  // model call): the reply when a document is sent without a question.
  const describeDocument = (document: UploadedDocument) =>
    [
      // The English title first, then the file name the student recognises.
      `I've read **${document.title || document.documentType || document.filename}**${
        document.title || document.documentType ? ` (${document.filename})` : ""
      }.`,
      document.summary,
      ...document.keyDetails.slice(0, 5).map((detail) => `- ${detail.label}: **${detail.value}**`),
      "Ask me anything about it, for example what you need to do next.",
    ]
      .filter(Boolean)
      .join("\n");

  // "Ask about it": the chat opens with the document attached, and the student
  // asks their own question; it is sent together with the document.
  function askAboutDocument(document: UploadedDocument) {
    openDrawer("assistant");
    setAttachedIds((current) => (current.includes(document.id) ? current : [...current, document.id]));
    // Once the drawer is open.
    window.setTimeout(() => chatTextInput.current?.focus(), EXIT_MS);
  }

  const firstName = profile.firstName.trim();
  // Steps whose details the local AI is still writing (the plan is shown meanwhile).
  const writingCount = stops.filter((task) => task.pending).length;

  // Derive the arrival strip from the known profile info.
  const arrivalDate = profile.arrival ? new Date(profile.arrival) : null;
  const hasArrival = arrivalDate !== null && !Number.isNaN(arrivalDate.getTime());
  const arrivalLabel = hasArrival
    ? arrivalDate!.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase()
    : "—";
  const daysToGo = hasArrival ? Math.ceil((arrivalDate!.getTime() - Date.now()) / 86_400_000) : null;
  const arrivalCountdown =
    daysToGo === null
      ? ""
      : daysToGo > 1
        ? `${daysToGo} days to go`
        : daysToGo === 1
          ? "Tomorrow"
          : daysToGo === 0
            ? "Today"
            : "Arrived";
  const arrivalText = hasArrival
    ? arrivalDate!.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

  // The email draft, built from the student's own answers.
  const emailParagraphs = [
    "Dear Sir or Madam,",
    [
      firstName ? `My name is ${firstName} and I am` : "I am",
      `an incoming ${profile.degree.toLowerCase()} student at ${profile.university}.`,
      arrivalText && `I plan to arrive in Bern on ${arrivalText}.`,
    ]
      .filter(Boolean)
      .join(" "),
    `I'm writing to confirm the required documents and next steps for ${selectedTask.title.toLowerCase()}. Could you please let me know if I need to book an appointment in advance?`,
    `Kind regards,${firstName ? `\n${firstName}` : ""}`,
  ];

  // The first stop in plan order that isn't done yet: what to do next.
  const nextStop = stops.find((task) => !completed.includes(task.id));

  // "In Switzerland" or "At BFH", or every stop. Stop numbers stay those of the whole plan.
  // Settling in Switzerland comes first, then BFH, then everything together.
  const [sectionFilter, setSectionFilter] = useState<"all" | Section>("switzerland");
  const hasBfhSection = stops.some((task) => task.section === "bfh");
  const sectionOf = (task: Task): Section => task.section ?? "switzerland";
  // Progress counts the stops of the tab the student is looking at.
  const sectionStops = () => (sectionFilter === "all" || !hasBfhSection ? stops : visibleStops);
  const visibleStops = useMemo(
    () => (sectionFilter === "all" ? stops : stops.filter((task) => (task.section ?? "switzerland") === sectionFilter)),
    [stops, sectionFilter],
  );
  const progressStops = sectionStops();
  const progressDone = progressStops.filter((task) => completed.includes(task.id)).length;
  const progress = progressStops.length ? Math.round((progressDone / progressStops.length) * 100) : 0;

  const groupedTasks = useMemo(
    () =>
      visibleStops.reduce<Record<string, Task[]>>((groups, task) => {
        groups[task.phase] = [...(groups[task.phase] || []), task];
        return groups;
      }, {}),
    [visibleStops],
  );

  // Mark a stop complete/incomplete. On completion, ask the local AI for a
  // short note about what it unlocks and what to focus on next.
  async function toggleTask(stop: Task) {
    const id = stop.id;
    const willComplete = !completed.includes(id);
    const key = doneKey(stop);
    const next = willComplete ? [...doneSteps, key] : doneSteps.filter((done) => done !== key);
    setDoneSteps(next);
    if (userId != null) {
      saveDoneSteps(userId, next).catch(() => {
        // not saved: it stays done for this visit
      });
    }

    if (!willComplete) {
      setFeedback((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      return;
    }

    setFeedback((current) => ({ ...current, [id]: { loading: true } }));
    try {
      const remaining = stops.filter((t) => t.id !== id && !completed.includes(t.id)).map((t) => t.title);
      const text = await getStopFeedback(profile, stop.title, remaining);
      setFeedback((current) => ({ ...current, [id]: { loading: false, text } }));
    } catch {
      setFeedback((current) => ({
        ...current,
        [id]: { loading: false, text: "" },
      }));
    }
  }

  // Send a question to the local AI assistant, together with any documents
  // attached to it. If one is still being read, the question waits for it, so
  // there is one answer that covers both.
  async function sendChat(text: string, withDocuments: number[] = attachedIds) {
    const question = text.trim();
    if ((!question && withDocuments.length === 0) || chatBusy) return;
    setChatInput("");
    setAttachedIds([]);
    // Sending another message without answering the save question means no.
    setSaveOffers([]);
    // Error replies shown in the chat aren't part of the conversation.
    const history = messages.filter((m) => (m.role === "user" && m.text) || m.sources);
    const attachments = uploads
      .filter((document) => withDocuments.includes(document.id))
      .map((document) => document.filename);
    setMessages((current) => [...current, { role: "user", text: question, attachments }]);
    setChatBusy(true);
    const stop = new AbortController();
    chatStop.current = stop;
    try {
      let read: UploadedDocument[] = [];
      if (withDocuments.length > 0 && userId != null) {
        setChatStage("reading");
        read = await waitForDocuments(userId, withDocuments, stop.signal);
        // The list refreshes every few seconds; the files just read are newer.
        mergeUploads(read);
      }
      setChatStage("answering");
      // A file with nothing to do with the move (a photo of people, a meme)
      // isn't worked through: the assistant says so, gently, and asks what the
      // student needs.
      const read_ = read.filter((document) => document.status === "ready");
      const ready = read_.filter((document) => document.relevant);
      const unrelated = read_
        .filter((document) => !document.relevant)
        .map(
          (document) =>
            `I'm not sure how **${document.filename}** relates to your move to Switzerland, so I haven't gone through it. I can help with letters, contracts, forms, policies or anything from your university or the authorities. If there's something in it you need help with, just tell me what you'd like to know.`,
        );
      const unreadable = read
        .filter((document) => document.status === "failed")
        .map((document) => `I couldn't read **${document.filename}**. ${document.error ?? ""}`);
      // Ask once per file whether to keep it in Documents.
      const offer = () => {
        const unsaved = ready
          .filter((document) => !document.saved && !askedToSave.current.has(document.id))
          .map((document) => document.id);
        unsaved.forEach((id) => askedToSave.current.add(id));
        if (unsaved.length) setSaveOffers(unsaved);
      };
      // No question, or only unrelated files: answer without the model.
      if (!question || (withDocuments.length > 0 && ready.length === 0 && unrelated.length > 0)) {
        const text = [...ready.map(describeDocument), ...unrelated, ...unreadable].join("\n\n");
        setMessages((current) => [...current, { role: "ai", text }]);
        offer();
        return;
      }
      const { answer, sources } = await askAssistant(
        profile,
        question,
        userId,
        history,
        stop.signal,
        ready.map((document) => document.id),
        // So the assistant doesn't call a step late that the student has done.
        stops.filter((task) => completed.includes(task.id)).map((task) => task.title),
        chatModel,
      );
      setMessages((current) => [
        ...current,
        {
          role: "ai",
          text: [...unrelated, ...unreadable, answer].join("\n\n"),
          sources,
        },
      ]);
      offer();
    } catch (err) {
      if (stop.signal.aborted) {
        // Stopped by the student: take the message back out of the conversation
        // and return it to the composer, ready to edit or resend.
        setMessages((current) => {
          const last = current[current.length - 1];
          return last?.role === "user" && last.text === question ? current.slice(0, -1) : current;
        });
        setChatInput(question);
        setAttachedIds(withDocuments);
      } else {
        setMessages((current) => [...current, { role: "ai", text: (err as Error).message }]);
      }
    } finally {
      chatStop.current = null;
      setChatBusy(false);
    }
  }

  function stopChat() {
    chatStop.current?.abort();
  }

  // Documents, shown as a page on wide screens and as a drawer otherwise.
  const documentsUpload = (
    <>
      <DocumentDropzone onFiles={(files) => upload(files)} disabled={userId == null} />
      {userId == null && <p className="document-note error">Sign in to upload documents.</p>}
      {uploadError && <p className="document-note error">{uploadError}</p>}
    </>
  );
  const documentsList = savedDocs.length > 0 && (
    <>
      <ul className="urgency-legend" aria-label="Colours show how soon a document is due">
        {URGENCY_LEGEND.map(([urgency, label]) => (
          <li key={urgency} className={`urgency-${urgency}`}>
            {label}
          </li>
        ))}
      </ul>
      <ul className="document-rows">
        {savedDocs.map((document) => (
          <DocumentRow
            key={document.id}
            document={document}
            expanded={expandedDocument === document.id}
            rowProps={documentRowProps(document.id)}
            onAsk={() => askAboutDocument(document)}
            onDelete={() => removeUpload(document.id)}
          />
        ))}
      </ul>
    </>
  );
  const askButton = (
    <button ref={titleAskButton} className="assistant-button" type="button" onClick={openAssistant}>
      <EdelweissIcon />
      Ask HelvetiStart
    </button>
  );

  // The navigation: in the sidebar on wide screens, in the header's menu otherwise.
  const nav: NavItem[] = [
    {
      id: "path",
      label: "My path",
      icon: "nav-pixel",
      active: activeNav === "path",
      onClick: () => showView("path"),
    },
    {
      id: "assistant",
      label: "Ask HelvetiStart",
      icon: "edelweiss",
      active: activeNav === "assistant",
      onClick: openAssistant,
    },
    {
      id: "documents",
      label: "Documents",
      icon: "nav-lines",
      active: activeNav === "documents",
      onClick: openDocuments,
    },
    {
      id: "how",
      label: "How it works",
      icon: "nav-how",
      active: activeNav === "how",
      onClick: () => showView("how"),
    },
    // The user test's questionnaire (src/Feedback.tsx), as in Flatty.
    {
      id: "feedback",
      label: "Feedback",
      icon: "nav-feedback",
      active: activeNav === "feedback",
      onClick: () => openDrawer("feedback"),
    },
  ];
  // Online test (server/src/site_gate.ts): forget the tester code, or the
  // developer password, on this device. The saved login goes too, so the next
  // person on a shared device starts fresh.
  const sessionInfo = site.tester ? (
    <div className="site-session">
      <p>User test</p>
      <strong>Session {site.tester.id}</strong>
      <a href="/__gate/logout" onClick={() => clearSession()}>
        End test session
      </a>
    </div>
  ) : site.developer ? (
    <div className="site-session">
      <a href="/__gate/logout" onClick={() => clearSession()}>
        Lock site
      </a>
    </div>
  ) : null;
  const sourcesInfo = (
    <>
      {sessionInfo}
      <p>Sources last checked</p>
      <strong>{sourcesChecked ? formatDay(sourcesChecked) : "—"}</strong>
      <details className="verify-info">
        <summary>How we verify information</summary>
        <p>
          Answers come only from official federal, Canton of Bern and City of Bern pages, fetched from an approved list
          of sites, and from BFH Business School’s own handbook and information sheets for incoming students. Which
          steps you get, which forms and BFH’s deadlines are decided by fixed rules; the AI only explains them. Any
          figure the AI writes must appear in the sources, and pages are re-checked so changes get noticed. Always
          confirm on the linked official source.
        </p>
      </details>
    </>
  );

  return (
    <main className="dashboard-shell">
      <AppHeader
        compact
        onReset={onReset}
        // Pressing "My profile" again closes it.
        onOpenProfile={() => openDrawer(showProfile ? null : "profile")}
        // The menu drops down over the section that is open; only "My profile" closes.
        onMenuButton={() => showProfile && openDrawer(null)}
        profileActive={showProfile}
        initials={initialsOf(profile.firstName)}
        nav={nav}
        menuFooter={sourcesInfo}
      />
      <div className="dashboard-layout">
        <aside className="sidebar">
          <nav aria-label="Main">
            {nav.map((item) => (
              <button
                key={item.id}
                className={`nav-item ${item.active ? "active" : ""}`}
                type="button"
                onClick={item.onClick}
              >
                <NavIcon icon={item.icon} /> {item.label}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">{sourcesInfo}</div>
        </aside>

        {view === "how" ? (
          <section className="dashboard-main how-main">
            <HowItWorks embedded askButton={askButton} />
          </section>
        ) : view === "documents" ? (
          <section className="dashboard-main documents-main">
            <div className="dashboard-title">
              <div>
                <h1>Documents</h1>
                <p>{DOCUMENTS_INTRO}</p>
              </div>
              {askButton}
            </div>
            <div className="documents-page">
              <div className="documents-page-upload">{documentsUpload}</div>
              <div className="documents-page-list">
                {documentsList || (
                  <p className="documents-empty">
                    No documents yet. Upload one, or share one in the chat and keep it here.
                  </p>
                )}
              </div>
            </div>
          </section>
        ) : (
          <section className="dashboard-main">
            <div className="dashboard-title">
              <div>
                <h1>Grüezi{firstName ? `, ${firstName}` : ""}.</h1>
                <p>Here’s your path to a smooth start in Bern.</p>
              </div>
              {askButton}
            </div>

            <div className="overview-strip">
              <div className="strip-progress">
                <div
                  className="progress-ring"
                  style={
                    {
                      "--progress": `${progress * 3.6}deg`,
                    } as React.CSSProperties
                  }
                >
                  <span>{progress}%</span>
                </div>
                <div>
                  <p>
                    Your progress
                    {hasBfhSection && sectionFilter !== "all" && ` · ${SECTION_LABELS[sectionFilter]}`}
                  </p>
                  <strong>
                    {progressDone} of {progressStops.length} stops complete
                  </strong>
                </div>
              </div>
              <div className="strip-divider" />
              <div className="strip-date">
                <p>Arrival in {profile.canton || "Bern"}</p>
                <strong>{arrivalLabel}</strong>
                {arrivalCountdown && <span>{arrivalCountdown}</span>}
              </div>
              <p className="strip-hint">Hover or tap a stop to see what you need</p>
            </div>

            <section className="timeline train-timeline">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Your route</p>
                  <h2>{nextStop ? `Next stop: ${nextStop.title}` : "All stops complete"}</h2>
                </div>
                <span>Personalised for {profile.status}</span>
              </div>
              {hasBfhSection && (
                <div className="section-tabs" role="tablist" aria-label="Plan sections">
                  {(["switzerland", "bfh", "all"] as const).map((key) => {
                    const inSection = key === "all" ? stops : stops.filter((task) => sectionOf(task) === key);
                    const done = inSection.filter((task) => completed.includes(task.id)).length;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={sectionFilter === key}
                        className={`section-tab ${sectionFilter === key ? "active" : ""}`}
                        onClick={() => setSectionFilter(key)}
                      >
                        <span className="tab-label">{key === "all" ? "All steps" : SECTION_LABELS[key]}</span>
                        <span className="tab-label-short" aria-hidden="true">
                          {key === "all" ? "All" : SHORT_SECTION_LABELS[key]}
                        </span>
                        <span className="tab-count">
                          {done}/{inSection.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {/* Bachelor's students get no BFH steps (plan-rules.ts), so no tabs: say why. */}
              {!hasBfhSection && stops.length > 0 && !INCOMING_DEGREES.includes(profile.degree) && (
                <p className="section-note">
                  BFH’s own steps (IS-Academia, Learning Agreement, Welcome Days) are written for exchange and double
                  degree students, so your plan covers your move to Switzerland.
                </p>
              )}
              {planProblem && (
                <div className="plan-note plan-problem" role="alert">
                  <strong>Your plan still shows your previous details</strong>
                  <p>{planProblem} Your new details are saved. Refresh the app, or try again in a minute.</p>
                  <div className="plan-note-actions">
                    <button className="outline-button" type="button" onClick={onRetryPlan}>
                      Try again
                    </button>
                    <button className="text-button" type="button" onClick={() => window.location.reload()}>
                      Refresh the app
                    </button>
                    <button className="text-button" type="button" onClick={onDismissProblem}>
                      Dismiss
                    </button>
                  </div>
                </div>
              )}
              {updatingPlan ? (
                <SkiUpdate />
              ) : (
                <>
                  {writingCount > 0 && (
                    <p className="plan-writing" role="status">
                      <EdelweissIcon thinking size={18} />
                      Writing the details of your steps from the official sources · {stops.length -
                        writingCount} of {stops.length} ready
                    </p>
                  )}
                  {plan?.note && (
                    <div className="plan-note">
                      <strong>{plan.unsupported ? "Not available yet" : "No personalised plan"}</strong>
                      <p>{plan.note} Below is a general overview in the meantime.</p>
                      {plan.retryable && (
                        <div className="plan-note-actions">
                          <button className="outline-button" type="button" onClick={onRetryPlan}>
                            Try again
                          </button>
                          <button className="text-button" type="button" onClick={() => window.location.reload()}>
                            Refresh the app
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {plan?.notice && <p className="plan-notice">{plan.notice}</p>}
                  {/* Keyed by the tab, so switching tabs fades the stops in again. */}
                  <div className="train-route" key={sectionFilter}>
                    {Object.entries(groupedTasks).map(([phase, phaseTasks]) => (
                      <div className="timeline-phase" key={phase}>
                        <p className="phase-label">{phase}</p>
                        {phaseTasks.map((task) => {
                          const isDone = completed.includes(task.id);
                          const isExpanded = expandedTask === task.id;
                          const rowProps = stopRowProps(task.id, () => setSelectedTask(task));
                          return (
                            <article
                              className={`task-row ${isExpanded ? "expanded" : ""} ${isDone ? "done" : ""}`}
                              key={task.id}
                              {...rowProps}
                              onClick={(event) => {
                                const row = event.currentTarget;
                                rowProps.onClick();
                                if (!isExpanded) scrollToStopOnPhones(row);
                              }}
                            >
                              <div className="station-column" aria-hidden="true">
                                <span className="rail" />
                                <span className="station">{isDone && "✓"}</span>
                              </div>
                              <div className="task-copy">
                                <div className="task-summary">
                                  <div>
                                    <span className="stop-number">
                                      Stop {task.id}
                                      {hasBfhSection &&
                                        sectionFilter === "all" &&
                                        ` · ${SECTION_LABELS[sectionOf(task)]}`}
                                      {task.pending && <em className="stop-writing"> · writing details…</em>}
                                    </span>
                                    <h3>{task.title}</h3>
                                    {task.alert && !isDone && <p className="task-alert">{task.alert}</p>}
                                  </div>
                                  <div className="task-meta">
                                    <span>{task.deadline}</span>
                                    <i>{task.time}</i>
                                  </div>
                                </div>
                                <div className="task-expand" aria-hidden={!isExpanded}>
                                  <div className="task-expand-inner">
                                    <p>{task.description}</p>
                                    {task.personalisedBecause && (
                                      <p className="personalised-because">
                                        <span>For you</span>
                                        {task.personalisedBecause}
                                      </p>
                                    )}
                                    {task.caution && (
                                      <p className="task-caution">
                                        <span>Check before you act</span>
                                        {task.caution}
                                      </p>
                                    )}
                                    <div className="expanded-details">
                                      <div>
                                        {task.documents.length > 0 && (
                                          <>
                                            <span>Bring with you</span>
                                            <ul>
                                              {task.documents.map((document) => (
                                                <li key={document}>{document}</li>
                                              ))}
                                            </ul>
                                          </>
                                        )}
                                      </div>
                                      <div className="expanded-actions">
                                        {task.sourceUrl ? (
                                          <a
                                            href={task.sourceUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            title={task.source}
                                            onClick={(event) => event.stopPropagation()}
                                          >
                                            Official source ↗
                                          </a>
                                        ) : (
                                          task.source && <span className="guidance-tag">Coordinator guidance</span>
                                        )}
                                        {task.formUrl && (
                                          <a
                                            className="form-button"
                                            href={task.formUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            onClick={(event) => event.stopPropagation()}
                                          >
                                            {task.formLabel || "Open the form"} ↗
                                            {task.formLang === "de" && <small>in German</small>}
                                          </a>
                                        )}
                                        {task.emailTo && (
                                          <button
                                            className="outline-button"
                                            type="button"
                                            onClick={(event) => {
                                              event.stopPropagation();
                                              setSelectedTask(task);
                                              setShowEmail(true);
                                            }}
                                          >
                                            Draft an email
                                          </button>
                                        )}
                                        <button
                                          className={`primary-button ${isDone ? "completed" : ""}`}
                                          type="button"
                                          onClick={(event) => {
                                            event.stopPropagation();
                                            toggleTask(task);
                                          }}
                                        >
                                          {isDone ? "Completed" : "Mark complete"}
                                        </button>
                                      </div>
                                    </div>
                                    {feedback[task.id] && (
                                      <div className={`stop-feedback ${feedback[task.id].loading ? "loading" : ""}`}>
                                        <span className="feedback-spark" aria-hidden="true" />
                                        <p>
                                          {feedback[task.id].loading
                                            ? "HelvetiStart is updating your path…"
                                            : feedback[task.id].text || "Marked complete."}
                                        </p>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <span className="expand-symbol" aria-hidden="true">
                                {isExpanded ? "−" : "+"}
                              </span>
                            </article>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </>
              )}
              <p className="timeline-disclaimer">
                Guidance, not legal advice. Rules can change and depend on your situation: always confirm critical
                details with the responsible authority or BFH’s International Office (international.business@bfh.ch).
              </p>
            </section>
          </section>
        )}
      </div>

      {/* The user test's questionnaire, opened from the sidebar or the menu. */}
      <Presence show={showFeedback}>
        {() => <Feedback tester={site.tester} onClose={() => openDrawer(null)} />}
      </Presence>

      {/* The same button, kept in reach once the title has scrolled away (always on phones). */}
      <button
        className={`assistant-fab ${
          !titleAskVisible && !anyDrawerOpen ? "visible" : ""
        } ${anyDrawerOpen ? "hidden" : ""}`}
        type="button"
        onClick={openAssistant}
        aria-label="Ask HelvetiStart"
        tabIndex={!titleAskVisible && !anyDrawerOpen ? 0 : -1}
      >
        <EdelweissIcon />
        <span>Ask HelvetiStart</span>
      </button>

      <Presence show={showEmail}>
        {() => (
          <div className="modal-backdrop" onMouseDown={() => setShowEmail(false)}>
            <section className="modal" onMouseDown={(event) => event.stopPropagation()}>
              <CloseButton className="modal-close" onClick={() => setShowEmail(false)} />
              <p className="eyebrow">AI email draft</p>
              <h2>Ready to send</h2>
              <p className="modal-subtitle">
                Drafted for the {selectedTask.emailTo}. Review the details before sending.
              </p>
              <div className="email-fields">
                <p>
                  <span>Subject</span>
                  Question about {selectedTask.title.toLowerCase()}
                </p>
                <div className="email-body">
                  {emailParagraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>
              </div>
              <div className="modal-actions">
                <button className="back-button" type="button" onClick={() => setShowEmail(false)}>
                  Cancel
                </button>
                <button
                  className="primary-button"
                  type="button"
                  onClick={async () => {
                    const draft = `Subject: Question about ${selectedTask.title.toLowerCase()}\n\n${emailParagraphs.join("\n\n")}`;
                    await navigator.clipboard?.writeText(draft);
                    setEmailCopied(true);
                    window.setTimeout(() => setEmailCopied(false), 2000);
                  }}
                >
                  {emailCopied ? "Copied to clipboard" : "Copy email"}
                </button>
              </div>
            </section>
          </div>
        )}
      </Presence>

      <Presence show={showAssistant}>
        {() => (
          <div className="assistant-drawer">
            <div className="drawer-heading">
              <div>
                <p className="eyebrow">Official sources only</p>
                <h2>Ask HelvetiStart</h2>
              </div>
              <CloseButton onClick={() => setShowAssistant(false)} />
            </div>
            {bfhChatModel && (
              <div className="model-picker">
                <button
                  type="button"
                  className={`model-button ${chatModel === "bfh" ? "external" : ""}`}
                  aria-haspopup="true"
                  aria-expanded={modelMenu}
                  onClick={() => setModelMenu((open) => !open)}
                >
                  <span className="model-letter">{chatModel === "bfh" ? "B" : "A"}</span>
                  {chatModel === "bfh" ? "Model on BFH’s server" : "Model on the developer’s server"}
                  <ChevronIcon />
                </button>
                <Presence show={modelMenu}>
                  {() => (
                    <>
                      <div className="model-backdrop" onClick={() => setModelMenu(false)} />
                      <div className="model-menu" role="radiogroup" aria-label="Who answers">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={chatModel === "local"}
                          className={chatModel === "local" ? "chosen" : ""}
                          onClick={() => chooseChatModel("local")}
                        >
                          <span className="model-letter">A</span>
                          <span>
                            <strong>Local model on the developer’s server</strong>
                            <small>
                              {site.chatModels?.local} · Your questions, profile and documents stay on HelvetiStart’s
                              own server.
                            </small>
                          </span>
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={chatModel === "bfh"}
                          className={chatModel === "bfh" ? "chosen" : ""}
                          onClick={() => chooseChatModel("bfh")}
                        >
                          <span className="model-letter">B</span>
                          <span>
                            <strong>Local model on BFH’s server</strong>
                            <em className="model-warning">Not yet safe for personal data</em>
                            <small>
                              {bfhChatModel} · A larger model, with slower answers. Your question, your profile details
                              and any attached document go to BFH’s inference service.
                            </small>
                          </span>
                        </button>
                        <a
                          className="model-more"
                          href={`${HOW_IT_WORKS_URL}#assistant`}
                          onClick={(event) => {
                            event.preventDefault();
                            setModelMenu(false);
                            showView("how", "assistant");
                          }}
                        >
                          What happens to your question
                        </a>
                      </div>
                    </>
                  )}
                </Presence>
              </div>
            )}
            <div className="assistant-thread">
              {messages.length === 0 && !chatBusy && (
                <div className="assistant-empty">
                  <EdelweissIcon size={34} />
                  <p>Hi{firstName ? ` ${firstName}` : ""}, what would you like to know about your move?</p>
                </div>
              )}
              {messages.map((message, index) => (
                <div key={index} className={`chat-msg ${message.role}`}>
                  {message.role === "ai" && <EdelweissIcon />}
                  <div className="chat-bubble">
                    {message.attachments && message.attachments.length > 0 && (
                      <div className="chat-bubble-files">
                        {message.attachments.map((filename) => (
                          <span key={filename}>
                            <PaperclipIcon />
                            {filename}
                          </span>
                        ))}
                      </div>
                    )}
                    {message.role === "ai" ? <RichText text={message.text} /> : message.text && <p>{message.text}</p>}
                    {message.sources && message.sources.length > 0 && (
                      <details className="chat-sources-toggle">
                        <summary>Sources ({message.sources.length})</summary>
                        <div className="chat-sources">
                          {message.sources.map((source) => {
                            const label = `[${(source.refs ?? [source.n]).join(", ")}] ${source.title}`;
                            // The app's own page opens inside the app, not in a new tab.
                            const inApp = source.url === "/how-it-works";
                            return inApp ? (
                              <a
                                key={source.n}
                                href={HOW_IT_WORKS_URL}
                                onClick={(event) => {
                                  event.preventDefault();
                                  showView("how");
                                }}
                              >
                                {label}
                              </a>
                            ) : source.url ? (
                              <a key={source.n} href={source.url} target="_blank" rel="noreferrer">
                                {label} ↗
                              </a>
                            ) : (
                              <span key={source.n}>{label}</span>
                            );
                          })}
                        </div>
                      </details>
                    )}
                  </div>
                </div>
              ))}
              {!chatBusy &&
                offeredDocs.map((document) => (
                  <div key={`save-${document.id}`} className="chat-msg ai">
                    <EdelweissIcon />
                    <div className="chat-bubble save-offer">
                      <p>
                        Do you want to keep{" "}
                        <strong>{document.title || document.documentType || document.filename}</strong> in your
                        Documents? You can come back to it there
                        {document.deadline ? " and see its deadline at a glance" : ""}.
                      </p>
                      <div className="save-offer-actions">
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() => {
                            keepUpload(document.id);
                            setSaveOffers((current) => current.filter((id) => id !== document.id));
                          }}
                        >
                          Save to Documents
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => setSaveOffers((current) => current.filter((id) => id !== document.id))}
                        >
                          No thanks
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              {chatBusy && (
                <div className="chat-msg ai thinking">
                  <EdelweissIcon thinking size={26} />
                  <p className="chat-thinking">
                    {chatStage === "reading" ? "Reading your document…" : "Checking official sources…"}
                  </p>
                </div>
              )}
            </div>
            {messages.length === 0 && !chatBusy && (
              <div className="suggestions">
                <button type="button" onClick={() => sendChat("Can I work while studying?")}>
                  Can I work while studying?
                </button>
                <button type="button" onClick={() => sendChat("Which insurance do I need?")}>
                  Which insurance do I need?
                </button>
                <button type="button" onClick={() => sendChat("How do I register with my commune?")}>
                  How do I register with my commune?
                </button>
              </div>
            )}
            {messages.length > 0 && !chatBusy && (
              <button className="chat-clear" type="button" onClick={clearChat}>
                Clear chat
              </button>
            )}
            {(attachedDocs.length > 0 || attaching || uploadError) && (
              <div className="chat-attachments">
                {attachedDocs.map((document) => (
                  <span
                    key={document.id}
                    className={`chat-attachment ${document.status === "processing" ? "reading" : ""}`}
                  >
                    {document.filename}
                    <em>
                      {document.status === "processing"
                        ? "reading…"
                        : document.status === "ready"
                          ? "read"
                          : "couldn't read"}
                    </em>
                    <button
                      type="button"
                      aria-label={`Remove ${document.filename}`}
                      title="Remove from this message"
                      onClick={() => setAttachedIds((current) => current.filter((id) => id !== document.id))}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {attaching && <span className="chat-attachment reading">Uploading…</span>}
                {uploadError && <span className="chat-attachment error">{uploadError}</span>}
              </div>
            )}
            <form
              className="assistant-input with-attach"
              onSubmit={(event) => {
                event.preventDefault();
                sendChat(chatInput);
              }}
            >
              <button
                type="button"
                className="attach-button"
                aria-label="Share a document"
                title={userId == null ? "Sign in to share documents" : "Share a document"}
                disabled={userId == null}
                onClick={() => chatFileInput.current?.click()}
              >
                <PaperclipIcon />
              </button>
              <input
                ref={chatFileInput}
                type="file"
                multiple
                hidden
                accept={DOCUMENT_ACCEPT}
                onChange={(event) => {
                  if (event.target.files?.length) attachInChat(event.target.files);
                  event.target.value = "";
                }}
              />
              <input
                aria-label="Ask a question"
                ref={chatTextInput}
                placeholder={attachedDocs.length > 0 ? "Ask about this document…" : "Ask about your move…"}
                value={chatInput}
                onChange={(event) => setChatInput(event.target.value)}
                disabled={chatBusy}
              />
              {chatBusy ? (
                // The keys make these two separate elements. As one reused element,
                // a click on Stop turned it into the submit button mid-click and
                // sent the question again.
                <button key="stop" type="button" aria-label="Stop the answer" title="Stop" onClick={stopChat}>
                  <StopIcon />
                </button>
              ) : (
                <button
                  key="send"
                  type="submit"
                  aria-label="Send question"
                  disabled={(!chatInput.trim() && attachedIds.length === 0) || attaching}
                >
                  <ArrowIcon />
                </button>
              )}
            </form>
            {chatModel === "bfh" ? (
              <p className="assistant-footnote external">
                BFH’s server · Not yet safe for personal data: leave out names, numbers and private documents
              </p>
            ) : (
              <p className="assistant-footnote">
                {aiHost === "bfh" ? "AI hosted by BFH" : "Local model on the developer’s server"} · Check details on the
                official source
              </p>
            )}
          </div>
        )}
      </Presence>

      <Presence show={showDocuments && !wide}>
        {() => (
          <div className="assistant-drawer documents-drawer">
            <div className="drawer-heading">
              <div>
                <p className="eyebrow">Translate and understand</p>
                <h2>Documents</h2>
              </div>
              <CloseButton onClick={() => openDrawer(null)} />
            </div>
            <section className="documents-section">
              <p className="profile-intro">{DOCUMENTS_INTRO}</p>
              {documentsUpload}
              {documentsList}
            </section>
          </div>
        )}
      </Presence>

      <Presence show={showProfile}>
        {() => (
          <ProfilePanel
            profile={profile}
            userId={userId}
            onClose={() => setShowProfile(false)}
            onLogout={site.tester ? undefined : onLogout}
            onSave={onSaveProfile}
            onRebuildPlan={() => {
              // Close the drawer so the student sees their plan being redone.
              openDrawer(null);
              onRebuildPlan();
            }}
          />
        )}
      </Presence>
    </main>
  );
}

function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

/**
 * "My profile": shows what HelvetiStart has stored for the student (loaded from the
 * server, not just this browser), how their citizenship was classified, and
 * lets them correct it and rebuild their plan.
 */
function ProfilePanel({
  profile,
  userId,
  onClose,
  onSave,
  onRebuildPlan,
  onLogout,
  /** Absent in the user test, where "End test session" does it. */
}: {
  profile: Profile;
  userId: number | null;
  onClose: () => void;
  onLogout?: () => void;
  onSave: (draft: Profile) => Promise<void>;
  onRebuildPlan: () => void;
}) {
  const { host: aiHost, bfhChat } = useContext(AiHost);
  const [draft, setDraft] = useState<Profile>(profile);
  const [stored, setStored] = useState<"loading" | "ok" | "unavailable">("loading");
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState<"saved" | "error" | "past" | null>(null);
  const citizenship = useCitizenship(draft.nationality);
  const updateButton = useRef<HTMLButtonElement>(null);

  // After a save, bring "Update my plan" into view and focus it.
  useEffect(() => {
    if (saveResult !== "saved") return;
    updateButton.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
    updateButton.current?.focus({ preventScroll: true });
  }, [saveResult]);

  useEffect(() => {
    if (userId == null) {
      setStored("unavailable");
      return;
    }
    getProfileDetails(userId)
      .then((details) => {
        if (details) setDraft((current) => mergeProfile(current, details.profile));
        setStored(details ? "ok" : "unavailable");
      })
      .catch(() => setStored("unavailable"));
  }, [userId]);

  // The citizenship group is derived on the server, so it doesn't count as an edit.
  const dirty = (Object.keys(draft) as (keyof Profile)[]).some(
    (key) => key !== "status" && draft[key] !== profile[key],
  );

  function set(field: keyof Profile, value: string) {
    setDraft((current) => withAnswer(current, field, value));
    setSaveResult(null);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (draft.arrival < todayIso()) {
      setSaveResult("past");
      return;
    }
    setSaving(true);
    try {
      await onSave(draft);
      setSaveResult("saved");
    } catch {
      setSaveResult("error");
    } finally {
      setSaving(false);
    }
  }

  const select = (field: keyof typeof OPTIONS) => (
    <select value={draft[field]} onChange={(event) => set(field, event.target.value)}>
      <Options field={field} />
    </select>
  );

  return (
    <div className="assistant-drawer profile-drawer">
      <div className="drawer-heading">
        <h2>My profile</h2>
        <CloseButton onClick={onClose} />
      </div>

      <p className="profile-intro">
        {stored === "ok"
          ? `These are the details saved for your account. Only HelvetiStart's AI uses them: on ${aiHost === "bfh" ? "BFH's servers" : "HelvetiStart's own server"}${aiHost === "local" && bfhChat ? ", or on BFH's server for chat questions you send there" : ""}.`
          : stored === "loading"
            ? "Loading your saved details…"
            : "Couldn't load your saved details — showing what this browser remembers."}
      </p>

      <form className="profile-form" onSubmit={save}>
        <div className="profile-citizenship">
          <span>Citizenship group</span>
          <strong>{citizenship?.group ?? draft.status}</strong>
          {citizenship?.country && <em>Detected country: {citizenship.country}</em>}
        </div>

        <label>
          Email
          <input value={draft.email} disabled />
        </label>
        <div className="two-columns">
          <label>
            First name
            <input value={draft.firstName} onChange={(event) => set("firstName", event.target.value)} />
          </label>
          <label>
            Age
            <input
              type="number"
              min="16"
              max="99"
              value={draft.age}
              onChange={(event) => set("age", event.target.value)}
            />
          </label>
        </div>
        <label>
          Citizenship (as on your passport)
          <input value={draft.nationality} onChange={(event) => set("nationality", event.target.value)} />
        </label>
        <div className="fixed-field">
          <span>University</span>
          <strong>BFH Business School, Bern</strong>
        </div>
        <label>
          Type of stay
          {select("degree")}
        </label>
        <div className="two-columns even">
          <label>
            Where will you live?
            {select("municipality")}
          </label>
          <label>
            Length of stay
            {select("stayLength")}
          </label>
        </div>
        <div className="two-columns even">
          <label>
            Arrival date
            <input
              type="date"
              required
              min={todayIso()}
              value={draft.arrival}
              onChange={(event) => set("arrival", event.target.value)}
            />
          </label>
          <label>
            Accommodation
            {select("housingStatus")}
          </label>
        </div>
        <div className="two-columns even">
          <label>
            Work in Switzerland?
            {select("plansToWork")}
          </label>
          <label>
            Current health insurance
            {select("healthCoverage")}
          </label>
        </div>

        {saveResult === "error" && <p className="form-error">Couldn't save your changes. Is the backend running?</p>}
        {saveResult === "past" && <p className="form-error">{ARRIVAL_IN_PAST}</p>}
        {saveResult === "saved" && !dirty && (
          <div className="plan-note">
            <strong>Details saved</strong>
            <p>Your plan still uses your previous answers. Update it to use the new ones.</p>
          </div>
        )}
        {/* Once saved, the next step is updating the plan: the same button leads there. */}
        {saveResult === "saved" && !dirty ? (
          <button ref={updateButton} className="primary-button" type="button" onClick={onRebuildPlan}>
            Update my plan <ArrowIcon />
          </button>
        ) : (
          <button className="primary-button" type="submit" disabled={saving || !dirty}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        )}
      </form>
      {onLogout && (
        <button className="logout-button" type="button" onClick={onLogout}>
          <LogoutIcon /> Log out
        </button>
      )}
    </div>
  );
}

function LogoutIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16">
      <path
        d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

/** Keep the frontend's default profile values unless the backend has a real
 * (non-empty) value saved for that field. This stops a brand-new empty profile
 * row from wiping the nice defaults (university, canton, arrival date). */
function mergeProfile(current: Profile, saved: ApiProfile): Profile {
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

export default function App() {
  // Signed in before: resume (dashboard if onboarding was finished), not onboarding.
  const [screen, setScreen] = useState<Screen>(() => (loadSession() ? "resuming" : "onboarding"));
  // /how-it-works without a login (the link on the start page): the page on its
  // own. With a login it opens inside the dashboard instead.
  const [howStandalone] = useState(() => isHowPath() && !loadSession());
  const [profile, setProfile] = useState(initialProfile);
  const [userId, setUserId] = useState<number | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  // The developer password and the user test (server/src/site_gate.ts).
  const [site, setSite] = useState<SiteSession>({
    gate: false,
    developer: false,
    tester: null,
  });
  // Counts plan builds, so updates from a build that was replaced are ignored.
  const planRun = useRef(0);

  // On first load, start loading the AI models in the background, then reuse a
  // saved login (if any) and pull the known info back in.
  useEffect(() => {
    warmUpModels();
    void (async () => {
      // The developer password and the user test first: on a shared test
      // device, a new tester must not continue the previous person's plan, so a
      // saved login only counts when it is this tester's own account.
      const current = await getSiteSession();
      setSite(current);
      let session = loadSession();
      if (session && current.tester && session.email !== current.tester.email) {
        clearSession();
        session = null;
      }
      // The saved login only counts while its login cookie does (logged out, or expired: log in again).
      if (session && current.userId !== undefined && current.userId !== session.id) {
        clearSession();
        session = null;
      }
      if (!session) return setScreen("onboarding");
      setUserId(session.id);
      // A refresh brings the student back to their plan, fetched again so
      // anything new (updated sources, a changed profile) is in it.
      try {
        const saved = await getProfile(session.id);
        if (!saved) return setScreen("onboarding");
        const merged = mergeProfile(initialProfile, saved);
        setProfile(merged);
        if (finishedOnboarding(saved)) void buildPlan(merged, "resume");
        else setScreen("onboarding");
      } catch {
        // backend unreachable: start from onboarding, which explains the problem at sign-in
        setScreen("onboarding");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The first screen: sign up (with the password chosen now) or log in. A
  // student whose plan is finished goes straight to it (true); otherwise their
  // saved details are filled in and onboarding goes on (false).
  async function handleSignIn(email: string, password: string, mode: "signup" | "login"): Promise<boolean> {
    const user = await login(email, password, mode);
    setUserId(user.id);
    saveSession(user);
    const saved = await getProfile(user.id).catch(() => null);
    if (!saved) return false;
    const merged = mergeProfile(profile, saved);
    setProfile(merged);
    if (!finishedOnboarding(saved)) return false;
    void buildPlan(merged, "resume");
    return true;
  }

  // "Log out": forget the login on this device and go back to the first screen.
  async function handleLogout() {
    await logout();
    planRun.current += 1; // ignore a plan that is still being built
    setUserId(null);
    setPlan(null);
    setProfile(initialProfile);
    setScreen("onboarding");
  }

  // A profile update rebuilds the plan in place: the dashboard keeps the old
  // plan, shows the skiing animation over the route, and swaps in the new plan
  // once its outline is there. If that fails, the old plan stays, with a warning.
  const [updatingPlan, setUpdatingPlan] = useState(false);
  // For the loading screen's bar: when the plan was asked for, and when its outline came.
  const [planStartedAt, setPlanStartedAt] = useState(0);
  const [outlineAt, setOutlineAt] = useState<number | null>(null);
  const [planProblem, setPlanProblem] = useState<string | null>(null);

  /**
   * Build the plan. After onboarding the loading screen shows until the outline
   * arrives (at least MIN_INTRO_MS, so the animation is seen), then the
   * dashboard, where the steps fill in as the LOCAL AI writes them. After a
   * profile update ("update") the old plan stays until the new outline is in.
   *
   * Time limits, from measured times: the outline takes 1–4 s when the steps
   * are stored and up to ~12 s when they aren't, so after OUTLINE_TIMEOUT_MS
   * the AI or server is stuck. A step takes ~15 s (~30 s under load), so
   * STALL_TIMEOUT_MS without a new step means writing has stopped.
   */
  async function buildPlan(forProfile: Profile, mode: "onboarding" | "update" | "resume" = "onboarding") {
    const run = ++planRun.current;
    const current = () => run === planRun.current;
    const started = Date.now();
    // Returning after a refresh: no intro animation, the plan as soon as it's there.
    const minShow = mode === "onboarding" ? MIN_INTRO_MS : mode === "update" ? MIN_UPDATE_MS : 0;
    const stop = new AbortController();
    let stalled = false;
    let timer = window.setTimeout(() => stop.abort(), OUTLINE_TIMEOUT_MS);
    const waitForNextStep = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        stalled = true;
        stop.abort();
      }, STALL_TIMEOUT_MS);
    };

    if (mode === "onboarding") {
      setPlan(null);
      setPlanStartedAt(started);
      setOutlineAt(null);
      setScreen("loading");
    } else if (mode === "update") {
      setUpdatingPlan(true);
      setPlanProblem(null);
    }

    // The plan so far; shown once the animation has had its minimum time.
    let latest: Plan | null = null;
    let revealed = false;
    let revealing: Promise<void> | null = null;
    // After onboarding, the plan appears when the loading bar is full: at
    // MIN_INTRO_MS, or OUTLINE_FINISH_MS after a later outline.
    const reveal = () => {
      if (revealing) return revealing;
      const elapsed = Date.now() - started;
      if (mode === "onboarding" && current()) setOutlineAt(Date.now());
      const delay =
        mode === "onboarding"
          ? (elapsed >= MIN_INTRO_MS - OUTLINE_FINISH_MS ? OUTLINE_FINISH_MS : MIN_INTRO_MS - elapsed) + HOLD_FULL_MS
          : Math.max(0, minShow - elapsed);
      return (revealing = new Promise<void>((resolve) =>
        window.setTimeout(() => {
          if (current()) {
            revealed = true;
            setPlan(latest);
            if (mode === "update") setUpdatingPlan(false);
            else setScreen("dashboard");
          }
          resolve();
        }, delay),
      ));
    };

    try {
      latest = await generatePlan(
        forProfile,
        (soFar) => {
          if (!current() || soFar.stops.length === 0) return;
          latest = soFar;
          waitForNextStep();
          if (revealed) setPlan(soFar);
          else void reveal();
        },
        stop.signal,
      );
    } catch {
      if (!current()) return;
      if (latest && latest.stops.length > 0) {
        // The outline came but the AI stopped writing: the unwritten steps keep
        // their short default text.
        latest = {
          ...latest,
          stops: latest.stops.map(({ pending: _pending, ...step }) => step),
          notice: stalled
            ? "Some steps show their short version: the local AI stopped responding while writing them. Update your plan later to get the details."
            : "Some steps show their short version: the connection to HelvetiStart's server was lost. Update your plan later to get the details.",
        };
      } else {
        const why = await whyNoPlan();
        if (!current()) return;
        if (mode === "update") {
          // Keep the plan the student already has, and say why it's unchanged.
          window.clearTimeout(timer);
          setUpdatingPlan(false);
          setPlanProblem(why);
          return;
        }
        latest = {
          stops: [],
          sources: [],
          note: `${why} Your personalised plan couldn't be built.`,
          retryable: true,
        };
      }
    } finally {
      window.clearTimeout(timer);
    }
    if (!current()) return;
    if (revealed) setPlan(latest);
    else await reveal();
  }

  /** Why no plan came: the server can't be reached, the AI isn't running, or it isn't answering. */
  async function whyNoPlan(): Promise<string> {
    const health = await getHealth();
    if (!health) return "HelvetiStart's server can't be reached right now.";
    if (!health.ai) return "The local AI model isn't running right now.";
    return "The local AI model isn't responding right now.";
  }

  // Finishing onboarding: save the profile, then build the plan.
  async function handleComplete() {
    if (userId != null) {
      await saveProfile(userId, profile).catch(() => {
        // don't block the flow if the save fails; the user can retry later
      });
    }
    await buildPlan(profile);
  }

  // "My profile" edits: save to the server, then reload what the server stored
  // (including the citizenship group it worked out).
  async function handleSaveProfile(draft: Profile) {
    if (userId == null) throw new Error("Not signed in.");
    await saveProfile(userId, draft);
    const details = await getProfileDetails(userId);
    setProfile((current) => mergeProfile({ ...current, ...draft }, details?.profile ?? draft));
  }

  return (
    <AiHost.Provider value={{ host: site.ai ?? "local", bfhChat: Boolean(site.chatModels?.bfh) }}>
      {howStandalone && screen === "onboarding" ? (
        <HowItWorks />
      ) : screen === "onboarding" ? (
        <Onboarding
          profile={profile}
          setProfile={setProfile}
          onSignIn={handleSignIn}
          onComplete={handleComplete}
          site={site}
        />
      ) : screen === "resuming" ? (
        <ResumeScreen />
      ) : screen === "loading" ? (
        <LoadingScreen profile={profile} plan={plan} startedAt={planStartedAt} outlineAt={outlineAt} />
      ) : (
        <Dashboard
          profile={profile}
          plan={plan}
          userId={userId}
          onReset={() => setScreen("onboarding")}
          onLogout={handleLogout}
          onSaveProfile={handleSaveProfile}
          onRebuildPlan={() => buildPlan(profile, "update")}
          onRetryPlan={() => buildPlan(profile, plan && plan.stops.length > 0 ? "update" : "onboarding")}
          updatingPlan={updatingPlan}
          planProblem={planProblem}
          site={site}
          onDismissProblem={() => setPlanProblem(null)}
        />
      )}
    </AiHost.Provider>
  );
}
