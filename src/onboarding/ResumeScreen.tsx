// Shown while a returning student's saved plan is loaded.

import SwissMark from "../ui/SwissMark";
import { EdelweissIcon } from "../ui/icons";

/** After a refresh, while the student's plan is fetched again. */
export default function ResumeScreen() {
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
