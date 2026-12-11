// "Draft an email": the email to the office of a stop, from the student's own
// answers, ready to copy. The dashboard keeps whether it's open and copied.

import CloseButton from "../ui/CloseButton";
import { Task } from "../lib/plan";

export default function EmailDraft({
  selectedTask,
  emailParagraphs,
  emailCopied,
  setEmailCopied,
  setShowEmail,
}: {
  selectedTask: Task;
  emailParagraphs: string[];
  emailCopied: boolean;
  setEmailCopied: (copied: boolean) => void;
  setShowEmail: (show: boolean) => void;
}) {
  return (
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
  );
}
