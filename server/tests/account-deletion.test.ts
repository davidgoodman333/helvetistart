// "Delete my account" (DELETE /api/account, routes/account.ts): the student's
// account and everything stored with it go; another student's data stays; it
// needs a login, and only ever deletes the logged-in student's own account.

import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { client, startApp, testSettings } from "./helpers.js";

testSettings();
const { db } = await import("../src/db.js"); // all tables, through migrations.ts
const app = await startApp();
after(() => app.close());

const TABLES = ["profiles", "step_progress", "chat_messages", "user_documents"] as const;
const rowsFor = (userId: number): Record<string, number> =>
  Object.fromEntries<number>([
    ["users", (db.prepare("SELECT COUNT(*) AS n FROM users WHERE id = ?").get(userId) as { n: number }).n],
    ...TABLES.map((t): [string, number] => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ?`).get(userId) as { n: number }).n]),
    [
      "user_document_chunks",
      (
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM user_document_chunks WHERE document_id IN (SELECT id FROM user_documents WHERE user_id = ?)",
          )
          .get(userId) as { n: number }
      ).n,
    ],
  ]);
const allChunks = () => (db.prepare("SELECT COUNT(*) AS n FROM user_document_chunks").get() as { n: number }).n;

/** A student with something in every table: profile, steps done, chat, a document and its text. */
async function studentWithData(email: string) {
  const call = client(app.base);
  const id = (await call("POST", "/api/login", { email, password: "password123", mode: "signup" })).body.user.id as number;
  await call("PUT", `/api/profile/${id}`, { email, firstName: "Alex", nationality: "Croatia" });
  await call("PUT", `/api/steps-done/${id}`, { done: ["housing", "budget"] });
  db.prepare("INSERT INTO chat_messages (user_id, role, text) VALUES (?, 'user', 'Do I need a visa?')").run(id);
  const doc = db
    .prepare("INSERT INTO user_documents (user_id, filename, mime, size, saved) VALUES (?, 'letter.pdf', 'application/pdf', 10, 1)")
    .run(id).lastInsertRowid;
  db.prepare("INSERT INTO user_document_chunks (document_id, chunk_index, text, embedding, embed_model) VALUES (?, 0, 'x', '[]', 'm')").run(doc);
  return { call, id };
}

describe("deleting an account", () => {
  test("without a login: 401, nothing deleted", async () => {
    const res = await client(app.base)("DELETE", "/api/account");
    assert.equal(res.status, 401);
  });

  test("the student's account and everything stored with it go; the other student's data stays", async () => {
    const alex = await studentWithData("alex@example.com");
    const sam = await studentWithData("sam@example.com");
    for (const n of Object.values(rowsFor(alex.id))) assert.ok(n > 0, "the test student has data in every table");
    const samBefore = rowsFor(sam.id);
    const chunksBefore = allChunks();

    const res = await alex.call("DELETE", "/api/account");
    assert.equal(res.status, 200);
    assert.deepEqual(Object.values(rowsFor(alex.id)), [0, 0, 0, 0, 0, 0], "nothing of Alex is left");
    assert.deepEqual(rowsFor(sam.id), samBefore, "Sam's data is untouched");
    assert.equal(allChunks(), chunksBefore - 1);

    // Logged out: the login cookie is gone, and the email can be used again.
    assert.equal((await alex.call("GET", "/api/session")).body.userId, null);
    const again = await client(app.base)("POST", "/api/login", { email: "alex@example.com", password: "password123", mode: "login" });
    assert.equal(again.status, 404);
  });
});
