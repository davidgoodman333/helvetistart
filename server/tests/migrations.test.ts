// The database's structure (migrations.ts): a new database gets every table, an
// old one is brought up to date without losing data, each migration runs once,
// and a database from newer code is left alone.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import Database from "better-sqlite3";
import { LATEST, MIGRATIONS, migrate } from "../src/migrations.js";

const quiet = () => {};
const open = () => {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  return db;
};
const version = (db: Database.Database) => db.pragma("user_version", { simple: true }) as number;
const tables = (db: Database.Database) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map(
    (r) => r.name,
  );
const columns = (db: Database.Database, table: string) =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);

const ALL_TABLES = [
  "app_secrets",
  "chat_messages",
  "kb_chunks",
  "kb_facts",
  "kb_meta",
  "kb_sources",
  "plan_step_cache",
  "profiles",
  "step_progress",
  "test_responses",
  "testers",
  "user_document_chunks",
  "user_documents",
  "users",
];

describe("migrations", () => {
  test("are numbered 1, 2, 3, … without gaps", () => {
    assert.deepEqual(
      MIGRATIONS.map((m) => m.version),
      MIGRATIONS.map((_, i) => i + 1),
    );
  });

  test("a new database gets every table and the latest version", () => {
    const db = open();
    assert.equal(migrate(db, quiet).length, LATEST);
    assert.equal(version(db), LATEST);
    assert.deepEqual(tables(db), ALL_TABLES);
    assert.ok(columns(db, "users").includes("password_hash"));
    assert.ok(columns(db, "user_documents").includes("relevant"));
  });

  test("running again changes nothing", () => {
    const db = open();
    migrate(db, quiet);
    db.prepare("INSERT INTO users (email) VALUES ('a@example.com')").run();
    assert.equal(migrate(db, quiet).length, 0);
    assert.equal(version(db), LATEST);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n, 1);
  });

  test("a database from before migrations keeps its data and gets what it was missing", () => {
    // The first version's structure: no passwords, fewer profile answers, the
    // old task tables, the old whole-plan cache.
    const db = open();
    db.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE profiles (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        email TEXT NOT NULL DEFAULT '', first_name TEXT NOT NULL DEFAULT '', nationality TEXT NOT NULL DEFAULT '',
        age TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', university TEXT NOT NULL DEFAULT '',
        degree TEXT NOT NULL DEFAULT '', canton TEXT NOT NULL DEFAULT '', arrival TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT);
      CREATE TABLE progress (user_id INTEGER, task_id INTEGER REFERENCES tasks(id));
      CREATE TABLE plan_cache (key TEXT PRIMARY KEY, plan TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO users (email) VALUES ('alex@example.com');
      INSERT INTO profiles (user_id, email, first_name, nationality) VALUES (1, 'alex@example.com', 'Alex', 'Croatia');
      INSERT INTO tasks VALUES (1, 'Find housing');
      INSERT INTO progress VALUES (1, 1);
    `);
    assert.equal(version(db), 0);

    migrate(db, quiet);

    assert.equal(version(db), LATEST);
    assert.deepEqual(tables(db), ALL_TABLES, "every table, without tasks, progress and plan_cache");
    const profile = db.prepare("SELECT * FROM profiles WHERE user_id = 1").get() as Record<string, string>;
    assert.equal(profile.first_name, "Alex", "the old data is still there");
    assert.equal(profile.nationality, "Croatia");
    assert.equal(profile.stay_length, "", "a new answer starts empty");
    const user = db.prepare("SELECT * FROM users WHERE id = 1").get() as Record<string, unknown>;
    assert.equal(user.email, "alex@example.com");
    assert.equal(user.password_hash, null);
    assert.deepEqual(db.pragma("foreign_key_check"), []);
    assert.equal((db.prepare("SELECT email FROM profiles WHERE user_id = 1").get() as { email: string }).email, "",
      "the copied email is emptied (migration 3); the account keeps it");
  });

  test("a migration that fails leaves the database as it was", () => {
    const db = open();
    migrate(db, quiet);
    const failing = { version: LATEST + 1, name: "fails halfway", up: (d: Database.Database) => {
      d.exec("CREATE TABLE half_done (x)");
      throw new Error("boom");
    } };
    MIGRATIONS.push(failing);
    try {
      assert.throws(() => migrate(db, quiet), /boom/);
    } finally {
      MIGRATIONS.pop();
    }
    assert.equal(version(db), LATEST);
    assert.ok(!tables(db).includes("half_done"));
  });

  test("a database from newer code (after a rollback) is left alone", () => {
    const db = open();
    migrate(db, quiet);
    db.pragma(`user_version = ${LATEST + 5}`);
    const warn = console.warn;
    console.warn = quiet;
    try {
      assert.equal(migrate(db, quiet).length, 0);
    } finally {
      console.warn = warn;
    }
    assert.equal(version(db), LATEST + 5);
  });
});
