// The backend's Express app: the password gate and the shared middleware
// first, then each group of routes (routes/), then the built frontend and the
// error handler. index.ts starts it; the tests (tests/) load it without
// starting a server.

import "./env.js";
import express from "express";
import cors from "cors";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as auth from "./auth.js";
import { MAX_UPLOAD_BYTES } from "./documents.js";
import { noteRequest } from "./live_status.js";
import { llmAvailable, noteStudentActivity, warmUp } from "./llm.js";
import { prewarmPlans } from "./plan.js";
import { siteGate } from "./site_gate.js";
import { accountRouter } from "./routes/account.js";
import { adminRouter } from "./routes/admin.js";
import { chatbotRouter } from "./routes/chatbot.js";
import { documentsRouter } from "./routes/documents.js";
import { feedbackRouter } from "./routes/feedback.js";
import { planRouter } from "./routes/plan.js";
import { transparencyRouter } from "./routes/transparency.js";

export const app = express();

// The app and the API share one address (the backend serves dist/, and in
// development Vite forwards /api and /__gate), so no other site may call the API.
// CORS_ORIGINS (comma-separated) allows a frontend hosted at another address.
const CORS_ORIGINS = (process.env.CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
if (CORS_ORIGINS.length) app.use(cors({ origin: CORS_ORIGINS }));
// The developer password and the user test's entrance codes (site_gate.ts), in
// front of everything else. Without server/site_password.txt it lets all through.
app.use(siteGate);
app.use(noteRequest); // when someone last used the app, for deploy/ (live_status.ts)
app.use(express.json()); // parse JSON request bodies
// A user's plan, chat and documents only for that user, logged in (auth.ts).
app.use(auth.ownDataOnly);
app.use(feedbackRouter); // the questionnaire behind "Feedback" (routes/feedback.ts)

// --- Health check -----------------------------------------------------------
// `ai`: whether the local model answers, so the app can tell the student
// whether the server or the AI is the problem.
app.get("/api/health", async (_req, res) => {
  res.json({ ok: true, ai: await llmAvailable(), time: new Date().toISOString() });
});

// --- Warm-up: load the models while the student fills in onboarding ---------
// Answers right away; the loading happens in the background.
app.post("/api/warmup", async (_req, res) => {
  res.status(202).json({ ok: true });
  noteStudentActivity(); // the app was just opened
  if (await llmAvailable()) {
    warmUp()
      // While the student fills in onboarding, write any plan step that isn't stored yet.
      .then(() => prewarmPlans())
      .catch((err) => console.warn(`Warm-up failed: ${(err as Error).message}`));
  }
});

// --- The routes, one group per page of the app (routes/) ---------------------
app.use(accountRouter); // sign-up, login, session, profile
app.use(planRouter); // the plan and the steps done
app.use(chatbotRouter); // "Ask HelvetiStart"
app.use(documentsRouter); // the document reader
app.use(transparencyRouter); // "How HelvetiStart works"
app.use(adminRouter); // the team's knowledge-base tools

// --- The built app (npm run build in the project root) -----------------------
// When dist/ exists the backend serves it, so one port is the whole site (as
// for the online test) and the gate covers the pages too. In development Vite
// serves the pages and forwards /api and /__gate here.
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "dist");
if (fs.existsSync(path.join(DIST, "index.html"))) {
  app.use(express.static(DIST, { index: false }));
  app.get(/^\/(?!api\/|__gate).*/, (_req, res) => res.sendFile(path.join(DIST, "index.html")));
}

// Errors from the body parsers (e.g. an upload that is too large) as JSON.
app.use(
  (err: { type?: string; status?: number; message?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    if (err.type === "entity.too.large") {
      return res.status(413).json({ error: `That file is too large. The limit is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.` });
    }
    res.status(err.status ?? 500).json({ error: err.message ?? "Something went wrong." });
  },
);
