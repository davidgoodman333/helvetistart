// The rules that decide each student's plan (src/plan-rules.ts), without the
// AI: the benchmark's students (scripts/plan-scenarios.ts) get exactly the
// steps and official forms their expectations require, and the rules the
// README and docs/AI-WORKFLOW.md promise hold.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { testSettings } from "./helpers.js";

testSettings();
const { planSteps } = await import("../src/plan-rules.js");
const { classifyCitizenship } = await import("../src/citizenship.js");
const { audienceFor } = await import("../src/knowledge.js");
const { base, nonEu, SCENARIOS } = await import("../scripts/plan-scenarios.js");

// A fixed "today", so the deadlines and warnings don't depend on when the tests run.
const TODAY = new Date("2026-06-01T12:00:00Z");
const plan = (profile: Record<string, string>) => {
  const audience = audienceFor(classifyCitizenship(profile.nationality).group);
  assert.ok(audience, `no citizenship group for "${profile.nationality}"`);
  return planSteps(profile, audience, TODAY);
};
const ids = (profile: Record<string, string>) => plan(profile).map((step) => step.id);
const step = (profile: Record<string, string>, id: string) => plan(profile).find((s) => s.id === id);

describe("the benchmark's students (scripts/plan-scenarios.ts)", () => {
  for (const scenario of SCENARIOS.filter((s) => !s.unsupported)) {
    test(scenario.name, () => {
      const steps = plan(scenario.profile);
      const stepIds = new Set(steps.map((s) => s.id));
      const forms = new Set(steps.map((s) => s.formId).filter(Boolean));
      for (const form of scenario.forms ?? []) assert.ok(forms.has(form), `form ${form} is missing`);
      for (const form of scenario.noForms ?? []) assert.ok(!forms.has(form), `form ${form} shouldn't be there`);
      for (const topic of scenario.topics ?? []) assert.ok(stepIds.has(topic), `step ${topic} is missing`);
      for (const topic of scenario.noTopics ?? []) assert.ok(!stepIds.has(topic), `step ${topic} shouldn't be there`);
    });
  }
});

describe("the rules the docs promise", () => {
  test("a student who works gets Swiss health insurance, not the exemption", () => {
    assert.match(step({ ...base, plansToWork: "Yes" }, "insurance")!.title, /^Take out Swiss health insurance/);
    assert.match(step(base, "insurance")!.title, /exemption/);
  });

  test("a non-EU student can't use the EHIC for the exemption", () => {
    const insurance = step({ ...nonEu, healthCoverage: "European Health Insurance Card (EHIC)" }, "insurance");
    assert.doesNotMatch(insurance!.title, /exemption/);
  });

  test("a non-EU student applies for the visa before registering in Bern; an EU student needs no visa", () => {
    const order = ids(nonEu);
    assert.ok(order.includes("permit"));
    assert.ok(order.indexOf("permit") < order.indexOf("registration"));
    assert.ok(!ids(base).includes("permit"));
  });

  test("a non-EU student arriving in less than 3 months is warned about the visa", () => {
    assert.match(step({ ...nonEu, arrival: "2026-06-22" }, "permit")!.alert ?? "", /less than 3 months/);
    assert.equal(step({ ...nonEu, arrival: "2027-02-15" }, "permit")!.alert, undefined);
  });

  test("staying longer than a year: renew the permit instead of deregistering", () => {
    const long = ids({ ...base, degree: "Bachelor’s degree", stayLength: "Longer than a year" });
    assert.ok(long.includes("permit-renewal"));
    assert.ok(!long.includes("departure"));
  });

  test("only incoming exchange and double-degree students get BFH's own steps", () => {
    const bfhSteps = (profile: Record<string, string>) => plan(profile).filter((s) => s.section === "bfh").length;
    assert.ok(bfhSteps(base) > 0);
    assert.ok(bfhSteps({ ...base, degree: "Double degree" }) > 0);
    assert.equal(bfhSteps({ ...base, degree: "Bachelor’s degree", stayLength: "Longer than a year" }), 0);
  });

  test("housing already arranged: no housing step", () => {
    assert.ok(ids(base).includes("housing"));
    assert.ok(!ids({ ...base, housingStatus: "Already arranged" }).includes("housing"));
  });

  test("every step has a title, a phase and a reason", () => {
    for (const s of [...plan(base), ...plan(nonEu)]) {
      assert.ok(s.title && s.phase && s.reason, `step ${s.id} is incomplete`);
    }
  });
});
