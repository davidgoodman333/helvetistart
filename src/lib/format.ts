// Formatting shared by the screens.

/** "2026-10-30 11:49:05" or an ISO date -> "30 Oct 2026". */
export function formatDay(value: string): string {
  const date = new Date(value.replace(" ", "T"));
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
}
