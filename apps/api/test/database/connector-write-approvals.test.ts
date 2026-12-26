import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { DomainError } from "../../src/common/domain-error.js";
import { Database } from "../../src/database/database.js";
import { ConnectorError } from "../../src/modules/connectors/domain/system-connector.js";
import { WriteFailure } from "../../src/modules/connectors/domain/writable-connector.js";
import { previewHashOf } from "../../src/modules/connectors/writes/domain/write-preview.js";
import { ConnectorWriteService } from "../../src/modules/connectors/writes/connector-write.service.js";
import { WriteApprovalRepository } from "../../src/modules/connectors/writes/write-approval.repository.js";
import { WriteApprovalService } from "../../src/modules/connectors/writes/write-approval.service.js";
import type { WriteCommand } from "../../src/modules/connectors/writes/domain/write-command.js";
import type { WriteActor } from "../../src/modules/connectors/writes/write-types.js";
import { resetTestData } from "../support/reset.js";
import {
  FakeWritableConnector,
  allow,
  createWritesContext,
  customerCommand,
  info,
  person,
  type WritesContext,
} from "../support/connector-writes-harness.js";

let t: WritesContext;
let fake: FakeWritableConnector;
let approvals: WriteApprovalService;
let writes: ConnectorWriteService;
let repository: WriteApprovalRepository;

beforeAll(async () => {
  await resetTestData({ seed: false });
  fake = new FakeWritableConnector();
  t = await createWritesContext(fake);
  approvals = t.app.get(WriteApprovalService);
  writes = t.app.get(ConnectorWriteService);
  repository = t.app.get(WriteApprovalRepository);
});
afterAll(async () => {
  await t.close();
  await resetTestData();
});
beforeEach(() => {
  fake.grants.length = 0;
  fake.during = () => Promise.resolve();
  fake.answer = () =>
    Promise.resolve({
      reference: { kind: "customer", number: "C-0065" },
      steps: 1,
    });
});

const eventsOf = async (entityId: string) =>
  (
    await t.prisma.client.auditEvent.findMany({
      where: { entityId },
      orderBy: { sequence: "asc" },
    })
  ).map((e) => ({
    action: e.action,
    changes: e.changes as Record<string, unknown> | null,
  }));

/** A proposal by one person, approved by another. */
async function approved(command: WriteCommand = customerCommand) {
  const proposer = person("PRODUCT_MANAGER");
  const approver = person("APPROVER");
  const proposal = await approvals.propose(command, proposer, info(), allow);
  await approvals.approve(proposal.id, approver, info(), allow);
  return { proposer, approver, proposal };
}

async function refusalOf(work: Promise<unknown>): Promise<DomainError> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected a refusal");
}

const reasonOf = (error: DomainError): string | undefined =>
  error.details?.[0]?.message;

describe("a write is proposed, approved by a second person and claimed once", () => {
  it("an approval is proposed, approved by a second person and claimed once", async () => {
    const { proposal, approver } = await approved();
    expect(proposal.preview.operation).toBe("customer.create");
    expect(proposal.preview.target).toContain("Mock Business Central");
    const report = await writes.execute(
      proposal.id,
      customerCommand,
      approver,
      info(),
      allow,
    );
    expect(report).toEqual({ outcome: "done", reference: "C-0065", steps: 1 });
    expect(fake.grants).toHaveLength(1);
    const again = await refusalOf(
      writes.execute(proposal.id, customerCommand, approver, info(), allow),
    );
    expect(reasonOf(again)).toBe("already-used");
    expect(fake.grants).toHaveLength(1);
  });

  it("two claims at the same moment give one grant", async () => {
    const { proposal, approver } = await approved();
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        writes.execute(proposal.id, customerCommand, approver, info(), allow),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(fake.grants).toHaveLength(1);
    for (const r of results.filter((x) => x.status === "rejected")) {
      expect(reasonOf(r.reason as DomainError)).toBe("already-used");
    }
  });

  it("attempt and outcome are two events and the outcome is on the record", async () => {
    const { proposal, approver } = await approved();
    await writes.execute(proposal.id, customerCommand, approver, info(), allow);
    const actions = (await eventsOf(proposal.id)).map((e) => e.action);
    expect(actions).toEqual([
      "connector.write.proposed",
      "connector.write.approved",
      "connector.write.attempted",
      "connector.write.done",
    ]);
    const row = await repository.findById(proposal.id);
    expect(row).toMatchObject({ outcome: "done", reference: "C-0065" });
    expect(row?.consumedAt).not.toBeNull();
  });

  it("commits the attempt before the call, so a process that dies in the call leaves the attempt on the trail", async () => {
    const { proposal, approver } = await approved();
    const seen: string[] = [];
    fake.during = async () => {
      // Only the first call counts: a second one would see the attempt committed by the first.
      if (seen.length > 0) return;
      seen.push(...(await eventsOf(proposal.id)).map((e) => e.action));
      seen.push(
        `consumed:${String((await repository.findById(proposal.id))?.consumedAt !== null)}`,
      );
    };
    await writes.execute(proposal.id, customerCommand, approver, info(), allow);
    expect(seen).toContain("connector.write.attempted");
    expect(seen).toContain("consumed:true");
    expect(seen).not.toContain("connector.write.done");
  });
});

describe("what refuses an approval", () => {
  it("the proposer cannot approve, and the refusal is audited", async () => {
    const proposer = person("APPROVER");
    const proposal = await approvals.propose(
      customerCommand,
      proposer,
      info(),
      allow,
    );
    const error = await refusalOf(
      approvals.approve(proposal.id, proposer, info(), allow),
    );
    expect(reasonOf(error)).toBe("self-approval");
    const refused = (await eventsOf(proposal.id)).filter(
      (e) => e.action === "connector.write.refused",
    );
    expect(refused).toHaveLength(1);
    expect(refused[0]?.changes).toMatchObject({ reason: "self-approval" });
    // A second person with the same role may.
    await approvals.approve(proposal.id, person("APPROVER"), info(), allow);
  });

  it("a rejected approval cannot be claimed", async () => {
    const proposal = await approvals.propose(
      customerCommand,
      person("PRODUCT_MANAGER"),
      info(),
      allow,
    );
    await approvals.reject(proposal.id, person("APPROVER"), info(), allow);
    const error = await refusalOf(
      writes.execute(
        proposal.id,
        customerCommand,
        person("SUPPORT"),
        info(),
        allow,
      ),
    );
    expect(reasonOf(error)).toBe("not-approved");
    expect(fake.grants).toHaveLength(0);
  });

  it("an approval that was never approved, or was decided already, is refused", async () => {
    const proposal = await approvals.propose(
      customerCommand,
      person("PRODUCT_MANAGER"),
      info(),
      allow,
    );
    expect(
      reasonOf(
        await refusalOf(
          writes.execute(
            proposal.id,
            customerCommand,
            person("SUPPORT"),
            info(),
            allow,
          ),
        ),
      ),
    ).toBe("not-approved");
    await approvals.approve(proposal.id, person("APPROVER"), info(), allow);
    const twice = await refusalOf(
      approvals.reject(proposal.id, person("APPROVER"), info(), allow),
    );
    expect(reasonOf(twice)).toBe("already-decided");
  });

  it("an unknown id, another connector's approval, an expired approval and a changed command are each refused with their own reason", async () => {
    const stranger = person("SUPPORT");
    const unknown = await refusalOf(
      writes.execute(
        "0195c8a0-0000-7000-8000-000000000000",
        customerCommand,
        stranger,
        info(),
        allow,
      ),
    );
    expect(unknown.code).toBe("NOT_FOUND");

    const other = await repository.insert({
      connectorKey: "another-connector",
      operation: customerCommand.operation,
      previewHash: previewHashOf("another-connector", customerCommand),
      command: customerCommand,
      requestedByUserId: person("SUPPORT").id,
      expiresAt: new Date(Date.now() + 60_000),
      traceId: "t",
    });
    await t.prisma.client.connectorWriteApproval.update({
      where: { id: other.id },
      data: { decision: "approved" },
    });
    expect(
      reasonOf(
        await refusalOf(
          writes.execute(other.id, customerCommand, stranger, info(), allow),
        ),
      ),
    ).toBe("wrong-connector");

    const { proposal } = await approved();
    const changed: WriteCommand = {
      ...customerCommand,
      displayName: "Another Name Pte Ltd",
    };
    expect(
      reasonOf(
        await refusalOf(
          writes.execute(proposal.id, changed, stranger, info(), allow),
        ),
      ),
    ).toBe("hash-differs");

    await t.prisma.client.connectorWriteApproval.update({
      where: { id: proposal.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      reasonOf(
        await refusalOf(
          writes.execute(proposal.id, customerCommand, stranger, info(), allow),
        ),
      ),
    ).toBe("expired");
    expect(fake.grants).toHaveLength(0);
  });

  it("an approval that ran out cannot be approved", async () => {
    const proposal = await approvals.propose(
      customerCommand,
      person("PRODUCT_MANAGER"),
      info(),
      allow,
    );
    await t.prisma.client.connectorWriteApproval.update({
      where: { id: proposal.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      reasonOf(
        await refusalOf(
          approvals.approve(proposal.id, person("APPROVER"), info(), allow),
        ),
      ),
    ).toBe("expired");
  });

  it("every refusal writes one connector.write.refused event carrying the reason and the hash and no command value", async () => {
    const { proposal, approver } = await approved();
    await refusalOf(
      writes.execute(
        proposal.id,
        { ...customerCommand, displayName: "Changed Value Pte Ltd" },
        approver,
        info(),
        allow,
      ),
    );
    const refused = (await eventsOf(proposal.id)).filter(
      (e) => e.action === "connector.write.refused",
    );
    expect(refused).toHaveLength(1);
    expect(refused[0]?.changes).toMatchObject({
      reason: "hash-differs",
      step: "execute",
      previewHash: previewHashOf("business-central", {
        ...customerCommand,
        displayName: "Changed Value Pte Ltd",
      }),
    });
    expect(JSON.stringify(refused)).not.toContain("Changed Value");
  });
});

describe("the permission check of the consumer", () => {
  it("is called first on every step, and a refusal is audited as not-permitted and rethrown as it came", async () => {
    const denied = new DomainError(
      "FORBIDDEN",
      "You do not have access to this.",
    );
    const deny = () => Promise.reject(denied);
    const before = await t.prisma.client.connectorWriteApproval.count();
    const atPropose = info();
    await expect(
      approvals.propose(customerCommand, person("SUPPORT"), atPropose, deny),
    ).rejects.toBe(denied);
    const unproposed = await t.prisma.client.auditEvent.findFirst({
      where: { traceId: atPropose.traceId },
    });
    expect(unproposed?.changes).toMatchObject({
      reason: "not-permitted",
      step: "propose",
      previewHash: previewHashOf("business-central", customerCommand),
    });
    expect(await t.prisma.client.connectorWriteApproval.count()).toBe(before);

    const { proposal, approver } = await approved();
    const fresh = await approvals.propose(
      customerCommand,
      person("PRODUCT_MANAGER"),
      info(),
      allow,
    );
    await expect(
      approvals.approve(fresh.id, person("SUPPORT"), info(), deny),
    ).rejects.toBe(denied);
    expect((await repository.findById(fresh.id))?.decision).toBe("pending");
    await expect(
      writes.execute(proposal.id, customerCommand, approver, info(), deny),
    ).rejects.toBe(denied);
    expect((await repository.findById(proposal.id))?.consumedAt).toBeNull();
    expect(fake.grants).toHaveLength(0);
    for (const [id, step] of [
      [fresh.id, "approve"],
      [proposal.id, "execute"],
    ] as const) {
      const refused = (await eventsOf(id)).filter(
        (e) => e.action === "connector.write.refused",
      );
      expect(refused[0]?.changes).toMatchObject({
        reason: "not-permitted",
        step,
      });
    }
  });
});

describe("a write inside a caller's transaction", () => {
  it("is refused before anything is spent or sent, so the attempt is always committed before the call", async () => {
    const { proposal, approver } = await approved();
    await expect(
      t.app
        .get(Database)
        .transaction(() =>
          writes.execute(proposal.id, customerCommand, approver, info(), allow),
        ),
    ).rejects.toThrow("inside a transaction");
    expect((await repository.findById(proposal.id))?.consumedAt).toBeNull();
    expect(fake.grants).toHaveLength(0);
  });
});

describe("what the outcome is when the call does not finish cleanly", () => {
  const spend = async () => {
    const { proposal, approver } = await approved();
    return { id: proposal.id, approver };
  };

  it("a throw from the connector is recorded as unknown, with a connector.write.unknown event, and the approval stays spent", async () => {
    const { id, approver } = await spend();
    fake.answer = () => Promise.reject(new Error("socket hang up"));
    const report = await writes.execute(
      id,
      customerCommand,
      approver,
      info(),
      allow,
    );
    expect(report).toEqual({ outcome: "unknown", reference: null });
    expect((await repository.findById(id))?.outcome).toBe("unknown");
    expect((await eventsOf(id)).map((e) => e.action)).toContain(
      "connector.write.unknown",
    );
    const again = await refusalOf(
      writes.execute(id, customerCommand, approver, info(), allow),
    );
    expect(reasonOf(again)).toBe("already-used");
    expect(fake.grants).toHaveLength(1);
  });

  it("a claim whose outcome could not be stored leaves a claimed record with no outcome, an attempted event, and no second attempt", async () => {
    const { id, approver } = await spend();
    const spy = vi
      .spyOn(repository, "recordOutcome")
      .mockRejectedValueOnce(new Error("database went away"));
    await expect(
      writes.execute(id, customerCommand, approver, info(), allow),
    ).rejects.toThrow("database went away");
    spy.mockRestore();
    const row = await repository.findById(id);
    expect(row?.consumedAt).not.toBeNull();
    expect(row?.outcome).toBeNull();
    const actions = (await eventsOf(id)).map((e) => e.action);
    expect(actions).toContain("connector.write.attempted");
    expect(actions).not.toContain("connector.write.done");
    expect(
      reasonOf(
        await refusalOf(
          writes.execute(id, customerCommand, approver, info(), allow),
        ),
      ),
    ).toBe("already-used");
    expect(fake.grants).toHaveLength(1);
  });

  it("reports rejected, partial and not-sent as results, and the approval is spent for each", async () => {
    const cases = [
      [
        new WriteFailure("rejected", null, 0, "BadRequest"),
        { outcome: "rejected", code: "BadRequest" },
      ],
      [
        new WriteFailure(
          "partial",
          { kind: "purchase-order", number: "PO-0099" },
          3,
          "BadRequest",
        ),
        {
          outcome: "partial",
          reference: "PO-0099",
          steps: 3,
          code: "BadRequest",
        },
      ],
      [new WriteFailure("not-sent", null, 0, null), { outcome: "not-sent" }],
      [
        new WriteFailure("unknown", null, 0, null),
        { outcome: "unknown", reference: null },
      ],
    ] as const;
    for (const [failure, report] of cases) {
      const { id, approver } = await spend();
      fake.answer = () => Promise.reject(failure);
      expect(
        await writes.execute(id, customerCommand, approver, info(), allow),
      ).toEqual(report);
      expect((await repository.findById(id))?.outcome).toBe(failure.outcome);
      expect(
        reasonOf(
          await refusalOf(
            writes.execute(id, customerCommand, approver, info(), allow),
          ),
        ),
      ).toBe("already-used");
    }
  });

  it("audit holds the operation, the hash and the reference and never a value of the command", async () => {
    const { id, approver } = await spend();
    await writes.execute(id, customerCommand, approver, info(), allow);
    const text = JSON.stringify(await eventsOf(id));
    expect(text).toContain(previewHashOf("business-central", customerCommand));
    expect(text).toContain("C-0065");
    expect(text).not.toContain("Write Test Trading");
    expect(text).not.toContain("1 Example Road");
  });
});

describe("the offline source takes no writes", () => {
  it("is not writable, and propose and execute are refused with their own reason and audited", async () => {
    const offline = await createWritesContext();
    try {
      const service = offline.app.get(WriteApprovalService);
      const writer = offline.app.get(ConnectorWriteService);
      const actor: WriteActor = person("PRODUCT_MANAGER");
      const first = info();
      const second = info();
      const proposed = await refusalOf(
        service.propose(customerCommand, actor, first, allow),
      );
      expect(reasonOf(proposed)).toBe("write-unsupported");
      const hash = previewHashOf("offline", customerCommand);
      const executed = await refusalOf(
        writer.execute(
          "0195c8a0-0000-7000-8000-000000000001",
          customerCommand,
          actor,
          second,
          allow,
        ),
      );
      expect(reasonOf(executed)).toBe("write-unsupported");
      const refused = await offline.prisma.client.auditEvent.findMany({
        where: {
          action: "connector.write.refused",
          traceId: { in: [first.traceId, second.traceId] },
        },
      });
      expect(
        refused.map((e) => (e.changes as { reason: string }).reason),
      ).toEqual(["write-unsupported", "write-unsupported"]);
      expect(JSON.stringify(refused.map((e) => e.changes))).toContain(hash);
      expect(
        await offline.prisma.client.connectorWriteApproval.count({
          where: { requestedByUserId: actor.id },
        }),
      ).toBe(0);
    } finally {
      await offline.close();
    }
  });
});

// A grant refused before sending is a ConnectorError; the service never lets one through as a result.
describe("a connector error from write is not a result", () => {
  it("is reported as unknown, never as done", async () => {
    const { proposal, approver } = await approved();
    fake.answer = () =>
      Promise.reject(new ConnectorError("write-refused", false));
    const report = await writes.execute(
      proposal.id,
      customerCommand,
      approver,
      info(),
      allow,
    );
    expect(report.outcome).toBe("unknown");
  });
});
