// The database's structure, as a numbered list of changes (migrations).
//
// The database remembers the number of the last change it received (SQLite's
// `user_version`). At start-up, migrate() runs every change with a higher
// number, in order, each in a transaction with its new number: a change runs
// exactly once, and one that fails leaves the database as it was.
//
// To change the structure: add a migration at the end with the next number.
// Never edit or remove one that is already on main: databases that ran it
// won't run it again. Keep changes backward-compatible (add, don't rename or
// remove what the running version still reads), because the live updater's
// rollback brings back the old code, not the old database (deploy/README.md).
// The updater backs the database up before every update.

import type Database from "better-sqlite3";

type DB = Database.Database;
export type Migration = { version: number; name: string; up: (db: DB) => void };

/** Add a column if the table doesn't have it yet (for databases older than the column). */
function addColumnIfMissing(db: DB, table: string, column: string, definition: string) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export const MIGRATIONS: Migration[] = [
  {
    // Every table as it was when migrations began (December 2026). Databases
    // made before then already have some or all of it: every statement only
    // adds what is missing, so this is safe on them and on an empty database.
    version: 1,
    name: "baseline",
    up(db) {
      // --- Accounts and profiles ---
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

        -- The key that signs login cookies (auth.ts).
        CREATE TABLE IF NOT EXISTS app_secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      `);
      // NULL for tester accounts, which log in with an entrance code instead (auth.ts).
      addColumnIfMissing(db, "users", "password_hash", "TEXT");
      // Onboarding answers used to personalise the plan.
      addColumnIfMissing(db, "profiles", "plans_to_work", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "profiles", "stay_length", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "profiles", "municipality", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "profiles", "housing_status", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "profiles", "health_coverage", "TEXT NOT NULL DEFAULT ''");

      // Tables of the first version, no longer used: a fixed list of six tasks
      // and which were done (the plan's own steps and step_progress replaced
      // them). `progress` points to `tasks`, so it goes first.
      db.exec("DROP TABLE IF EXISTS progress; DROP TABLE IF EXISTS tasks;");

      // --- Knowledge base: chunks of official Swiss pages and their embeddings ---
      // 'embedding' is a JSON array of floats; cosine similarity is done in JS.
      db.exec(`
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

        -- A fingerprint of each source's text at the last ingest, so a changed
        -- official page is reported for review instead of slipping in unnoticed.
        CREATE TABLE IF NOT EXISTS kb_sources (
          source_id    TEXT PRIMARY KEY,
          content_hash TEXT NOT NULL,
          checked_at   TEXT NOT NULL DEFAULT (datetime('now')),
          changed_at   TEXT
        );

        -- E.g. when the last FULL refresh of the sources finished (refresh.ts).
        CREATE TABLE IF NOT EXISTS kb_meta (
          key   TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        -- Key facts extracted from the sources, used once a person approves them (facts.ts).
        CREATE TABLE IF NOT EXISTS kb_facts (
          question_id    TEXT PRIMARY KEY,
          value          TEXT NOT NULL,
          quote          TEXT NOT NULL,
          title          TEXT NOT NULL,
          url            TEXT NOT NULL,
          extracted_at   TEXT NOT NULL DEFAULT (datetime('now')),
          previous_value TEXT,
          changed_at     TEXT
        );
      `);
      addColumnIfMissing(db, "kb_chunks", "authority", "TEXT NOT NULL DEFAULT 'official'");
      // Vectors from different embedding models can't be compared, so each chunk
      // records which model made it. Rows from before this column used nomic-embed-text.
      addColumnIfMissing(db, "kb_chunks", "embed_model", "TEXT NOT NULL DEFAULT 'nomic-embed-text'");
      // Set on chunks from a university's own pages (see Source.institution).
      addColumnIfMissing(db, "kb_chunks", "institution", "TEXT");
      addColumnIfMissing(db, "kb_facts", "status", "TEXT NOT NULL DEFAULT 'pending'");

      // --- Plans ---
      db.exec(`
        -- The text the model wrote for ONE plan step, keyed by a hash of
        -- everything it was given for that step (brief, evidence, the answers
        -- that shape it, prompt, model). Students in the same situation share a
        -- step, so most plans are assembled from steps that are already written.
        CREATE TABLE IF NOT EXISTS plan_step_cache (
          key        TEXT PRIMARY KEY,
          step_id    TEXT NOT NULL,
          text       TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- Whole generated plans; no longer used (see migration 2).
        CREATE TABLE IF NOT EXISTS plan_cache (
          key        TEXT PRIMARY KEY,
          plan       TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- Steps the student marked complete, by the step's id (e.g. "isa"), so a
        -- step stays done when the plan is rebuilt and steps move around.
        CREATE TABLE IF NOT EXISTS step_progress (
          user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          step_id      TEXT NOT NULL,
          completed_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, step_id)
        );
      `);

      // --- The "Ask HelvetiStart" conversation, per student ---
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
      addColumnIfMissing(db, "chat_messages", "attachments", "TEXT NOT NULL DEFAULT '[]'");

      // --- Documents a student uploads, their text and its chunks (documents.ts) ---
      db.exec(`
        CREATE TABLE IF NOT EXISTS user_documents (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          filename    TEXT NOT NULL,
          mime        TEXT NOT NULL,
          size        INTEGER NOT NULL,
          status      TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'ready', 'failed')),
          error       TEXT,
          text        TEXT NOT NULL DEFAULT '',
          doc_type    TEXT NOT NULL DEFAULT '',
          summary     TEXT NOT NULL DEFAULT '',
          key_details TEXT NOT NULL DEFAULT '[]',
          created_at  TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS user_documents_user ON user_documents (user_id, id);

        CREATE TABLE IF NOT EXISTS user_document_chunks (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          document_id INTEGER NOT NULL REFERENCES user_documents(id) ON DELETE CASCADE,
          chunk_index INTEGER NOT NULL,
          text        TEXT NOT NULL,
          embedding   TEXT NOT NULL,
          embed_model TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS user_document_chunks_doc ON user_document_chunks (document_id);
      `);
      // An English title, the date by which the document asks the student to act
      // (YYYY-MM-DD, checked against the text) and what is due then. `saved`:
      // shown in the Documents section (a file shared in the chat isn't, until
      // the student keeps it). `relevant`: 0 for a file with nothing to do with
      // studying or living in Switzerland; it isn't analysed further or searched.
      addColumnIfMissing(db, "user_documents", "title", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "user_documents", "deadline", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "user_documents", "deadline_note", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "user_documents", "saved", "INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing(db, "user_documents", "relevant", "INTEGER NOT NULL DEFAULT 1");

      // --- User test: participants and questionnaire answers (tester_codes.ts, user_test.ts) ---
      db.exec(`
        CREATE TABLE IF NOT EXISTS testers (
          id         INTEGER PRIMARY KEY AUTOINCREMENT, -- participant T01, T02, ...: one per entered code
          test_group TEXT NOT NULL,                     -- W, E or N, from the entrance code
          entered_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS test_responses (
          participant  TEXT NOT NULL,                       -- T01 ... (table testers); '' for the team outside the test
          test_group   TEXT NOT NULL,                       -- W, E or N from the entrance code; '' outside the test
          answers      TEXT NOT NULL,                       -- JSON: {"likert": {...}, "choices": {...}, "open": {...}}
          submitted_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);
    },
  },
  {
    // Whole plans were cached once; plans are now assembled from cached steps
    // (plan_step_cache), and nothing reads or writes this table any more.
    // An older version still creates it, empty, if the updater rolls back.
    version: 2,
    name: "drop the unused plan_cache",
    up(db) {
      db.exec("DROP TABLE IF EXISTS plan_cache");
    },
  },
  {
    // The email was also copied into profiles.email, from whatever the browser
    // sent. It is now read from users only (routes/account.ts), so the copies
    // are emptied: less personal data, and no second email that could differ.
    // The column itself stays for now: the previous version, which a rollback
    // brings back, still writes it. Drop it in a later migration
    // (ALTER TABLE profiles DROP COLUMN email) once that version can't return.
    version: 3,
    name: "empty the copied email in profiles",
    up(db) {
      db.exec("UPDATE profiles SET email = '' WHERE email <> ''");
    },
  },
];

/** The structure version this code expects: the last migration's number. */
export const LATEST = MIGRATIONS[MIGRATIONS.length - 1].version;

/**
 * Bring the database up to LATEST. Returns the migrations that ran (none when
 * it was already up to date). A database from newer code (after a rollback)
 * is left alone, with a warning: newer structures only add to older ones.
 */
export function migrate(db: DB, log: (line: string) => void = console.log): Migration[] {
  const current = db.pragma("user_version", { simple: true }) as number;
  if (current > LATEST) {
    console.warn(`The database is at structure version ${current}, newer than this code's ${LATEST}: left as it is.`);
    return [];
  }
  const pending = MIGRATIONS.filter((m) => m.version > current);
  for (const m of pending) {
    db.transaction(() => {
      m.up(db);
      db.pragma(`user_version = ${m.version}`);
    })();
    log(`Database: migration ${m.version} (${m.name}) applied.`);
  }
  return pending;
}
