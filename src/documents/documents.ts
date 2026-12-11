// Documents: their deadlines, sizes and order, and the section's intro.

import { UploadedDocument } from "../lib/api";
import { formatDay } from "../lib/format";

export const DOCUMENTS_INTRO =
  "Upload a letter, contract or form in any language. HelvetiStart translates it and explains what it means for you.";

type Urgency = "overdue" | "soon" | "upcoming" | "later" | "none";

/** How close a document's deadline is: what colours its row. */
export function deadlineUrgency(deadline: string, today = new Date()): { urgency: Urgency; days: number | null } {
  const due = deadline ? new Date(`${deadline}T00:00:00`) : null;
  if (!due || Number.isNaN(due.getTime())) return { urgency: "none", days: null };
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((due.getTime() - midnight.getTime()) / 86_400_000);
  const urgency = days < 0 ? "overdue" : days <= 7 ? "soon" : days <= 30 ? "upcoming" : "later";
  return { urgency, days };
}

export function deadlineLabel(deadline: string, days: number | null): string {
  if (days === null) return "";
  if (days < 0) return `Overdue · ${formatDay(deadline)}`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days <= 7) return `Due in ${days} days`;
  return `Due ${formatDay(deadline)}`;
}

export const URGENCY_LEGEND: [Urgency, string][] = [
  ["soon", "≤ 7 days"],
  ["upcoming", "≤ 30 days"],
  ["later", "Later"],
  ["none", "No deadline"],
];

/** Documents with a deadline first, soonest first; then the rest, newest first. */
export function byDeadline(a: UploadedDocument, b: UploadedDocument): number {
  if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
  if (a.deadline || b.deadline) return a.deadline ? -1 : 1;
  return b.id - a.id;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
