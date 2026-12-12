// The app's screens: onboarding, the loading screen and the dashboard, and building the plan
// (the plan stream from the backend, with its time limits). Each screen is in its own folder.

import { useEffect, useRef, useState } from "react";
import {
  clearSession,
  generatePlan,
  getHealth,
  getProfile,
  getProfileDetails,
  getSiteSession,
  loadSession,
  login,
  deleteAccount,
  logout,
  Plan,
  saveProfile,
  saveSession,
  SiteSession,
  warmUpModels,
} from "./lib/api";
import Dashboard from "./dashboard/Dashboard";
import HowItWorks from "./how-it-works/HowItWorks";
import { AiHost } from "./lib/aiHost";
import {
  HOLD_FULL_MS,
  MIN_INTRO_MS,
  MIN_UPDATE_MS,
  OUTLINE_FINISH_MS,
  OUTLINE_TIMEOUT_MS,
  STALL_TIMEOUT_MS,
} from "./lib/planTiming";
import { finishedOnboarding, initialProfile, mergeProfile, Profile } from "./lib/profile";
import { isHowPath } from "./lib/views";
import LoadingScreen from "./onboarding/LoadingScreen";
import Onboarding from "./onboarding/Onboarding";
import ResumeScreen from "./onboarding/ResumeScreen";

type Screen = "onboarding" | "loading" | "dashboard" | "resuming";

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
    backToStart();
  }

  // "Delete my account": everything stored for the student goes; then, as after
  // logging out, the first screen. Throws if the server refused, so "My profile"
  // can say so and stay open.
  async function handleDeleteAccount() {
    await deleteAccount();
    backToStart();
  }

  function backToStart() {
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
    <AiHost.Provider value={{ bfhChat: Boolean(site.chatModels?.bfh) }}>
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
          onDeleteAccount={handleDeleteAccount}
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
