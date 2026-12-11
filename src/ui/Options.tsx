// The choices of a select field, shared by onboarding and "My profile".

import { OPTIONS } from "../lib/profile";

// Shown in a choice, but not selectable yet.
const COMING_SOON: Partial<Record<keyof typeof OPTIONS, string[]>> = {
  municipality: ["Elsewhere in the canton of Bern"],
};

export default function Options({ field, exclude = [] }: { field: keyof typeof OPTIONS; exclude?: string[] }) {
  return (
    <>
      {OPTIONS[field]
        .filter((option) => !exclude.includes(option))
        .map((option) => (
          <option key={option}>{option}</option>
        ))}
      {COMING_SOON[field]?.map((option) => (
        <option key={option} disabled>
          {option} — coming soon
        </option>
      ))}
    </>
  );
}
