// Entrance codes for the user test (docs: server/README-user-test.md).
//
// There is one shared entrance code per group, the groups of the interviews:
// W = EU West, E = EU East, N = Non-EU. The last letter of a code is its group,
// e.g. S0W, S0E, S0N. On the developer password page (site_gate.ts) a tester
// types the code instead of the password. It opens only the test version of
// HelvetiStart: the app and the questionnaire behind the "Feedback" button,
// none of the developer tools (ingest, key-fact review, the answer export).
//
// Every time a code is entered, the tester gets the next participant number
// (T01, T02, ...), so the answers of different testers stay apart. It is shown
// in the app and in the questionnaire, so the moderator can note it next to the
// session notes (the "User test TEMPLATE" sheet in docs/interviews/user-tests/HelvetiStart_User_Tests.xlsx).
//
// The codes live in server/tester_codes.txt, one per line, which git ignores
// like the password file. The letter O counts as the digit 0, so "SOW" and
// "S0W" are the same code. A code deleted from the file stops working at once,
// also for testers who are already in.
//
//   npm run usertest -- codes add S0W S0E S0N

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";

const SERVER_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CODES_FILE = process.env.HELVETISTART_TESTER_CODES_FILE ?? path.join(SERVER_DIR, "tester_codes.txt");
export const COOKIE = "helvetistart_tester";
export const DAYS = Number(process.env.HELVETISTART_TESTER_DAYS ?? 7);

export const GROUPS = { W: "EU West", E: "EU East", N: "Non-EU" } as const;
export type Group = keyof typeof GROUPS;
const CODE = /^[A-Z0-9-]{1,39}[WEN]$/; // the last letter is the group
const PARTICIPANT = /^T\d{2,5}$/;

export type Tester = { id: string; group: Group };

db.exec(`
  CREATE TABLE IF NOT EXISTS testers (
    id         INTEGER PRIMARY KEY AUTOINCREMENT, -- participant T01, T02, ...: one per entered code
    test_group TEXT NOT NULL,                     -- W, E or N, from the entrance code
    entered_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

/** The next participant number ("T07") for someone who just entered an entrance code. */
export function newTester(group: Group): string {
  const info = db.prepare("INSERT INTO testers (test_group) VALUES (?)").run(group);
  return `T${String(info.lastInsertRowid).padStart(2, "0")}`;
}

export function testers(): { id: string; group: Group; enteredAt: string }[] {
  return (db.prepare("SELECT id, test_group, entered_at FROM testers ORDER BY id").all() as {
    id: number;
    test_group: Group;
    entered_at: string;
  }[]).map((row) => ({ id: `T${String(row.id).padStart(2, "0")}`, group: row.test_group, enteredAt: row.entered_at }));
}

/** The account a tester's plan, chat and documents are kept under: no real e-mail address. */
export const testerEmail = (tester: Tester) => `${tester.id.toLowerCase()}@user-test.helvetistart`;

export function normalise(code: string): string {
  return code.trim().toUpperCase().replace(/O/g, "0");
}

let cache: { mtime: number; codes: Map<string, Group> } = { mtime: -1, codes: new Map() };

/** {"S0W" => "W", ...} (normalised). The file is read again whenever it changes. */
export function codes(): Map<string, Group> {
  let mtime: number;
  try {
    mtime = fs.statSync(CODES_FILE).mtimeMs;
  } catch {
    return new Map();
  }
  if (mtime !== cache.mtime) {
    const found = new Map<string, Group>();
    for (const line of fs.readFileSync(CODES_FILE, "utf8").split("\n")) {
      const code = normalise(line.split("#", 1)[0]);
      if (CODE.test(code)) found.set(code, code.at(-1) as Group);
    }
    cache = { mtime, codes: found };
  }
  return cache.codes;
}

const same = (a: string, b: string) =>
  a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The group if `entered` is an entrance code, otherwise null. */
export function check(entered: string): Group | null {
  const code = normalise(entered);
  for (const [known, group] of codes()) if (same(known, code)) return group;
  return null;
}

const sign = (secret: Buffer, participant: string, group: string, expires: number) =>
  crypto.createHmac("sha256", secret).update(`${participant}.${group}.${expires}`).digest("hex");

export function makeCookie(participant: string, group: Group, secret: Buffer): string {
  const expires = Math.floor(Date.now() / 1000 + DAYS * 86400);
  return `${participant}.${group}.${expires}.${sign(secret, participant, group, expires)}`;
}

/** The tester for a valid cookie whose group still has a code, otherwise null. */
export function readCookie(value: string | undefined, secret: Buffer): Tester | null {
  const [participant, group, expires, signature] = (value ?? "").split(".");
  if (!participant || !group || !expires || !signature) return null;
  if (!PARTICIPANT.test(participant) || !(group in GROUPS) || Number(expires) < Date.now() / 1000) return null;
  if (![...codes().values()].includes(group as Group)) return null;
  if (!same(signature, sign(secret, participant, group, Number(expires)))) return null;
  return { id: participant, group: group as Group };
}

/** Adds entrance codes. Returns [code, created] per code; created is false if it already existed. */
export function add(newCodes: string[]): [string, boolean][] {
  const existing = new Set(codes().keys());
  const result: [string, boolean][] = [];
  const lines: string[] = [];
  for (const raw of newCodes) {
    const code = normalise(raw);
    if (!CODE.test(code)) {
      throw new Error(`"${raw}" isn't an entrance code: letters, digits and '-', ending in W, E or N (the group).`);
    }
    result.push([code, !existing.has(code)]);
    if (!existing.has(code)) {
      existing.add(code);
      lines.push(code);
    }
  }
  if (lines.length) {
    const fresh = !fs.existsSync(CODES_FILE) || fs.statSync(CODES_FILE).size === 0;
    fs.appendFileSync(
      CODES_FILE,
      (fresh
        ? "# HelvetiStart entrance codes (src/tester_codes.ts), one per line; the last letter is the group (W, E, N).\n" +
          "# Git ignores this file: never commit it.\n"
        : "") + lines.map((line) => `${line}\n`).join(""),
    );
  }
  return result;
}
