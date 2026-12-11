// Onboarding: signing in, then three steps of questions.

import { FormEvent, useContext, useEffect, useState } from "react";
import { LoginError, preparePlan, SiteSession } from "../lib/api";
import { AiHost } from "../lib/aiHost";
import { ARRIVAL_IN_PAST, EHIC, Profile, todayIso, withAnswer } from "../lib/profile";
import { useCitizenship } from "../lib/useCitizenship";
import { HOW_IT_WORKS_URL } from "../lib/views";
import SwissMark from "../ui/SwissMark";
import AppHeader from "../ui/AppHeader";
import { ArrowIcon, MatterhornOutline } from "../ui/icons";
import Options from "../ui/Options";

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

export default function Onboarding({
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
  const { bfhChat } = useContext(AiHost);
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
            Private by design · The AI runs on HelvetiStart's own server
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
                      {", where the AI runs too"}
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
