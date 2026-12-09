// A status file for the scripts that run the live copy on a laptop (deploy/).
//
// The updater restarts the backend with a new version only once nobody has
// used the app for a while. It reads that from this file rather than from an
// HTTP route: behind Tailscale Funnel every visitor arrives from 127.0.0.1, so
// a "local only" route couldn't tell the team's scripts from a visitor. The
// file is only readable on this machine.
//
// Off unless LIVE_STATUS_FILE is set (deploy/config.sh sets it).

import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";
import { idleFor } from "./llm.js";

const FILE = process.env.LIVE_STATUS_FILE ?? "";
const EVERY_MS = 10_000;

// The last API request from someone past the gate. idleFor() only counts model
// calls; this also counts someone filling in the questionnaire or reading a plan.
let lastRequestAt = Date.now();

/** Express middleware (after the gate): notes that someone is using the app. */
export function noteRequest(req: Request, _res: Response, next: NextFunction) {
  if (req.path.startsWith("/api/") && req.path !== "/api/health") lastRequestAt = Date.now();
  next();
}

let warned = false;

function write(extra: () => Record<string, unknown>) {
  const status = {
    idleMs: Math.min(idleFor(), Date.now() - lastRequestAt),
    ...extra(),
    pid: process.pid,
    writtenAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(status));
    fs.renameSync(`${FILE}.tmp`, FILE);
  } catch (err) {
    if (!warned) console.warn(`Could not write ${FILE}: ${(err as Error).message}`);
    warned = true;
  }
}

/** Writes the status file every few seconds, if LIVE_STATUS_FILE is set. */
export function startLiveStatus(extra: () => Record<string, unknown> = () => ({})) {
  if (!FILE) return;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  write(extra);
  setInterval(() => write(extra), EVERY_MS).unref();
}
