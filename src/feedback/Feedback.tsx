import { useEffect, useRef, useState } from "react";
import CloseButton from "../ui/CloseButton";
import { FeedbackAnswers, sendFeedback, Tester } from "../lib/api";

// The user test's questionnaire, as in Flatty, shaped by the "User test TEMPLATE"
// sheet of docs/interviews/user-tests/HelvetiStart_User_Tests.xlsx, in plain language. The item ids are the
// ones server/src/routes/feedback.ts checks and server/src/user_test.ts scores: change the wording here, keep the ids.
type Item = { id: string; text: string };
const AGREE: [number, string][] = [
  [1, "Strongly disagree"],
  [2, "Disagree"],
  [3, "Neutral"],
  [4, "Agree"],
  [5, "Strongly agree"],
];

const SECTIONS: { title: string; items: Item[] }[] = [
  {
    // System Usability Scale (Brooke, 1996) in plain words; "awkward" for "cumbersome" (Finstad, 2006).
    title: "Using HelvetiStart",
    items: [
      { id: "sus1", text: "I would like to use HelvetiStart often." },
      { id: "sus2", text: "HelvetiStart was more complicated than it needed to be." },
      { id: "sus3", text: "HelvetiStart was easy to use." },
      { id: "sus4", text: "I would need help from a technical person to use HelvetiStart." },
      { id: "sus5", text: "The different parts of HelvetiStart work well together." },
      { id: "sus6", text: "HelvetiStart felt inconsistent: things didn't always work the same way." },
      { id: "sus7", text: "I think most people would learn to use HelvetiStart very quickly." },
      { id: "sus8", text: "HelvetiStart was awkward to use." },
      { id: "sus9", text: "I felt confident using HelvetiStart." },
      { id: "sus10", text: "I had to learn a lot before I could use HelvetiStart." },
    ],
  },
  {
    // Technology acceptance (TAM, Davis 1989): PU1-3, EU1-3, IU1-2 of the template.
    title: "HelvetiStart for your move",
    items: [
      { id: "use1", text: "HelvetiStart would help me know what to do and by when." },
      { id: "use2", text: "HelvetiStart would make settling in Switzerland less stressful." },
      { id: "use3", text: "HelvetiStart would be useful when moving to Bern." },
      { id: "ease1", text: "Learning to use HelvetiStart was easy for me." },
      { id: "ease2", text: "It was easy to get HelvetiStart to do what I wanted." },
      { id: "ease3", text: "HelvetiStart is clear and understandable." },
      { id: "intent1", text: "If I were moving to Switzerland, I would use HelvetiStart." },
      { id: "intent2", text: "I would recommend HelvetiStart to other incoming students." },
    ],
  },
  {
    // Trust (the template's A to E): the assistant, its sources, the plan's deadlines, uploading letters.
    title: "Trust",
    items: [
      { id: "trust_answers", text: "I trust the assistant's answers." },
      { id: "trust_sources", text: "Seeing where an answer came from made me trust it more." },
      { id: "trust_deadlines", text: "I trust the deadlines shown in my plan." },
      { id: "privacy", text: "I would be comfortable uploading my real official letters to HelvetiStart." },
    ],
  },
];
const BASE_ITEMS = SECTIONS.flatMap((section) => section.items);
const DOCUMENT_ITEM: Item = { id: "trust_document", text: "I trust the explanation of my document." };

// The eight problem cards of the interviews: "Does HelvetiStart help with this?"
const FIT: Item[] = [
  { id: "fit1", text: "Knowing what to do in which order" },
  { id: "fit2", text: "Knowing the deadlines and not missing them" },
  { id: "fit3", text: "Understanding official letters and websites in German" },
  { id: "fit4", text: "Visa or residence permit: rules, documents and order" },
  { id: "fit5", text: "Health insurance: what you need, and the exemption" },
  { id: "fit6", text: "Information spread over many websites" },
  { id: "fit7", text: "BFH admin (IS-Academia, modules, Learning Agreement)" },
  { id: "fit8", text: "Money: bank account, costs, proof of financial means" },
];
const FIT_OPTIONS: [string, string][] = [
  ["yes", "Yes"],
  ["partly", "Partly"],
  ["no", "No"],
  ["not_problem", "Not a problem for me"],
];

const OPEN: { id: string; text: string }[] = [
  { id: "confusing", text: "What was confusing?" },
  { id: "change", text: "What would you change first?" },
  { id: "missing", text: "What is missing?" },
  { id: "comment", text: "How did you like HelvetiStart? Anything else worth mentioning?" },
];

const EMPTY: FeedbackAnswers = { likert: {}, choices: {}, open: {} };

// Unfinished answers survive closing the panel or reloading the page (this browser only).
const draftKey = (tester: Tester | null) => `helvetistart-feedback-v1-${tester?.id ?? "team"}`;
function loadDraft(tester: Tester | null): FeedbackAnswers {
  try {
    const stored = window.localStorage.getItem(draftKey(tester));
    return stored ? { ...EMPTY, ...JSON.parse(stored) } : EMPTY;
  } catch {
    return EMPTY;
  }
}
function storeDraft(tester: Tester | null, draft: FeedbackAnswers | null) {
  try {
    if (draft) window.localStorage.setItem(draftKey(tester), JSON.stringify(draft));
    else window.localStorage.removeItem(draftKey(tester));
  } catch {
    // Private window or blocked storage: the answers just aren't kept between visits.
  }
}

export default function Feedback({ tester, onClose }: { tester: Tester | null; onClose: () => void }) {
  const [draft, setDraft] = useState<FeedbackAnswers>(() => loadDraft(tester));
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // The document question counts only for testers who uploaded one.
  const uploaded = draft.choices.uploaded_doc === "yes";
  const required = [
    ...BASE_ITEMS.map((item) => Boolean(draft.likert[item.id])),
    Boolean(draft.choices.uploaded_doc),
    ...(uploaded ? [Boolean(draft.likert[DOCUMENT_ITEM.id])] : []),
    ...FIT.map((item) => Boolean(draft.choices[item.id])),
  ];
  const answered = required.filter(Boolean).length;
  const complete = answered === required.length;

  useEffect(() => {
    heading.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Each answer is merged into the latest draft, so quick clicks never undo each other.
  function update(change: (current: FeedbackAnswers) => Partial<FeedbackAnswers>) {
    setError("");
    setDraft((current) => {
      const next = { ...current, ...change(current) };
      storeDraft(tester, next);
      return next;
    });
  }
  const setLikert = (id: string, value: number) =>
    update((current) => ({ likert: { ...current.likert, [id]: value } }));
  const setChoice = (id: string, value: string) =>
    update((current) => ({ choices: { ...current.choices, [id]: value } }));
  const setOpen = (id: string, value: string) => update((current) => ({ open: { ...current.open, [id]: value } }));

  async function submit() {
    setSending(true);
    setError("");
    // Only what is asked now: no document answer from someone who didn't upload one.
    const likertIds = [...BASE_ITEMS.map((item) => item.id), ...(uploaded ? [DOCUMENT_ITEM.id] : [])];
    const choiceIds = ["uploaded_doc", ...FIT.map((item) => item.id)];
    try {
      await sendFeedback({
        likert: Object.fromEntries(likertIds.map((id) => [id, draft.likert[id]])),
        choices: Object.fromEntries(choiceIds.map((id) => [id, draft.choices[id]])),
        open: Object.fromEntries(OPEN.map((item) => [item.id, draft.open[item.id] ?? ""])),
      });
      storeDraft(tester, null);
      setSent(true);
      heading.current?.focus();
    } catch (problem) {
      setError((problem as Error).message || "Couldn't send your answers. Please try again.");
    } finally {
      setSending(false);
    }
  }

  const scale = (item: Item) => (
    <fieldset className="likert" key={item.id}>
      <legend>{item.text}</legend>
      <div className="likert-scale">
        {AGREE.map(([value, label]) => (
          <label className={`likert-option ${draft.likert[item.id] === value ? "chosen" : ""}`} key={value}>
            <input
              checked={draft.likert[item.id] === value}
              name={item.id}
              onChange={() => setLikert(item.id, value)}
              type="radio"
              value={value}
            />
            <span aria-hidden="true">{value}</span>
            <span className="sr-only">{label}</span>
          </label>
        ))}
      </div>
      <div aria-hidden="true" className="likert-ends">
        <span>{AGREE[0][1]}</span>
        <span>{AGREE[AGREE.length - 1][1]}</span>
      </div>
    </fieldset>
  );

  const choice = (id: string, text: string, options: [string, string][]) => (
    <fieldset className="likert" key={id}>
      <legend>{text}</legend>
      <div className="choice-scale" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
        {options.map(([value, label]) => (
          <label className={`likert-option ${draft.choices[id] === value ? "chosen" : ""}`} key={value}>
            <input
              checked={draft.choices[id] === value}
              name={id}
              onChange={() => setChoice(id, value)}
              type="radio"
              value={value}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <div className="assistant-drawer feedback-drawer" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
      <div className="drawer-heading">
        <div>
          <p className="eyebrow">
            {tester ? `Test session ${tester.id}` : "Feedback"}
          </p>
          <h2 id="feedback-title" ref={heading} tabIndex={-1}>
            {sent ? "Thank you!" : "How was HelvetiStart?"}
          </h2>
        </div>
        <CloseButton onClick={onClose} />
      </div>

      {sent ? (
        <div className="feedback-body">
          <p className="feedback-thanks">
            Your answers are saved{tester ? ` under ${tester.id}` : ""}. They help us improve HelvetiStart and are used
            anonymously in our project.
          </p>
          <button className="primary-button" onClick={onClose} type="button">
            Close
          </button>
        </div>
      ) : (
        <>
          <div className="feedback-body">
            <p className="profile-intro">
              About 5 minutes. There are no right or wrong answers, and we only store your answers
              {tester ? ` under ${tester.id}` : ""}, never your name.
            </p>

            {SECTIONS.map((section) => (
              <section className="feedback-section" key={section.title}>
                <h3>{section.title}</h3>
                {section.items.map(scale)}
                {section.title === "Trust" && (
                  <>
                    {choice("uploaded_doc", "Did you upload a document or share one in the chat?", [
                      ["yes", "Yes"],
                      ["no", "No"],
                    ])}
                    {uploaded && scale(DOCUMENT_ITEM)}
                  </>
                )}
              </section>
            ))}

            <section className="feedback-section">
              <h3>Does HelvetiStart help with this?</h3>
              {FIT.map((item) => choice(item.id, item.text, FIT_OPTIONS))}
            </section>

            <section className="feedback-section">
              <h3>In your own words (optional)</h3>
              {OPEN.map((item) => (
                <label className="feedback-open" key={item.id}>
                  {item.text}
                  <textarea
                    maxLength={4000}
                    rows={3}
                    value={draft.open[item.id] ?? ""}
                    onChange={(event) => setOpen(item.id, event.target.value)}
                  />
                </label>
              ))}
            </section>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </div>

          <div className="feedback-foot">
            <span>{complete ? "All questions answered" : `${answered} of ${required.length} questions answered`}</span>
            <button className="primary-button" disabled={!complete || sending} onClick={submit} type="button">
              {sending ? "Sending…" : "Send answers"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
