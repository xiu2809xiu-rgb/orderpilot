import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { SecretBox } from "../../src/two-step/domain/secret-box.js";
import { TwoStepRepository } from "../../src/two-step/two-step.repository.js";
import { UserRepository } from "../../src/users/user.repository.js";
import {
  API,
  call,
  demoSignIn,
  emailForRole,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";
import {
  FIXED_NOW,
  RFC_SEED,
  clearTwoStep,
  enableTwoStep,
} from "../support/two-step.js";

interface Row {
  id: string;
  email: string;
  twoStepOn: boolean | null;
}
interface ListBody {
  data: Row[];
  meta: { total: number; resetAvailable: boolean };
}

/**
 * The users list tells the Users tab what its Reset two-step button needs
 * (#388): whether reset is available here, and whether each person has two-step
 * on. Only a reader who manages users learns who has it on: anyone else gets
 * null, since a list of accounts without a second step is a list of targets.
 */
describe("the users list: two-step on and reset available (#388)", () => {
  let t: TestApp;
  let admin: Browser;
  let onEmail: string;
  let pendingEmail: string;
  let offEmail: string;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    onEmail = await emailForRole("SUPPORT");
    pendingEmail = await emailForRole("WAREHOUSE");
    offEmail = await emailForRole("FINANCE");
  });
  afterAll(async () => {
    for (const email of [onEmail, pendingEmail, offEmail]) {
      await clearTwoStep(t, email);
    }
    await t.close();
  });
  beforeEach(async () => {
    for (const email of [onEmail, pendingEmail, offEmail]) {
      await clearTwoStep(t, email);
    }
    admin = await demoSignIn(t, "SYSTEM_ADMIN");
  });

  const list = async (browser: Browser) => {
    const res = await call(t, browser, "get", `${API}/users?pageSize=100`);
    expect(res.status).toBe(200);
    return res.body as ListBody;
  };
  const rowOf = (body: ListBody, email: string): Row => {
    const row = body.data.find((user) => user.email === email);
    if (!row) throw new Error(`no row for ${email}`);
    return row;
  };
  /** A setup nobody confirmed: the row exists, but two-step is not on. */
  const startPendingSetup = async (email: string) => {
    const user = await t.app.get(UserRepository).findByEmail(email);
    if (!user) throw new Error(`no seeded account ${email}`);
    const sealed = t.app.get(SecretBox).seal(RFC_SEED, user.id);
    await t.app.get(TwoStepRepository).startSetup(user.id, sealed, FIXED_NOW);
  };

  it("says two-step is on only for a confirmed setup, to someone who manages users", async () => {
    await enableTwoStep(t, onEmail);
    await startPendingSetup(pendingEmail);
    const body = await list(admin);
    expect(rowOf(body, onEmail).twoStepOn).toBe(true);
    expect(rowOf(body, pendingEmail).twoStepOn).toBe(false);
    expect(rowOf(body, offEmail).twoStepOn).toBe(false);
    // Every row says on or off: none is left unknown for a manager.
    expect(body.data.every((row) => typeof row.twoStepOn === "boolean")).toBe(
      true,
    );
  });

  it("says reset is available outside production", async () => {
    expect((await list(admin)).meta.resetAvailable).toBe(true);
  });

  it("says two-step is off once an administrator has reset it", async () => {
    const { userId } = await enableTwoStep(t, onEmail);
    expect(rowOf(await list(admin), onEmail).twoStepOn).toBe(true);
    const reset = await call(
      t,
      admin,
      "post",
      `${API}/users/${userId}/two-step/reset`,
      { csrf: true },
    );
    expect(reset.status).toBe(200);
    expect(rowOf(await list(admin), onEmail).twoStepOn).toBe(false);
  });

  it("gives null for every row to a reader who may read users but not manage them", async () => {
    await enableTwoStep(t, onEmail);
    const database = t.app.get(Database).client;
    // The approver stays after the role cut (ADR 0058) and holds neither right by default.
    await database.rolePermission.create({
      data: { role: "APPROVER", permission: "users.read" },
    });
    try {
      const reader = await demoSignIn(t, "APPROVER");
      const body = await list(reader);
      expect(body.data.length).toBeGreaterThan(0);
      expect(body.data.every((row) => row.twoStepOn === null)).toBe(true);
      expect(rowOf(body, onEmail).twoStepOn).toBeNull();
    } finally {
      await database.rolePermission.deleteMany({
        where: { role: "APPROVER", permission: "users.read" },
      });
    }
  });
});
