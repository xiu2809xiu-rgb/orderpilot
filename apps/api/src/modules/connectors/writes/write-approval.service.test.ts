import { describe, expect, it } from "vitest";
import type { AuditService } from "../../../audit/audit.service.js";
import { DomainError } from "../../../common/domain-error.js";
import type { Database } from "../../../database/database.js";
import type { SystemConnector } from "../domain/system-connector.js";
import { FakeClock } from "../testing/fake-runtime.contract.js";
import type { WriteCommand } from "./domain/write-command.js";
import { customer } from "./domain/write-fixtures.js";
import { previewHashOf } from "./domain/write-preview.js";
import type { WriteApprovalRepository } from "./write-approval.repository.js";
import { WriteApprovalService } from "./write-approval.service.js";
import { WriteRefusals } from "./write-refusals.js";
import type { WriteActor } from "./write-types.js";

const proposer: WriteActor = {
  id: "0195a1c0-0000-7000-8000-000000000001",
  role: "PRODUCT_MANAGER",
};
const info = { ip: "127.0.0.1", traceId: "trace-1" };

/** The service with nothing real behind it. The database tests hold the rest. */
function rig(over: { inTransaction?: boolean; writable?: boolean } = {}) {
  const events: { action: string; changes?: unknown }[] = [];
  const stored: { command: WriteCommand }[] = [];
  let asked = 0;
  const audit = {
    record: (event: { action: string; changes?: unknown }) => {
      events.push(event);
      return Promise.resolve(null);
    },
  } as unknown as AuditService;
  const database = {
    inTransaction: over.inTransaction ?? false,
    transaction: <T>(work: () => Promise<T>) => work(),
  } as unknown as Database;
  const connector = {
    id: "business-central",
    label: "Mock Business Central (Synthetic demo data)",
    writable: over.writable ?? true,
  } as unknown as SystemConnector;
  const approvals = {
    insert: (row: { command: WriteCommand }) => {
      stored.push(row);
      return Promise.resolve({ id: "approval-1" });
    },
    findById: () => Promise.resolve(null),
  } as unknown as WriteApprovalRepository;
  const service = new WriteApprovalService(
    connector,
    approvals,
    new WriteRefusals(audit, database),
    audit,
    database,
    new FakeClock(),
    { approvalMinutes: 60 },
  );
  const allow = (): Promise<void> => {
    asked += 1;
    return Promise.resolve();
  };
  return { service, events, stored, allow, asked: () => asked };
}

describe("a proposal", () => {
  it("is refused with its path when the command holds a bank field, and nothing is stored", async () => {
    const { service, stored, events, allow } = rig();
    // A type lets an extra key through when it comes from a variable.
    const command = { ...customer, iban: "XX00 0000 0000" };
    const refusal = service.propose(command, proposer, info, allow);
    await expect(refusal).rejects.toBeInstanceOf(DomainError);
    await expect(refusal).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await refusal.catch((error: unknown) => {
      expect(JSON.stringify(error)).not.toContain("XX00");
    });
    expect(stored).toEqual([]);
    expect(events).toEqual([]);
    await service.propose(customer, proposer, info, allow);
    expect(stored).toHaveLength(1);
  });

  it("names the step and the hash on its refusal when the connector takes no writes", async () => {
    const { service, events, allow } = rig({ writable: false });
    await expect(
      service.propose(customer, proposer, info, allow),
    ).rejects.toMatchObject({
      details: [{ path: "reason", message: "write-unsupported" }],
    });
    expect(events).toMatchObject([
      {
        action: "connector.write.refused",
        changes: {
          reason: "write-unsupported",
          step: "propose",
          previewHash: previewHashOf("business-central", customer),
        },
      },
    ]);
  });

  it("names the step and the hash when the consumer's permission check refuses it", async () => {
    const { service, events } = rig();
    const no = new Error("not you");
    await expect(
      service.propose(customer, proposer, info, () => Promise.reject(no)),
    ).rejects.toBe(no);
    expect(events).toMatchObject([
      {
        action: "connector.write.refused",
        changes: {
          reason: "not-permitted",
          step: "propose",
          previewHash: previewHashOf("business-central", customer),
        },
      },
    ]);
  });
});

describe("a step inside a caller's transaction", () => {
  it("does not start: a refusal in it would be undone with the caller's work", async () => {
    const { service, events, stored, allow, asked } = rig({
      inTransaction: true,
    });
    const steps = [
      service.propose(customer, proposer, info, allow),
      service.approve("approval-1", proposer, info, allow),
      service.reject("approval-1", proposer, info, allow),
    ];
    for (const step of steps) {
      await expect(step).rejects.toThrow("inside a transaction");
    }
    expect(asked()).toBe(0);
    expect(events).toEqual([]);
    expect(stored).toEqual([]);
  });
});
