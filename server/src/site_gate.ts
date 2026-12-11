// Developer password in front of the whole site, for an online test (as in Flatty).
//
// The password is one fixed password for the whole team, kept in
// server/site_password.txt. Git ignores that file, so the password never reaches
// GitHub; it exists only on the laptop that runs the backend.
// HELVETISTART_SITE_PASSWORD overrides the file. Without either, there is no
// gate (a developer's laptop without the file): everything works as before.
//
// When there is a password, every request (API, and the pages when the backend
// serves the built app) needs the gate cookie. Without it, /api answers 401
// (the app then opens the password page at /__gate) and pages get the password
// page. The right password sets an HttpOnly cookie for HELVETISTART_GATE_DAYS
// days. The cookie holds an expiry time and an HMAC of it, keyed with the
// password: no session table is needed, and changing the password logs everyone out.
//
// Wrong passwords are slowed down: each costs a second, and after MAX_FAILURES
// within LOCK_MINUTES from one address, that address has to wait.
//
// User test: the same page also takes an entrance code (tester_codes.ts), one
// per group. A code gives the tester the next participant number and its own
// cookie, which opens only the test version (TESTER_API), never the developer
// tools. A tester's plan, chat and documents are kept under an account of their
// own (t03@user-test.helvetistart), and a tester can't open anyone else's.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextFunction, Request, Response } from "express";
import { db } from "./db.js";
import * as testerCodes from "./tester_codes.js";
import type { Tester } from "./tester_codes.js";

const SERVER_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASSWORD_FILE = process.env.HELVETISTART_SITE_PASSWORD_FILE ?? path.join(SERVER_DIR, "site_password.txt");
const PASSWORD =
  process.env.HELVETISTART_SITE_PASSWORD ??
  (fs.existsSync(PASSWORD_FILE) ? fs.readFileSync(PASSWORD_FILE, "utf8").trim() : "");
export const ENABLED = PASSWORD.length > 0;
const DAYS = Number(process.env.HELVETISTART_GATE_DAYS ?? 7);
const COOKIE = "helvetistart_gate";
export const LOGIN_PATH = "/__gate";
export const LOGOUT_PATH = "/__gate/logout";
const MAX_FAILURES = 10; // a tester who mistypes is never stuck for long (user test, Dec 2026)
const LOCK_MINUTES = 1;

const KEY = crypto.createHash("sha256").update(`helvetistart-site-gate:${PASSWORD}`).digest();
const TESTER_KEY = crypto.createHash("sha256").update(`helvetistart-tester:${PASSWORD}`).digest();

// What a tester (an entrance code, no password) may use: what the app needs for
// the test. Not: the team's tools (routes/admin.ts: ingest, the key facts,
// source changes) or the questionnaire export.
const TESTER_API = new RegExp(
  "^/api/(health|warmup|session|login|logout|citizenship/classify|kb/status|transparency|assistant" +
    "|plan/(stream|prepare|feedback)|profile/\\d+|chat/\\d+|steps-done/\\d+" +
    "|documents/\\d+(/\\d+(/save)?)?|tester/responses)$",
);
// Routes that belong to one user: a tester may only open their own.
const OWN_DATA = /^\/api\/(profile|chat|steps-done|documents)\/(\d+)/;

const failures = new Map<string, number[]>();

const sign = (expires: number) => crypto.createHmac("sha256", KEY).update(String(expires)).digest("hex");

function makeCookie(): string {
  const expires = Math.floor(Date.now() / 1000 + DAYS * 86400);
  return `${expires}.${sign(expires)}`;
}

function same(a: string, b: string): boolean {
  return a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function validGate(value: string | undefined): boolean {
  const [expires, signature] = (value ?? "").split(".");
  return Boolean(expires && signature) && Number(expires) > Date.now() / 1000 && same(signature, sign(Number(expires)));
}

function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0) out[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim());
  }
  return out;
}

/** The tester while an entrance code is in use on this device, otherwise null. */
export function currentTester(req: Request): Tester | null {
  if (!ENABLED) return null;
  return testerCodes.readCookie(cookies(req)[testerCodes.COOKIE], TESTER_KEY);
}

/** Someone with the developer password (always true when there is no gate). */
export function isDeveloper(req: Request): boolean {
  return !ENABLED || validGate(cookies(req)[COOKIE]);
}

/** The id of a tester's own account, once they have signed in. */
export function testerUserId(tester: Tester): number | null {
  const row = db.prepare("SELECT id FROM users WHERE email = ?").get(testerCodes.testerEmail(tester)) as
    | { id: number }
    | undefined;
  return row?.id ?? null;
}

function client(req: Request): string {
  // Behind Tailscale Funnel every request comes from this machine, and Funnel
  // passes the visitor's address on in X-Forwarded-For, replacing any the
  // visitor sent. Anyone can send that header, so it is only believed when the
  // request really comes from this machine; the last entry is the one our own
  // proxy added. CF-Connecting-IP is not used: Funnel passes a visitor's own
  // copy through unchanged, so a new made-up one per try would dodge the lock.
  const direct = req.socket.remoteAddress ?? "unknown";
  if (direct === "127.0.0.1" || direct === "::1" || direct === "::ffff:127.0.0.1") {
    const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",");
    return forwarded[forwarded.length - 1].trim() || direct;
  }
  return direct;
}

function locked(who: string): boolean {
  const cutoff = Date.now() - LOCK_MINUTES * 60_000;
  const recent = (failures.get(who) ?? []).filter((t) => t > cutoff);
  failures.set(who, recent);
  return recent.length >= MAX_FAILURES;
}

function secure(req: Request): boolean {
  // A request that came through a tunnel or proxy was https in the visitor's
  // browser; only a direct local request (development) is plain http.
  const forwarded = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim();
  return req.secure || forwarded === "https" || Boolean(req.headers["x-forwarded-for"] || req.headers["cf-connecting-ip"]);
}

function setCookie(res: Response, req: Request, name: string, value: string, days: number) {
  res.cookie(name, value, { maxAge: days * 86400_000, httpOnly: true, secure: secure(req), sameSite: "lax", path: "/" });
}

// Only paths on this site: "//evil.example" would leave it.
function safeNext(value: unknown): string {
  const next = typeof value === "string" ? value : "/";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith(LOGIN_PATH) ? next : "/";
}

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The password page, in the app's style (sent before the app itself is allowed to load). */
function page(res: Response, next: string, message = "", status = 401) {
  const error = message ? `<p class="error" role="alert">${escape(message)}</p>` : "";
  res
    .status(status)
    .set("Cache-Control", "no-store")
    .type("html")
    .send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>HelvetiStart · Developer preview</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px 16px;
         background: #f4f2ed; color: #151515; font-family: "DM Sans", system-ui, -apple-system, sans-serif; }
  main { width: 100%; max-width: 380px; padding: 32px 28px; border: 1px solid #d9d6cf; background: #f8f7f3; }
  .brand { display: flex; align-items: center; gap: 12px; font-size: 19px; font-weight: 700; letter-spacing: -.03em; }
  .mark { position: relative; width: 24px; height: 24px; background: #e4342d; }
  .mark::before, .mark::after { content: ""; position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); background: #fff; }
  .mark::before { width: 4px; height: 13px; } .mark::after { width: 13px; height: 4px; }
  .code { margin: 28px 0 6px; color: #e4342d; font-family: "Space Mono", ui-monospace, monospace; font-size: 11px;
          font-weight: 700; letter-spacing: .12em; }
  h1 { margin: 0 0 20px; font-size: 22px; letter-spacing: -.02em; }
  label { display: block; margin-bottom: 7px; font-family: "Space Mono", ui-monospace, monospace; font-size: 12px;
          font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #55544f; }
  input { width: 100%; height: 50px; padding: 0 14px; border: 1px solid #d9d6cf; background: #fff; color: inherit; font: inherit; font-size: 16px; }
  input:focus { outline: 2px solid #e4342d; outline-offset: 1px; }
  button { width: 100%; height: 50px; margin-top: 16px; border: 0; background: #151515; color: #fff;
           font: inherit; font-weight: 700; cursor: pointer; }
  button:hover { background: #000; }
  .error { margin: 14px 0 0; padding: 10px 12px; background: #fbf3e2; border-left: 2px solid #c98a0b; font-size: 14px; }
  .note { margin: 18px 0 0; color: #74736e; font-size: 13px; line-height: 1.5; }
</style></head>
<body><main>
  <div class="brand"><span class="mark" aria-hidden="true"></span>HelvetiStart</div>
  <p class="code">DEVELOPER PREVIEW</p>
  <h1>Enter the password or your tester code</h1>
  <form method="post" action="${LOGIN_PATH}">
    <input type="hidden" name="next" value="${escape(next)}">
    <input id="password" name="password" type="password" aria-label="Password or tester code" autocomplete="current-password" required autofocus>
    <button type="submit">Continue</button>
  </form>
  ${error}
  <p class="note">This test version is only open to the HelvetiStart team. Taking part in the user test? Enter the code you were given.</p>
  <p class="note">Demo version for our user test. Please don't upload real ID documents or letters with personal data; use a sample instead.</p>
</main></body></html>`);
}

function readForm(req: Request): Promise<URLSearchParams> {
  return new Promise((resolve) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      if (body.length < 10_000) body += chunk;
    });
    req.on("end", () => resolve(new URLSearchParams(body)));
    req.on("error", () => resolve(new URLSearchParams()));
  });
}

/** Express middleware: put it before every route. */
export async function siteGate(req: Request, res: Response, next: NextFunction) {
  const url = req.path;

  if (url === LOGOUT_PATH) {
    // "Lock site" for the team, or "End test session" for a tester.
    res.clearCookie(COOKIE, { path: "/" });
    res.clearCookie(testerCodes.COOKIE, { path: "/" });
    res.clearCookie("helvetistart_user", { path: "/" }); // and the student login (auth.ts)
    return res.redirect(303, "/");
  }

  if (!ENABLED) return next();

  if (url === LOGIN_PATH && req.method === "POST") {
    const form = await readForm(req);
    const target = safeNext(form.get("next"));
    const who = client(req);
    if (locked(who)) return page(res, target, `Too many wrong tries. Please wait a minute and try again.`, 429);
    const password = form.get("password") ?? "";
    let group: testerCodes.Group | null = null;
    if (!same(password, PASSWORD)) {
      group = testerCodes.check(password);
      if (!group) {
        failures.set(who, [...(failures.get(who) ?? []), Date.now()]);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return page(res, target, "That password or tester code isn't right.");
      }
    }
    failures.delete(who);
    if (group) {
      // A new tester: the next participant number, and the start of the app.
      const participant = testerCodes.newTester(group);
      setCookie(res, req, testerCodes.COOKIE, testerCodes.makeCookie(participant, group, TESTER_KEY), testerCodes.DAYS);
      res.clearCookie(COOKIE, { path: "/" });
      return res.redirect(303, "/");
    }
    setCookie(res, req, COOKIE, makeCookie(), DAYS);
    return res.redirect(303, target);
  }

  const developer = validGate(cookies(req)[COOKIE]);
  const tester = developer ? null : currentTester(req);
  if (url === LOGIN_PATH && (developer || tester)) return res.redirect(303, safeNext(req.query.next));

  if (tester) {
    const api = url.startsWith("/api/");
    if (api && !TESTER_API.test(url)) {
      return res
        .status(403)
        .set("Cache-Control", "no-store")
        .json({ error: "This isn't part of the user test.", code: "not_in_test" });
    }
    const own = url.match(OWN_DATA);
    if (own && Number(own[2]) !== testerUserId(tester)) {
      return res.status(403).set("Cache-Control", "no-store").json({ error: "That isn't your session.", code: "not_yours" });
    }
    return next();
  }

  if (!developer) {
    if (url.startsWith("/api/")) {
      return res
        .status(401)
        .set("Cache-Control", "no-store")
        .json({ error: "Enter the developer password first.", code: "site_locked" });
    }
    return page(res, safeNext(url === LOGIN_PATH ? req.query.next : req.originalUrl));
  }

  res.set("X-Robots-Tag", "noindex, nofollow"); // keep the test version out of search engines
  return next();
}
