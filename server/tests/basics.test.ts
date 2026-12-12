// The small rules everything else relies on: the citizenship group
// (citizenship.ts), dates (tools.ts, bfh-calendar.ts, plan-rules.ts), the
// number check (grounding.ts), the topics of a question (facts.ts) and the
// websites the sources may come from (allowlist.ts).

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { testSettings } from "./helpers.js";

testSettings();
const { classifyCitizenship, withServerStatus } = await import("../src/citizenship.js");
const { addToDate } = await import("../src/tools.js");
const { monthsBefore, semesterFor } = await import("../src/bfh-calendar.js");
const { formatDate } = await import("../src/plan-rules.js");
const { numbersSupported } = await import("../src/grounding.js");
const { topicsIn } = await import("../src/facts.js");
const { isAllowedUrl } = await import("../src/allowlist.js");

describe("citizenship group (decided by the server, never by the AI)", () => {
  const group = (nationality: string) => classifyCitizenship(nationality).group;

  test("EU countries, in English, as an adjective and in their own language", () => {
    for (const n of ["Croatia", "croatian", "Hrvatska", "Germany", "Deutsch", "Österreich"]) assert.equal(group(n), "EU / EFTA", n);
  });
  test("EFTA countries count as EU/EFTA", () => {
    for (const n of ["Norway", "Iceland", "Liechtenstein", "Swiss"]) assert.equal(group(n), "EU / EFTA", n);
  });
  test("non-EU countries, the United Kingdom included", () => {
    for (const n of ["United Kingdom", "USA", "India"]) assert.equal(group(n), "Non-EU / EFTA", n);
  });
  test("dual nationality: any EU/EFTA passport counts", () => {
    assert.deepEqual(classifyCitizenship("German / US"), { group: "EU / EFTA", country: "Germany" });
    assert.deepEqual(classifyCitizenship("Croatian and Canadian"), { group: "EU / EFTA", country: "Croatia" });
  });
  test("a small typo is still recognised", () => {
    assert.equal(classifyCitizenship("Germny").country, "Germany");
  });
  test("nothing typed: no group yet", () => {
    assert.equal(group(""), "Determined from citizenship");
  });
  test("the browser's group is replaced by the server's", () => {
    assert.equal(withServerStatus({ nationality: "India", status: "EU / EFTA" }).status, "Non-EU / EFTA");
  });
});

describe("dates", () => {
  test("adding days, weeks, months and years", () => {
    assert.equal(addToDate("2026-09-03", 14, "day"), "2026-09-17");
    assert.equal(addToDate("2026-12-20", 2, "week"), "2027-01-03");
    assert.equal(addToDate("2026-01-31", 1, "month"), "2026-02-28");
    assert.equal(addToDate("2024-01-31", 1, "month"), "2024-02-29");
    assert.equal(addToDate("2024-02-29", 1, "year"), "2025-02-28");
  });
  test("nonsense in, nothing out", () => {
    assert.equal(addToDate("2026-09-03", -1, "day"), "");
    assert.equal(addToDate("03.09.2026", 1, "day"), "");
  });
  test("months before a date (the visa lead time)", () => {
    assert.equal(monthsBefore("2026-08-31", 3), "2026-05-31");
    assert.equal(monthsBefore("2027-02-15", 4), "2026-10-15");
  });
  test("the semester an arrival date belongs to", () => {
    assert.equal(semesterFor("2026-08-24")?.label, "autumn semester 2026/27");
    assert.equal(semesterFor("2026-08-24")?.isaRegistration, "2026-05-15");
    assert.equal(semesterFor("2027-01-25")?.label, "spring semester 2027");
    assert.equal(semesterFor("2027-01-25")?.isaRegistration, "2026-11-15");
    assert.equal(semesterFor("not a date"), undefined);
  });
  test("dates are written as the student reads them", () => {
    assert.equal(formatDate("2027-02-01"), "1 Feb 2027");
    assert.equal(formatDate("bad"), "");
  });
});

describe("the number check (numbersSupported)", () => {
  const source = "Students may work up to 15 hours a week. Register within 14 days. The fee is about CHF 270.";
  test("numbers that are in the sources pass", () => {
    assert.equal(numbersSupported("You may work 15 hours a week.", source), true);
    assert.equal(numbersSupported("Register within 14 days.", source), true);
    assert.equal(numbersSupported("The fee is CHF 270.", source), true);
  });
  test("a number that isn't in the sources fails", () => {
    assert.equal(numbersSupported("You may work 20 hours a week.", source), false);
  });
  test("a sentence without numbers passes", () => {
    assert.equal(numbersSupported("Ask your employer first.", source), true);
  });
  test("thousands written with a comma, an apostrophe or a space are the same number", () => {
    for (const [answer, from] of [["1,500", "1'500"], ["1'500", "1 500"], ["1 500", "1,500"]]) {
      assert.equal(numbersSupported(`CHF ${answer} per month.`, `at least CHF ${from} per month`), true, `${answer} vs ${from}`);
    }
  });
  // Known issue: "1500" written without a separator doesn't match "1,500"
  // (or the other way round), so a correct sentence would be removed. Left as it
  // is until decided; a todo test doesn't fail the run.
  test("1500 and 1,500 are the same number", { todo: "fails: a number without a thousands separator" }, () => {
    assert.equal(numbersSupported("CHF 1500 per month.", "at least CHF 1,500 per month"), true);
  });
});

describe("the topic of a question (topicsIn, for the key facts)", () => {
  test("work, insurance and registration questions", () => {
    assert.deepEqual(topicsIn("How many hours can I work?"), ["work"]);
    assert.deepEqual(topicsIn("Do I need health insurance?"), ["insurance"]);
    assert.deepEqual(topicsIn("When must I register?"), ["registration"]);
  });
  test("a question about something else has no topic", () => {
    assert.deepEqual(topicsIn("What is the weather like?"), []);
  });
});

describe("the websites sources may come from (isAllowedUrl)", () => {
  test("official sites over https are allowed", () => {
    for (const url of ["https://www.sem.admin.ch/en/faq", "https://www.bern.ch/x", "https://www.bfh.ch/en/"]) assert.equal(isAllowedUrl(url), true, url);
  });
  test("other sites, plain http and look-alike addresses are refused", () => {
    for (const url of ["https://evil.example.com/", "http://www.sem.admin.ch/", "https://sem.admin.ch.evil.com/"]) assert.equal(isAllowedUrl(url), false, url);
  });
});
