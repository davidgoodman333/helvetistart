// Shared by the tests: a backend of their own, on a throwaway database.
//
// Call testSettings() before the app is loaded (the modules read their settings
// when they load), then startApp(). Each test file runs in its own process, so
// each one gets its own settings and database.

import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

/**
 * A throwaway database and no AI: nothing listens on OLLAMA_URL, so the model
 * counts as not running and no test can start an ingest or a model call.
 * No password gate unless `extra` sets one.
 */
export function testSettings(extra: Record<string, string> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "helvetistart-test-"));
  process.once("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
  Object.assign(process.env, {
    HELVETISTART_DB: path.join(dir, "test.db"),
    HELVETISTART_SITE_PASSWORD: "",
    HELVETISTART_TESTER_CODES_FILE: path.join(dir, "tester_codes.txt"),
    OLLAMA_URL: "http://127.0.0.1:9",
    BFH_API_KEY: "",
    PLAN_PREWARM: "false",
    SOURCE_REFRESH_HOURS: "0",
    LIVE_STATUS_FILE: "",
    ...extra,
  });
  return dir;
}

/** Starts the app (src/app.ts) on a free port. */
export async function startApp() {
  const { app } = await import("../src/app.js");
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

export type Reply = { status: number; body: any; headers: Headers };

/** A browser stand-in: sends JSON (or a form) and keeps the cookies it gets. */
export function client(base: string) {
  const cookies = new Map<string, string>();
  return async function call(method: string, url: string, body?: unknown): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (cookies.size) headers.Cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    let payload: string | Buffer | undefined;
    if (body instanceof URLSearchParams) {
      payload = body.toString();
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    } else if (Buffer.isBuffer(body)) {
      payload = body;
      headers["Content-Type"] = "text/plain";
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(base + url, { method, headers, body: payload, redirect: "manual" });
    for (const cookie of res.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const at = pair.indexOf("=");
      const value = pair.slice(at + 1);
      if (value) cookies.set(pair.slice(0, at), value);
      else cookies.delete(pair.slice(0, at));
    }
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // not JSON (a page, a CSV, a plain-text summary): keep the text
    }
    return { status: res.status, body: parsed, headers: res.headers };
  };
}
