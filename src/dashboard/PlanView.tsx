// "My path": the student's plan as a route of stops, with the progress, the
// arrival date, the section tabs and each stop's details. What it shows comes
// from useRoute, which the dashboard runs, so the chosen tab and the stops'
// notes stay while another view is open.

import { ReactNode } from "react";
import { Plan } from "../lib/api";
import { SECTION_LABELS, SHORT_SECTION_LABELS } from "../lib/plan";
import { INCOMING_DEGREES, Profile } from "../lib/profile";
import { EdelweissIcon } from "../ui/icons";
import SkiUpdate from "../ui/SkiUpdate";
import { useRoute } from "./useRoute";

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

export default function PlanView({
  route,
  profile,
  plan,
  firstName,
  askButton,
  planProblem,
  onRetryPlan,
  onDismissProblem,
  updatingPlan,
  setShowEmail,
}: {
  route: ReturnType<typeof useRoute>;
  profile: Profile;
  plan: Plan | null;
  firstName: string;
  /** The "Ask HelvetiStart" button next to the title. */
  askButton: ReactNode;
  /** Why the plan couldn't be updated (the old plan is still shown). */
  planProblem: string | null;
  onRetryPlan: () => void;
  onDismissProblem: () => void;
  /** A profile update is rebuilding the plan: the skiing animation covers the route. */
  updatingPlan: boolean;
  setShowEmail: (show: boolean) => void;
}) {
  const {
    stops,
    completed,
    setSelectedTask,
    expandedTask,
    stopRowProps,
    feedback,
    toggleTask,
    writingCount,
    arrivalLabel,
    arrivalCountdown,
    nextStop,
    sectionFilter,
    setSectionFilter,
    hasBfhSection,
    sectionOf,
    progress,
    progressDone,
    progressStops,
    groupedTasks,
  } = route;
  return (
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
  );
}
