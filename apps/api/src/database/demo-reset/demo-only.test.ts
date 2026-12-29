import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS } from "../../auth/demo-accounts.js";
import { APP_ENVS } from "../../config/env.schema.js";
import { refusalOfDatabase, refusalOfSettings } from "./demo-only.js";

const demo = {
  appEnv: "demo",
  demoMode: true,
  dataOrigin: "synthetic",
} as const;
const own = DEMO_ACCOUNTS.map((account) => account.email);

describe("which settings are the demo's (#731)", () => {
  it("lets the demo through", () => {
    expect(refusalOfSettings(demo)).toBeNull();
  });

  it.each(APP_ENVS.filter((name) => name !== "demo"))(
    "refuses APP_ENV %s, whatever else is set",
    (appEnv) => {
      expect(refusalOfSettings({ ...demo, appEnv })).toBe(
        `APP_ENV is "${appEnv}". Only the demo is ever reset.`,
      );
    },
  );

  it("refuses a server whose demo mode is off", () => {
    expect(refusalOfSettings({ ...demo, demoMode: false })).toContain(
      "DEMO_MODE is off",
    );
  });

  it("refuses a server that says its data is real", () => {
    expect(refusalOfSettings({ ...demo, dataOrigin: "real" })).toContain(
      'DATA_ORIGIN is "real"',
    );
  });
});

describe("which database is the demo's (#731)", () => {
  it("lets through one that the seed started, with the demo's own accounts", () => {
    expect(refusalOfDatabase({ seeded: true, accountEmails: own })).toBeNull();
  });

  it("refuses one that the seed did not start", () => {
    expect(refusalOfDatabase({ seeded: false, accountEmails: own })).toContain(
      "The seed did not start this database",
    );
  });

  it("refuses one that holds an account of somebody else, and does not say whose", () => {
    const one = refusalOfDatabase({
      seeded: true,
      accountEmails: [...own, "a.person@example.com"],
    });
    expect(one).toContain("1 account is not the demo's own");
    expect(one).not.toContain("a.person");
    expect(
      refusalOfDatabase({
        seeded: true,
        accountEmails: ["a.person@example.com", "another@example.com"],
      }),
    ).toContain("2 accounts are not the demo's own");
  });
});
