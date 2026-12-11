// How long building the plan may take, and how long the loading animations show.

// Plan time limits (see buildPlan): measured outline 1–12 s, ~15–30 s per step.
export const OUTLINE_TIMEOUT_MS = 25_000;
export const STALL_TIMEOUT_MS = 90_000;
// The AI animation after onboarding, and the skiing one after a profile
// update, show at least this long, even when the plan is ready at once.
export const MIN_INTRO_MS = 3_000;
// When the outline comes after the bar would have been full, the bar takes
// this long to go from 90% to 100% before the plan appears.
export const OUTLINE_FINISH_MS = 400;
// The full bar stays on screen this long, so the student sees it reach 100%.
export const HOLD_FULL_MS = 250;
export const MIN_UPDATE_MS = 2_400;
