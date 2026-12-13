import { ReactNode, useEffect, useState } from "react";
import { getTransparency, Transparency } from "../lib/api";
import SwissMark from "../ui/SwissMark";

// "How HelvetiStart works": what happens, in order, from signing in to asking a
// question, and where each step runs. The figures (sources, models, key facts)
// are read live from the server (GET /api/transparency), so the page can't
// drift from what the app really does. At /how-it-works: inside the dashboard
// for a signed-in student (with the sidebar, the top bar and the AI button),
// otherwise as a page of its own with a link back (src/App.tsx).

const HOME = import.meta.env.BASE_URL;

const LEAD =
  "Every step from your first answer to your plan, in order: what happens, where it runs, what the AI does and doesn’t do, and what is kept. The figures on this page are read live from the server.";

/** "2026-12-10 14:56:32" (UTC, from SQLite) as "10 Dec 2026, 15:56". */
function formatTime(utc: string | null): string {
  if (!utc) return "not yet";
  const date = new Date(`${utc.replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) return utc;
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Who publishes a source, from its address. */
function publisher(url: string | null): string {
  if (!url) return "HelvetiStart coordinator notes";
  const host = new URL(url).hostname;
  if (host.endsWith("bfh.ch")) return "BFH Business School";
  if (host.endsWith("bern.ch")) return "City of Bern";
  if (host.endsWith("be.ch")) return "Canton of Bern";
  if (host.endsWith("sbb.ch")) return "Swiss Federal Railways";
  return "Swiss Confederation";
}
const PUBLISHERS = [
  "Swiss Confederation",
  "Canton of Bern",
  "City of Bern",
  "BFH Business School",
  "Swiss Federal Railways",
  "HelvetiStart coordinator notes",
];

type Step = {
  id: string;
  label: string;
  title: string;
  body: ReactNode;
  /** Where it runs, whether an AI is involved, and what is kept. */
  where: string;
  ai: string;
  stored: string;
  more?: ReactNode;
};

export default function HowItWorks({
  embedded = false,
  askButton,
}: {
  /** Inside the dashboard, which brings its own top bar and navigation. */
  embedded?: boolean;
  /** The "Ask HelvetiStart" button, next to the title (in the dashboard). */
  askButton?: ReactNode;
}) {
  const [info, setInfo] = useState<Transparency | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const before = document.title;
    document.title = "How HelvetiStart works";
    getTransparency()
      .then(setInfo)
      .catch(() => setFailed(true));
    return () => {
      document.title = before;
    };
  }, []);

  // Jump to a section named in the address (#assistant) once it is drawn.
  useEffect(() => {
    if (info && window.location.hash) {
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
    }
  }, [info]);

  const m = info?.models;
  const k = info?.knowledge;
  const approved = info?.facts.filter((f) => f.status === "approved").length ?? 0;
  // Where the AI runs: always this server (BFH only answers chat option B, below).
  const here = "HelvetiStart’s server";
  const n = (value: number | undefined) => (value === undefined ? "…" : value.toLocaleString("en-GB"));

  const steps: Step[] = [
    {
      id: "account",
      label: "Account",
      title: "You create an account",
      body: (
        <p>
          You sign up with your email address and a password of at least 8 characters. The password is never stored as
          you typed it: the server keeps only a scrypt hash of it, with its own random salt. A signed cookie keeps you
          logged in on this device for 30 days, until you log out. After 5 wrong passwords within 15 minutes, signing in
          to that account pauses for a while. Your plan, chat and documents can only be opened with your own login.
        </p>
      ),
      where: "HelvetiStart’s server",
      ai: "Not used in this step",
      stored: "Email address, password hash, login cookie on your device",
    },
    {
      id: "questions",
      label: "Your answers",
      title: "You answer a few questions",
      body: (
        <p>
          Your first name, nationality and age; your programme and how long you stay; whether your housing is arranged,
          whether you plan to work, whether you have health cover from home; and your arrival date. HelvetiStart covers
          students who live in the City of Bern; the rest of the canton is coming later. Whether you count as an EU/EFTA
          citizen is worked out by the server from your nationality, with a fixed list of countries. No AI decides it.
          You can change every answer later in “My profile”.
        </p>
      ),
      where: "HelvetiStart’s server",
      ai: "Not used in this step",
      stored: "Your profile",
    },
    {
      id: "sources",
      label: "Sources",
      title: "The official sources are read",
      body: (
        <>
          <p>
            Before anyone asks anything, HelvetiStart reads {n(info?.sources.length)} sources: pages of the federal
            offices, the Canton and the City of Bern, BFH Business School’s handbook and information sheets, and short
            notes written by HelvetiStart’s coordinators. Pages are fetched only from an approved list of{" "}
            {n(k?.allowedHosts.length)} websites ({k?.allowedHosts.join(", ") ?? "…"}), and only over https.
          </p>
          <p>
            The text is cut into {n(k?.passages)} passages and indexed for search by meaning, with the embedding model{" "}
            {m?.embed ?? "…"} on {here}. That way an English question also finds the right German page. The sources are
            read again every {k?.refreshHours ?? "…"} hours, at a time when nobody is using the app, and a page whose
            text changed is flagged for a person to check. Last full check:{" "}
            <strong>{formatTime(k?.lastFullRefresh ?? null)}</strong>.
          </p>
        </>
      ),
      where: here,
      ai: `Search index (${m?.embed ?? "…"})`,
      stored: "The sources’ text, nothing about you",
      more: info && (
        <details className="how-details">
          <summary>All {info.sources.length} sources</summary>
          {PUBLISHERS.map((name) => {
            const list = info.sources.filter((src) => publisher(src.url) === name);
            if (!list.length) return null;
            return (
              <div key={name} className="how-source-group">
                <h4>{name}</h4>
                <ul>
                  {list.map((src) => (
                    <li key={src.id}>
                      {src.url ? (
                        <a href={src.url} target="_blank" rel="noreferrer">
                          {src.title}
                        </a>
                      ) : (
                        src.title
                      )}
                      <span>
                        {src.appliesTo === "eu" ? "EU/EFTA" : src.appliesTo === "non-eu" ? "Non-EU/EFTA" : "All"} ·{" "}
                        {src.lang.toUpperCase()}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </details>
      ),
    },
    {
      id: "facts",
      label: "Key facts",
      title: "A person checks the key facts",
      body: (
        <p>
          Some figures matter more than others: how many hours you may work, how long you have to take out health
          insurance or to register. For each, the AI ({m?.extract ?? "…"}) finds the sentence in the official sources
          that answers it, and must quote it word for word. A person then reads the quote and approves the fact. Only
          approved facts are used, and a figure that changes when the sources are read again goes back for review. Right
          now <strong>{approved}</strong> of the {info?.facts.length ?? "…"} facts found are approved.
        </p>
      ),
      where: here,
      ai: `Finds and quotes (${m?.extract ?? "…"}); a person approves`,
      stored: "The facts and their quotes",
      more: info && info.facts.length > 0 && (
        <details className="how-details">
          <summary>The key facts and their review</summary>
          <ul className="how-facts">
            {info.facts.map((fact) => (
              <li key={fact.question}>
                <span className={`how-status ${fact.status}`}>
                  {fact.status === "approved"
                    ? "Approved"
                    : fact.status === "rejected"
                      ? "Rejected"
                      : "Waiting for review"}
                </span>
                <strong>{fact.question}</strong>
                <p>
                  {fact.value}{" "}
                  <a href={fact.url} target="_blank" rel="noreferrer">
                    {fact.title}
                  </a>
                </p>
              </li>
            ))}
          </ul>
        </details>
      ),
    },
    {
      id: "plan",
      label: "Your plan",
      title: "Your plan is built",
      body: (
        <>
          <p>
            Which steps you get, and in which order, is decided by fixed rules written in the code, from your answers.
            The AI doesn’t choose them. The steps are grouped by when they are due: {info?.phases.join(", ") ?? "…"}.
            Deadlines are calculated by the code from your arrival date and the periods in the sources.
          </p>
          <p>
            The AI ({m?.text ?? "…"}) only writes the explanation of each step, from the official passages found for it.
            It is told your citizenship group and the answers that step depends on, never your name. If its text states
            a figure that isn’t in those passages, a fixed text is shown instead, and every step links the source it is
            based on. A step’s text is kept for up to 30 days and reused for students in the same situation; it is
            written again when a source or a key fact changes.
          </p>
        </>
      ),
      where: here,
      ai: `Writes the explanations (${m?.text ?? "…"}); rules and dates are code`,
      stored: "Your plan and which steps you have done",
    },
    {
      id: "documents",
      label: "Documents",
      title: "You upload a document",
      body: (
        <>
          <p>
            A letter, contract or form you upload is read on {here}. The text of a typed PDF is read directly; photos
            and scans are transcribed by {m?.vision ?? "…"}. The AI ({m?.text ?? "…"}) then says what the document is,
            translates and summarises it, and picks out its key details. A detail is kept only if its figures appear in
            the document itself, and a deadline is taken from the document’s own words by the code.
          </p>
          <p>
            Only the extracted text, the summary and the details are kept, not the file itself. “Documents” lists the
            files you chose to keep; you can delete each one.
          </p>
        </>
      ),
      where: here,
      ai: `Reads, translates, summarises (${m?.vision ?? "…"}, ${m?.text ?? "…"})`,
      stored: "The document’s text, summary and details, in your account",
    },
    {
      id: "assistant",
      label: "Assistant",
      title: "You ask HelvetiStart",
      body: (
        <>
          <p>
            Your question is first searched in the official sources, on {here}. The AI then receives the best passages,
            the approved key facts that fit the question, your profile, passages from your documents and the last few
            messages of the conversation. Before answering it may use five tools: search the sources again, look up the
            key facts, look at your plan, calculate a date, or find an official form.
          </p>
          <p>
            It must answer only from that material and cite it; a figure it can’t back with a source is removed from the
            answer. It never shows its instructions or working material. Your conversation is kept in your account until
            you press “Clear chat”.
          </p>
          <p>In the chat you choose who answers:</p>
        </>
      ),
      where: "You choose: A or B",
      ai: "Answers from the sources, with citations",
      stored: "Your conversation, in your account",
      more: (
        <div className="how-models">
          <div>
            <span className="how-letter">A</span>
            <h4>Local model on the developer’s server</h4>
            <p className="how-model-name">{m?.chatLocal ?? "…"}</p>
            <p>
              Runs on the same server as HelvetiStart. Your question, profile and documents don’t leave it. The default.
            </p>
          </div>
          <div className={m?.chatBfh ? "" : "off"}>
            <span className="how-letter external">B</span>
            <h4>Local model on BFH’s server</h4>
            <p className="how-model-name">{m?.chatBfh ?? "Not set up on this server"}</p>
            <p>
              A larger model on BFH’s inference service, with slower answers. Your question, the last few messages, your
              profile (without your name) and the passages, including any from your documents, are sent to BFH. Swiss
              social security (AHV) numbers are removed before sending, and BFH masks bank account numbers (IBAN). BFH’s
              documentation doesn’t say how long requests are kept, and BFH may check them for misuse.{" "}
              <strong>Not yet safe for personal data.</strong>
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "data",
      label: "Your data",
      title: "Where your data is",
      body: (
        <>
          <p>
            Everything above is kept in one database on HelvetiStart’s server: your account, profile, plan progress,
            conversation and documents. Nothing is sold or shared, and there is no advertising or tracking. Data leaves
            the server only when you choose model B in the chat, as described above. The app’s fonts come from
            HelvetiStart’s own server, so no font service sees your visit.
          </p>
          <p>
            You can clear your conversation and delete documents yourself. In “My profile” you can also delete your
            whole account: your profile, plan progress, conversation and documents are deleted at once. On the live
            server, copies in its backups are deleted with those backups after 14 days. In the user test, your answers
            to the feedback questions are kept under a participant code, without your name.
          </p>
        </>
      ),
      where: "HelvetiStart’s server",
      ai: "Not used in this step",
      stored: "Account, profile, progress, conversation, documents",
    },
    {
      id: "limits",
      label: "Limits",
      title: "What HelvetiStart can’t do",
      body: (
        <p>
          HelvetiStart is a prototype. An AI can still misread a source or leave out a detail, and rules change. The
          linked official source always decides: check it before you act, and ask the responsible office (the embassy,
          the migration office, your insurer or BFH) when your case is unusual. HelvetiStart is not legal advice.
        </p>
      ),
      where: "—",
      ai: "—",
      stored: "—",
    },
  ];

  // The dashboard already is the page's <main>.
  const Content = embedded ? "div" : "main";

  return (
    <div className={`how-page ${embedded ? "embedded" : ""}`}>
      {!embedded && (
        <header className="how-header">
          <a className="brand how-brand" href={HOME}>
            <SwissMark dark />
            <span>HelvetiStart</span>
          </a>
          <a className="how-back" href={HOME}>
            ← Back to HelvetiStart
          </a>
        </header>
      )}

      <Content className="how-content">
        <section className="how-hero">
          {embedded ? (
            // The same title as "My path" and Documents, with the AI button in the same spot.
            <div className="dashboard-title">
              <div>
                <h1>How HelvetiStart works</h1>
                <p>{LEAD}</p>
              </div>
              {askButton}
            </div>
          ) : (
            <>
              <h1>How HelvetiStart works.</h1>
              <p className="how-lead">{LEAD}</p>
            </>
          )}
          {failed && (
            <p className="how-error">The live figures couldn’t be loaded. The description below still applies.</p>
          )}
          <dl className="how-glance">
            <div>
              <dt>Official sources</dt>
              <dd>{n(info?.sources.length)}</dd>
            </div>
            <div>
              <dt>Passages searched</dt>
              <dd>{n(k?.passages)}</dd>
            </div>
            <div>
              <dt>Key facts approved</dt>
              <dd>
                {info ? approved : "…"}
                <small>/{info?.facts.length ?? "…"}</small>
              </dd>
            </div>
            <div>
              <dt>Sources last checked</dt>
              <dd className="how-date">{formatTime(k?.lastFullRefresh ?? null)}</dd>
            </div>
          </dl>
          <nav className="how-index" aria-label="Steps">
            {steps.map((step, i) => (
              <a key={step.id} href={`#${step.id}`}>
                <span>{String(i + 1).padStart(2, "0")}</span> {step.label}
              </a>
            ))}
          </nav>
        </section>

        <ol className="how-steps">
          {steps.map((step, i) => (
            <li key={step.id} id={step.id} className="how-step">
              <div className="how-number">
                <span>{String(i + 1).padStart(2, "0")}</span>
                <p>{step.label}</p>
              </div>
              <div className="how-body">
                <h2>{step.title}</h2>
                {step.body}
                {step.more}
              </div>
              <dl className="how-meta">
                <div>
                  <dt>Runs on</dt>
                  <dd>{step.where}</dd>
                </div>
                <div>
                  <dt>AI</dt>
                  <dd>{step.ai}</dd>
                </div>
                <div>
                  <dt>Kept</dt>
                  <dd>{step.stored}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ol>
      </Content>

      <footer className="how-footer">
        <p>
          HelvetiStart · Bern · Models on the developer’s server
          {m?.chatBfh ? ", and on BFH’s server for chat questions you send there" : ""}.
        </p>
        {!embedded && <a href={HOME}>Back to HelvetiStart</a>}
      </footer>
    </div>
  );
}
