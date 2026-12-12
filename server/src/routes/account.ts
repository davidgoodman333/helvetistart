// Signing up and in, the session, and the student's profile (onboarding and
// "My profile"). The login itself is in auth.ts, the password gate and the
// user test's codes in site_gate.ts.

import express from "express";
import * as auth from "../auth.js";
import { classifyCitizenship, withServerStatus } from "../citizenship.js";
import { db } from "../db.js";
import { BFH_ENABLED, chatModel } from "../llm.js";
import { currentTester, ENABLED as SITE_GATE, isDeveloper } from "../site_gate.js";
import { testerEmail } from "../tester_codes.js";

export const accountRouter = express.Router();

// --- Session: who is using the app (for the gate and the user test) ----------
// `gate`: the site has a developer password. `tester`: someone in the user test
// (participant number, group, and the anonymous account they sign in with).
accountRouter.get("/api/session", (req, res) => {
  const tester = currentTester(req);
  res.set("Cache-Control", "no-store").json({
    gate: SITE_GATE,
    developer: SITE_GATE && isDeveloper(req),
    tester: tester ? { ...tester, email: testerEmail(tester) } : null,
    userId: auth.currentUserId(req), // the student logged in on this device
    // The chat models the student can choose between (BFH's only with a key).
    chatModels: { local: chatModel("ollama"), bfh: BFH_ENABLED ? chatModel("bfh") : null },
  });
});

// --- Auth: email and password (auth.ts) -----------------------------------
// "signup": the first time, the student chooses a password and the account is
// made. "login": an existing account, with its password. An account from before
// passwords existed takes the first password it is given. A tester in the user
// test always signs in with their own anonymous account, without a password.
accountRouter.post("/api/login", (req, res) => {
  const tester = currentTester(req);
  const email = tester ? testerEmail(tester) : String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const mode = req.body?.mode === "login" ? "login" : "signup";
  if (!email || !email.includes("@")) {
    return res.status(400).json({ error: "A valid email is required." });
  }
  if (!tester && auth.lockedOut(email)) return res.status(429).json({ error: auth.LOCK_MESSAGE });

  let user = db.prepare("SELECT id, email, password_hash FROM users WHERE email = ?").get(email) as
    | { id: number; email: string; password_hash: string | null }
    | undefined;

  if (!tester) {
    if (!user && mode === "login") {
      return res
        .status(404)
        .json({ error: "There's no account for this email yet. Check it, or create a plan instead.", code: "no_account" });
    }
    if (!user?.password_hash && password.length < auth.MIN_PASSWORD) {
      return res
        .status(400)
        .json({ error: `Choose a password of at least ${auth.MIN_PASSWORD} characters.`, code: "weak_password" });
    }
    if (user?.password_hash && !auth.checkPassword(password, user.password_hash)) {
      auth.noteFailure(email);
      return mode === "signup"
        ? res.status(409).json({
            error: "There's already an account for this email. Log in with your password.",
            code: "account_exists",
          })
        : res.status(401).json({ error: "That password isn't right.", code: "wrong_password" });
    }
    auth.clearFailures(email);
  }

  if (!user) {
    const hash = tester ? null : auth.hashPassword(password);
    const info = db.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)").run(email, hash);
    const id = Number(info.lastInsertRowid);
    // create an empty profile row so later reads always find something
    db.prepare("INSERT INTO profiles (user_id) VALUES (?)").run(id);
    user = { id, email, password_hash: hash };
  } else if (!tester && !user.password_hash) {
    // An account from before passwords: this is its password from now on.
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(auth.hashPassword(password), user.id);
  }

  auth.logIn(req, res, user.id);
  res.json({ user: { id: user.id, email: user.email } });
});

accountRouter.post("/api/logout", (_req, res) => {
  auth.logOut(res);
  res.json({ ok: true });
});

// --- Delete my account ("My profile") -----------------------------------------
// Deletes the logged-in student's account and, through ON DELETE CASCADE, their
// profile, steps done, chat, and documents with their text. Only the student's
// own account: the id comes from the login cookie, never from the request.
// Copies in the live copy's database backups (deploy/backups/) go when those
// are deleted, after 14 days (BACKUP_KEEP_DAYS in deploy/config.sh).
accountRouter.delete("/api/account", (req, res) => {
  const userId = auth.currentUserId(req);
  if (!userId) return res.status(401).json({ error: "Log in first." });
  db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  auth.logOut(res);
  res.json({ ok: true });
});

// --- Profile: read ----------------------------------------------------------
accountRouter.get("/api/profile/:userId", (req, res) => {
  const userId = Number(req.params.userId);
  const profile = db
    .prepare(
      // The email comes from the account (users), the one place it is kept.
      `SELECT u.email, p.first_name AS firstName, p.nationality, p.age, p.status,
              p.university, p.degree, p.canton, p.arrival,
              p.plans_to_work AS plansToWork, p.stay_length AS stayLength,
              p.municipality, p.housing_status AS housingStatus,
              p.health_coverage AS healthCoverage
         FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?`,
    )
    .get(userId) as Record<string, unknown> | undefined;

  if (!profile) return res.status(404).json({ error: "Profile not found." });
  // Recompute so profiles saved before a classifier fix come back corrected.
  const nationality = typeof profile.nationality === "string" ? profile.nationality : "";
  res.json({
    profile: withServerStatus(profile),
    citizenship: classifyCitizenship(nationality),
  });
});

// --- Citizenship: classify what the student typed (single source of truth) ---
accountRouter.post("/api/citizenship/classify", (req, res) => {
  res.json(classifyCitizenship(String(req.body?.nationality ?? "")));
});

// --- Profile: create/update (upsert) ----------------------------------------
accountRouter.put("/api/profile/:userId", (req, res) => {
  const userId = Number(req.params.userId);
  const exists = db.prepare("SELECT id FROM users WHERE id = ?").get(userId);
  if (!exists) return res.status(404).json({ error: "User not found." });

  // An email in the body is ignored: it is kept only with the account (users),
  // which login decides, so the profile can never hold a different one.
  const b = req.body ?? {};
  db.prepare(
    `INSERT INTO profiles
       (user_id, first_name, nationality, age, status, university, degree, canton, arrival,
        plans_to_work, stay_length, municipality, housing_status, health_coverage, updated_at)
     VALUES
       (@user_id, @first_name, @nationality, @age, @status, @university, @degree, @canton, @arrival,
        @plans_to_work, @stay_length, @municipality, @housing_status, @health_coverage, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET
       first_name=excluded.first_name, nationality=excluded.nationality,
       age=excluded.age, status=excluded.status, university=excluded.university,
       degree=excluded.degree, canton=excluded.canton, arrival=excluded.arrival,
       plans_to_work=excluded.plans_to_work, stay_length=excluded.stay_length,
       municipality=excluded.municipality, housing_status=excluded.housing_status,
       health_coverage=excluded.health_coverage,
       updated_at=datetime('now')`,
  ).run({
    user_id: userId,
    first_name: String(b.firstName ?? ""),
    nationality: String(b.nationality ?? ""),
    age: String(b.age ?? ""),
    status: String(withServerStatus(b).status ?? ""),
    university: String(b.university ?? ""),
    degree: String(b.degree ?? ""),
    canton: String(b.canton ?? ""),
    arrival: String(b.arrival ?? ""),
    plans_to_work: String(b.plansToWork ?? ""),
    stay_length: String(b.stayLength ?? ""),
    municipality: String(b.municipality ?? ""),
    housing_status: String(b.housingStatus ?? ""),
    health_coverage: String(b.healthCoverage ?? ""),
  });

  res.json({ ok: true });
});
