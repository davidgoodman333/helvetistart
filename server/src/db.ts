import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { migrate } from "./migrations.js";

// Resolve a stable path to /server/data regardless of where we run from.
// HELVETISTART_DB points somewhere else (the tests use a throwaway database).
const dirname = path.dirname(fileURLToPath(import.meta.url));
const dbFile = process.env.HELVETISTART_DB || path.join(dirname, "..", "data", "app.db");
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
/** The folder of the database file (server/data/), for the files kept next to it. */
export const dataDir = path.dirname(dbFile);

export const db = new Database(dbFile);
db.pragma("journal_mode = WAL"); // better concurrent read/write behaviour
db.pragma("foreign_keys = ON"); // enforce relationships between tables

// Every table is defined in migrations.ts, the one place the structure changes.
// Running them never wipes data: each adds only what the database is missing.
migrate(db);
