import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

// Resolve a stable path to /server/data regardless of where we run from.
// HELVETISTART_DB points somewhere else (the tests use a throwaway database).
const dirname = path.dirname(fileURLToPath(import.meta.url));
const dbFile = process.env.HELVETISTART_DB || path.join(dirname, "..", "data", "app.db");
fs.mkdirSync(path.dirname(dbFile), { recursive: true });

export const db = new Database(dbFile);
db.pragma("journal_mode = WAL"); // better concurrent read/write behaviour
db.pragma("foreign_keys = ON"); // enforce relationships between tables

// --- Schema -----------------------------------------------------------------
// Tables are created only if they don't already exist, so restarting the
// server never wipes your data.
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    email      TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS profiles (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email      TEXT NOT NULL DEFAULT '',
    first_name TEXT NOT NULL DEFAULT '',
    nationality TEXT NOT NULL DEFAULT '',
    age        TEXT NOT NULL DEFAULT '',
    status     TEXT NOT NULL DEFAULT '',
    university TEXT NOT NULL DEFAULT '',
    degree     TEXT NOT NULL DEFAULT '',
    canton     TEXT NOT NULL DEFAULT '',
    arrival    TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Local knowledge base: chunks of official Swiss pages + their embeddings.
  -- 'embedding' is a JSON array of floats; we do cosine similarity in JS.
  CREATE TABLE IF NOT EXISTS kb_chunks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    source_id   TEXT NOT NULL,
    title       TEXT NOT NULL,
    url         TEXT NOT NULL,
    topic       TEXT NOT NULL,
    applies_to  TEXT NOT NULL DEFAULT 'all',
    lang        TEXT NOT NULL DEFAULT 'en',
    chunk_index INTEGER NOT NULL,
    text        TEXT NOT NULL,
    embedding   TEXT NOT NULL,
    fetched_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// --- Migrations ---------------------------------------------------------------
// Add columns introduced after the first version, without touching existing data.
export function addColumnIfMissing(table: string, column: string, definition: string) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

// Tables of the first version, no longer used: a fixed list of six tasks and
// which were done (the plan's own steps and step_progress replaced them).
// `progress` points to `tasks`, so it goes first.
db.exec("DROP TABLE IF EXISTS progress; DROP TABLE IF EXISTS tasks;");

addColumnIfMissing("kb_chunks", "authority", "TEXT NOT NULL DEFAULT 'official'");
// Vectors from different embedding models can't be compared, so each chunk
// records which model made it. Rows from before this column used nomic-embed-text.
addColumnIfMissing("kb_chunks", "embed_model", "TEXT NOT NULL DEFAULT 'nomic-embed-text'");

// Set on chunks from a university's own pages (see Source.institution).
addColumnIfMissing("kb_chunks", "institution", "TEXT");

// A fingerprint of each source's text at the last ingest, so a changed official
// page (e.g. a new rule) is reported for review instead of slipping in unnoticed.
db.exec(`
  CREATE TABLE IF NOT EXISTS kb_sources (
    source_id    TEXT PRIMARY KEY,
    content_hash TEXT NOT NULL,
    checked_at   TEXT NOT NULL DEFAULT (datetime('now')),
    changed_at   TEXT
  );
`);

// When the last FULL refresh of the sources finished. A partial or interrupted
// run updates some sources' checked_at, so that alone can't say the whole
// knowledge base is current.
db.exec(`
  CREATE TABLE IF NOT EXISTS kb_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// The "Ask HelvetiStart" conversation, per user, so the assistant remembers what
// was said earlier and a returning student can continue where they left off.
db.exec(`
  CREATE TABLE IF NOT EXISTS chat_messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('user', 'ai')),
    text       TEXT NOT NULL,
    sources    TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS chat_messages_user ON chat_messages (user_id, id);
`);
// File names of the documents the student sent along with a message.
addColumnIfMissing("chat_messages", "attachments", "TEXT NOT NULL DEFAULT '[]'");

// Generated plans, keyed by a hash of everything the model was given (profile,
// evidence, forms, prompt, model). Same inputs -> same plan, served instantly.
db.exec(`
  CREATE TABLE IF NOT EXISTS plan_cache (
    key        TEXT PRIMARY KEY,
    plan       TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// The text the model wrote for ONE plan step, keyed by a hash of everything it
// was given for that step (the step's brief, its evidence, the answers that
// shape it, the prompt and the model). Students in the same situation share a
// step even when the rest of their plan differs, so most plans are assembled
// from steps that are already written.
db.exec(`
  CREATE TABLE IF NOT EXISTS plan_step_cache (
    key        TEXT PRIMARY KEY,
    step_id    TEXT NOT NULL,
    text       TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Onboarding answers used to personalise the plan.
addColumnIfMissing("profiles", "plans_to_work", "TEXT NOT NULL DEFAULT ''");
addColumnIfMissing("profiles", "stay_length", "TEXT NOT NULL DEFAULT ''");
addColumnIfMissing("profiles", "municipality", "TEXT NOT NULL DEFAULT ''");
addColumnIfMissing("profiles", "housing_status", "TEXT NOT NULL DEFAULT ''");
addColumnIfMissing("profiles", "health_coverage", "TEXT NOT NULL DEFAULT ''");
