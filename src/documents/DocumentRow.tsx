// One uploaded document in the list.

import { UploadedDocument } from "../lib/api";
import { deadlineLabel, deadlineUrgency, formatSize } from "./documents";
import { formatDay } from "../lib/format";
import { useExpandable } from "../ui/useExpandable";

/**
 * One uploaded document, as a row that opens like a plan stop: its English
 * title, the original file name, and its deadline (which colours the row).
 */
export default function DocumentRow({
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
                Being read and translated on HelvetiStart's server. Typed PDFs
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
