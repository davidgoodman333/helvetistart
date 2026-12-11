// The password gate in front of the routes (site_gate.ts), with a password and
// a tester code: the team gets everything, a tester only the test version and
// never the team's tools (routes/admin.ts) or someone else's data.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, describe, test } from "node:test";
import { client, startApp, testSettings } from "./helpers.js";

const dir = testSettings({ HELVETISTART_SITE_PASSWORD: "test-team-password" });
fs.writeFileSync(path.join(dir, "tester_codes.txt"), "TESTCODE-W\n");
const app = await startApp();
after(() => app.close());

const enter = (call: ReturnType<typeof client>, password: string) =>
  call("POST", "/__gate", new URLSearchParams({ password, next: "/" }));

describe("without the password", () => {
  test("the API answers 401 and pages show the password page", async () => {
    const call = client(app.base);
    const api = await call("GET", "/api/session");
    assert.equal(api.status, 401);
    assert.equal(api.body.code, "site_locked");
    const page = await call("GET", "/");
    assert.equal(page.status, 401);
    assert.match(page.body, /Enter the password or your tester code/);
  });

  test("a wrong password is refused", async () => {
    assert.equal((await enter(client(app.base), "not-the-password")).status, 401);
  });
});

describe("the team", () => {
  const call = client(app.base);

  test("the right password opens the site, the team's tools included", async () => {
    assert.equal((await enter(call, "test-team-password")).status, 303);
    const session = await call("GET", "/api/session");
    assert.equal(session.body.gate, true);
    assert.equal(session.body.developer, true);
    assert.equal((await call("GET", "/api/kb/facts")).status, 200);
    assert.equal((await call("GET", "/api/kb/changes")).status, 200);
  });
});

describe("a tester", () => {
  const call = client(app.base);
  let testerUser = 0;

  test("the code gives the first participant number", async () => {
    assert.equal((await enter(call, "testcode-w")).status, 303);
    const session = await call("GET", "/api/session");
    assert.equal(session.body.developer, false);
    assert.equal(session.body.tester.id, "T01");
    assert.equal(session.body.tester.group, "W");
  });

  test("the team's tools are closed to them", async () => {
    for (const [method, url] of [
      ["POST", "/api/ingest"],
      ["GET", "/api/kb/facts"],
      ["GET", "/api/kb/changes"],
      ["GET", "/api/tester/responses.csv"],
      ["GET", "/api/tester/summary"],
    ]) {
      const res = await call(method, url, method === "POST" ? {} : undefined);
      assert.equal(res.status, 403, `${method} ${url}`);
      assert.equal(res.body.code, "not_in_test");
    }
  });

  test("the app's routes are open, with their own anonymous account", async () => {
    assert.equal((await call("GET", "/api/transparency")).status, 200);
    const login = await call("POST", "/api/login", {});
    assert.equal(login.status, 200);
    assert.equal(login.body.user.email, "t01@user-test.helvetistart");
    testerUser = login.body.user.id;
    assert.equal((await call("GET", `/api/profile/${testerUser}`)).status, 200);
  });

  test("someone else's data is closed to them", async () => {
    const res = await call("GET", `/api/profile/${testerUser + 1}`);
    assert.equal(res.status, 403);
    assert.equal(res.body.code, "not_yours");
  });
});
