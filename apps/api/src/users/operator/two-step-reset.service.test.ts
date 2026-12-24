import { describe, expect, it, vi } from "vitest";
import type { AuditService } from "../../audit/audit.service.js";
import type { Database } from "../../database/database.js";
import type { AccountNoticeRepository } from "../../modules/governance/account-notice.repository.js";
import type { RefreshTokenRepository } from "../../sessions/refresh-token.repository.js";
import type { TwoStepRepository } from "../../two-step/two-step.repository.js";
import type { UserRepository } from "../user.repository.js";
import { TwoStepOperatorReset } from "./two-step-reset.service.js";

const USER_ID = "00000000-0000-7000-8000-0000000000c1";
const EMAIL = "person@example.test";

/** Fakes for everything the script touches, so a test can say what was not. */
function build(status: "ACTIVE" | "PENDING" | null) {
  const users = {
    findByEmail: vi.fn().mockResolvedValue({ id: USER_ID }),
  };
  const twoStep = {
    lockForUse: vi.fn().mockResolvedValue(status === null ? null : { status }),
    deleteForUser: vi.fn().mockResolvedValue(undefined),
  };
  const tokens = { revokeAllForUser: vi.fn().mockResolvedValue(2) };
  const audit = { record: vi.fn().mockResolvedValue({}) };
  const notices = {
    recordTwoStepReset: vi.fn(),
    recordTwoStepResetByOperator: vi.fn().mockResolvedValue(undefined),
  };
  // A real transaction rolls back on a throw; this one only records the
  // outcome, so a test can see that the work threw inside it.
  const outcome: { threw: boolean } = { threw: false };
  const database = {
    transaction: vi.fn(async (work: () => Promise<unknown>) => {
      try {
        return await work();
      } catch (error) {
        outcome.threw = true;
        throw error;
      }
    }),
  };
  const script = new TwoStepOperatorReset(
    users as unknown as UserRepository,
    twoStep as unknown as TwoStepRepository,
    tokens as unknown as RefreshTokenRepository,
    audit as unknown as AuditService,
    database as unknown as Database,
    notices as unknown as AccountNoticeRepository,
  );
  return { script, users, twoStep, tokens, audit, notices, database, outcome };
}

describe("the operator script's notice (#649)", () => {
  it("tells the person an operator did it when an active two-step is turned off", async () => {
    const t = build("ACTIVE");
    const result = await t.script.run(EMAIL);
    expect(result).toMatchObject({ found: "active", sessionsEnded: 2 });
    expect(
      t.notices.recordTwoStepResetByOperator,
    ).toHaveBeenCalledExactlyOnceWith(USER_ID);
    // The script has no role, so the role-keyed notice is never written.
    expect(t.notices.recordTwoStepReset).not.toHaveBeenCalled();
  });

  it("writes the notice inside the transaction, so a failure there undoes the reset", async () => {
    const t = build("ACTIVE");
    t.notices.recordTwoStepResetByOperator.mockRejectedValue(
      new Error("The notice store is down"),
    );
    await expect(t.script.run(EMAIL)).rejects.toThrow("The notice store");
    expect(t.database.transaction).toHaveBeenCalledOnce();
    // The delete and the audit row were attempted in the same unit of work,
    // which threw, so the real transaction keeps none of them.
    expect(t.twoStep.deleteForUser).toHaveBeenCalled();
    expect(t.outcome.threw).toBe(true);
  });

  it("writes no notice for a pending setup", async () => {
    const t = build("PENDING");
    const result = await t.script.run(EMAIL);
    expect(result).toMatchObject({ found: "pending", sessionsEnded: 0 });
    expect(t.twoStep.deleteForUser).toHaveBeenCalledOnce();
    expect(t.notices.recordTwoStepResetByOperator).not.toHaveBeenCalled();
    expect(t.notices.recordTwoStepReset).not.toHaveBeenCalled();
  });

  it("writes no notice when there is no two-step", async () => {
    const t = build(null);
    const result = await t.script.run(EMAIL);
    expect(result).toMatchObject({ found: "none" });
    expect(t.notices.recordTwoStepResetByOperator).not.toHaveBeenCalled();
  });

  it("writes no notice for an email no account has", async () => {
    const t = build("ACTIVE");
    t.users.findByEmail.mockResolvedValue(null);
    const result = await t.script.run(EMAIL);
    expect(result.outcome).toBe("unknown-email");
    expect(t.notices.recordTwoStepResetByOperator).not.toHaveBeenCalled();
  });
});
