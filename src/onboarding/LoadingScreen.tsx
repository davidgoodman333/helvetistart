// Shown after onboarding while the plan is built.

import { useEffect, useState } from "react";
import { Plan } from "../lib/api";
import { MIN_INTRO_MS, OUTLINE_FINISH_MS } from "../lib/planTiming";
import { Profile } from "../lib/profile";
import SwissMark from "../ui/SwissMark";

export default function LoadingScreen({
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
      <p className="source-note">Local AI · Official Swiss sources only</p>
    </main>
  );
}
