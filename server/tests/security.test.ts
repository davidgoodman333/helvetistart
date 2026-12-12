// Logins and codes (src/auth.ts, src/tester_codes.ts): passwords are stored
// only as hashes, and a login cookie or tester cookie that was changed, forged,
// signed with another key or has expired is refused.

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, describe, test } from "node:test";
import { client, startApp, testSettings } from "./helpers.js";

const dir = testSettings();
const auth = await import("../src/auth.js");
const codes = await import("../src/tester_codes.js");
const { db } = await import("../src/db.js");
const app = await startApp();
after(() => app.close());

describe("passwords (auth.ts)", () => {
  test("stored only as a salted scrypt hash", () => {
    const stored = auth.hashPassword("correct horse");
    assert.match(stored, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.ok(!stored.includes("correct horse"));
    assert.notEqual(auth.hashPassword("correct horse"), stored, "the same password must get a new salt");
  });
  test("the right password matches, a wrong one doesn't", () => {
    const stored = auth.hashPassword("correct horse");
    assert.equal(auth.checkPassword("correct horse", stored), true);
    assert.equal(auth.checkPassword("correct horsE", stored), false);
  });
  test("a stored value that isn't a hash never matches", () => {
    assert.equal(auth.checkPassword("anything", "plain-text-password"), false);
    assert.equal(auth.checkPassword("anything", ""), false);
  });
});

describe("the login cookie (auth.ts)", () => {
  // The cookie is "<user id>.<expiry>.<HMAC of both>", signed with a key kept in its own file.
  const key = () => Buffer.from(fs.readFileSync(auth.KEY_FILE, "utf8").trim(), "hex");

  test("the key is in its own file, readable only by its owner, and not in the database (so not in backups)", () => {
    assert.equal(fs.statSync(auth.KEY_FILE).mode & 0o777, 0o600);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM app_secrets").get() as { n: number }).n, 0);
  });
  const signed = (id: number, expires: number) =>
    `${id}.${expires}.${crypto.createHmac("sha256", key()).update(`${id}.${expires}`).digest("hex")}`;
  const sessionWith = async (cookie: string) => {
    const res = await fetch(`${app.base}/api/session`, { headers: { Cookie: `${auth.COOKIE}=${cookie}` } });
    return ((await res.json()) as { userId: number | null }).userId;
  };

  let id = 0;
  let cookie = "";
  test("logging in sets a cookie that identifies the student", async () => {
    const call = client(app.base);
    id = (await call("POST", "/api/login", { email: "cookie@example.com", password: "password123", mode: "signup" })).body.user.id;
    const res = await fetch(`${app.base}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "cookie@example.com", password: "password123", mode: "login" }),
    });
    const set = res.headers.getSetCookie().find((c) => c.startsWith(`${auth.COOKIE}=`))!;
    assert.match(set, /HttpOnly/i);
    cookie = decodeURIComponent(set.split(";")[0].split("=")[1]);
    assert.equal(await sessionWith(cookie), id);
  });
  test("another user's id in the cookie is refused", async () => {
    const [, expires, signature] = cookie.split(".");
    assert.equal(await sessionWith(`${id + 1}.${expires}.${signature}`), null);
  });
  test("a longer expiry in the cookie is refused", async () => {
    const [, expires, signature] = cookie.split(".");
    assert.equal(await sessionWith(`${id}.${Number(expires) + 86400}.${signature}`), null);
  });
  test("a cookie signed with another key is refused", async () => {
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const forged = crypto.createHmac("sha256", "not-the-key").update(`${id}.${expires}`).digest("hex");
    assert.equal(await sessionWith(`${id}.${expires}.${forged}`), null);
  });
  test("a correctly signed but expired cookie is refused", async () => {
    assert.equal(await sessionWith(signed(id, Math.floor(Date.now() / 1000) + 3600)), id);
    assert.equal(await sessionWith(signed(id, Math.floor(Date.now() / 1000) - 60)), null);
  });
});

describe("tester codes (tester_codes.ts)", () => {
  const secret = crypto.randomBytes(32);
  const signTester = (participant: string, group: string, expires: number, key = secret) =>
    `${participant}.${group}.${expires}.${crypto.createHmac("sha256", key).update(`${participant}.${group}.${expires}`).digest("hex")}`;

  test("the letter O counts as the digit 0, and case doesn't matter", () => {
    assert.equal(codes.normalise(" bern-o1-w "), "BERN-01-W");
  });
  test("a code must end in its group: W, E or N", () => {
    assert.throws(() => codes.add(["BERN-01-X"]), /isn't an entrance code/);
  });
  test("added codes are found again, with their group; unknown ones aren't", () => {
    const added = codes.add(["TEST-ONE-W", "TEST-TWO-N"]);
    assert.deepEqual(added, [["TEST-0NE-W", true], ["TEST-TW0-N", true]]);
    assert.equal(codes.check("test-one-w"), "W");
    assert.equal(codes.check("TEST-TWO-N"), "N");
    assert.equal(codes.check("TEST-THREE-E"), null);
    assert.match(fs.readFileSync(path.join(dir, "tester_codes.txt"), "utf8"), /TEST-0NE-W/);
  });
  test("adding a code twice keeps one", () => {
    assert.deepEqual(codes.add(["TEST-ONE-W"]), [["TEST-0NE-W", false]]);
  });
  test("a tester cookie made by the app is read back", () => {
    assert.deepEqual(codes.readCookie(codes.makeCookie("T01", "W", secret), secret), { id: "T01", group: "W" });
  });
  test("a tester cookie that was changed, signed with another key or expired is refused", () => {
    const soon = Math.floor(Date.now() / 1000) + 3600;
    assert.deepEqual(codes.readCookie(signTester("T02", "N", soon), secret), { id: "T02", group: "N" });
    const [, , expires, signature] = signTester("T02", "N", soon).split(".");
    assert.equal(codes.readCookie(`T03.N.${expires}.${signature}`, secret), null, "changed participant");
    assert.equal(codes.readCookie(signTester("T02", "N", soon, crypto.randomBytes(32)), secret), null, "another key");
    assert.equal(codes.readCookie(signTester("T02", "N", Math.floor(Date.now() / 1000) - 60), secret), null, "expired");
  });
  test("a tester cookie for a group without a code is refused (deleting a group's code ends its sessions)", () => {
    assert.equal(codes.readCookie(signTester("T04", "E", Math.floor(Date.now() / 1000) + 3600), secret), null);
  });
});
