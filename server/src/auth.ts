// Student accounts: an email and a password, and a login cookie.
//
// The student chooses a password the first time (when they create their plan).
// It is stored only as a scrypt hash with its own random salt. Accounts made
// before passwords existed have no hash yet: the first password used to log in
// to one becomes its password.
//
// Logging in sets an HttpOnly cookie that holds the user id, an expiry time and
// an HMAC of both. Every route that belongs to one user (profile, plan
// progress, chat, documents, the assistant's saved conversation) only answers
// for the user in that cookie, so knowing someone's email or id isn't enough.
// "Log out" clears the cookie.
//
// The HMAC key is random, made once and kept in its own file next to the
// database (server/data/login.key, readable only by its owner), never in the
// database itself: database backups must not hold a key that can sign anyone's
// login. Restarting the server keeps everyone logged in; deleting the file logs
// everyone out (do that if a backup from before December 2026 leaks: those
// still held the key).

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";
import { dataDir, db } from "./db.js";

export const COOKIE = "helvetistart_user";
const DAYS = Number(process.env.HELVETISTART_LOGIN_DAYS ?? 30);
export const MIN_PASSWORD = 8;

// The password_hash column is in migrations.ts.

export const KEY_FILE = process.env.HELVETISTART_LOGIN_KEY_FILE ?? path.join(dataDir, "login.key");

function loginKey(): Buffer {
  if (!fs.existsSync(KEY_FILE)) {
    // Until December 2026 the key was in the database (app_secrets): move it
    // to the file, so nobody is logged out. Otherwise make a new one.
    const old = db.prepare("SELECT value FROM app_secrets WHERE name = 'login'").get() as { value: string } | undefined;
    try {
      fs.writeFileSync(KEY_FILE, old?.value ?? crypto.randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err; // made at the same moment by another start
    }
  }
  db.prepare("DELETE FROM app_secrets WHERE name = 'login'").run();
  const key = fs.readFileSync(KEY_FILE, "utf8").trim();
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error(`${KEY_FILE} isn't a login key: delete it to make a new one.`);
  return Buffer.from(key, "hex");
}
const KEY = loginKey();

// --- Passwords ---------------------------------------------------------------

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function checkPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(salt, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Wrong passwords per email: after MAX_FAILURES within LOCK_MINUTES, wait.
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const failures = new Map<string, number[]>();
export function lockedOut(email: string): boolean {
  const cutoff = Date.now() - LOCK_MINUTES * 60_000;
  const recent = (failures.get(email) ?? []).filter((t) => t > cutoff);
  failures.set(email, recent);
  return recent.length >= MAX_FAILURES;
}
export const noteFailure = (email: string) => failures.set(email, [...(failures.get(email) ?? []), Date.now()]);
export const clearFailures = (email: string) => failures.delete(email);
export const LOCK_MESSAGE = `Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes.`;

// --- The login cookie ----------------------------------------------------------

const sign = (userId: number, expires: number) =>
  crypto.createHmac("sha256", KEY).update(`${userId}.${expires}`).digest("hex");

function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0) out[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim());
  }
  return out;
}

/** The logged-in user's id on this device, or null. */
export function currentUserId(req: Request): number | null {
  const [id, expires, signature] = (cookies(req)[COOKIE] ?? "").split(".");
  if (!id || !expires || !signature || Number(expires) < Date.now() / 1000) return null;
  const expected = sign(Number(id), Number(expires));
  if (signature.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  return Number(id);
}

function secure(req: Request): boolean {
  const forwarded = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim();
  return req.secure || forwarded === "https" || Boolean(req.headers["x-forwarded-for"] || req.headers["cf-connecting-ip"]);
}

export function logIn(req: Request, res: Response, userId: number) {
  const expires = Math.floor(Date.now() / 1000 + DAYS * 86400);
  res.cookie(COOKIE, `${userId}.${expires}.${sign(userId, expires)}`, {
    maxAge: DAYS * 86400_000,
    httpOnly: true,
    secure: secure(req),
    sameSite: "lax",
    path: "/",
  });
}

export function logOut(res: Response) {
  res.clearCookie(COOKIE, { path: "/" });
}

/** Is there an account with this id? */
export const userExists = (userId: number) =>
  Number.isInteger(userId) && !!db.prepare("SELECT id FROM users WHERE id = ?").get(userId);

// Routes that belong to one user, by the id in the path.
const OWN_DATA = /^\/api\/(profile|chat|steps-done|documents)\/(\d+)/;

/**
 * Express middleware (after express.json): a user's routes only answer for the
 * user who is logged in on this device. Otherwise 401 "signed_out", and the app
 * goes back to the login screen.
 */
export function ownDataOnly(req: Request, res: Response, next: NextFunction) {
  const own = req.path.match(OWN_DATA);
  const bodyUser = req.path === "/api/assistant" ? Number(req.body?.userId) : NaN;
  const wanted = own ? Number(own[2]) : Number.isFinite(bodyUser) && bodyUser > 0 ? bodyUser : null;
  if (wanted !== null && wanted !== currentUserId(req)) {
    return res
      .status(401)
      .set("Cache-Control", "no-store")
      .json({ error: "Please log in again.", code: "signed_out" });
  }
  return next();
}
