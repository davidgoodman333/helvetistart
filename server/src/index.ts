// Starts the backend: the app (app.ts) on API_PORT, then the work it does in
// the background: writing plan steps ahead, the daily source refresh
// (refresh.ts), and the status file for the live copy's updater (deploy/).

import { app } from "./app.js";
import { startLiveStatus } from "./live_status.js";
import { prewarmPlans } from "./plan.js";
import { refreshIfStale, refreshRunning } from "./refresh.js";

const PORT = Number(process.env.API_PORT || 3001);

app.listen(PORT, () => {
  console.log(`HelvetiStart backend running at http://localhost:${PORT}`);
  // Write the plan steps ahead of time (does nothing if Ollama isn't running
  // or the knowledge base is empty; PLAN_PREWARM=false turns it off).
  void prewarmPlans();
  // Keep the sources current: once they are over a day old, refresh them the
  // next time the app has been unused for 10 minutes (checked every 15).
  setInterval(() => void refreshIfStale(), 15 * 60 * 1000).unref();
  // For the live copy's updater (deploy/): idle time, and whether a refresh is running.
  startLiveStatus(() => ({ refreshing: refreshRunning() }));
});
