import { describe, expect, it } from "vitest";
import { CachingConnector } from "./caching-connector.js";
import type { RecordMap } from "./domain/records.js";
import {
  ConnectorError,
  RECORD_KINDS,
  type ConnectorHealth,
  type RecordKind,
  type RecordQuery,
  type RecordsOf,
  type RecordsTogether,
  type SystemConnector,
} from "./domain/system-connector.js";
import { FakeClock } from "./testing/fake-runtime.contract.js";
import { WriteFailure, type WriteResult } from "./domain/writable-connector.js";
import {
  issueApprovedWrite,
  type ApprovedWrite,
} from "./writes/domain/approved-write.js";
import type { WriteCommand } from "./writes/domain/write-command.js";
import { previewHashOf } from "./writes/domain/write-preview.js";

/**
 * A connector that counts its calls and answers when a test says so. Each
 * answer is a fresh array, so a test can tell one read from another.
 */
class CountingConnector implements SystemConnector {
  readonly id = "counting";
  readonly label = "Counting";
  readonly mock = true;
  readonly stockBasis = "all-open-lines" as const;
  writable = false;
  reads: { kind: RecordKind; query: RecordQuery }[] = [];
  togethers: (readonly RecordKind[])[] = [];
  /** When set, every read waits for it. */
  gate: Promise<void> | null = null;
  fail: Error | null = null;
  private serial = 0;

  supports(kind: RecordKind): boolean {
    return RECORD_KINDS.includes(kind);
  }

  async read<K extends RecordKind>(
    kind: K,
    query: RecordQuery = {},
  ): Promise<RecordsOf<K>> {
    this.reads.push({ kind, query });
    return this.answer(kind);
  }

  async readTogether<K extends RecordKind>(
    kinds: readonly K[],
  ): Promise<RecordsTogether<K>> {
    this.togethers.push(kinds);
    const answer: Partial<Record<K, RecordsOf<K>>> = {};
    for (const kind of kinds) answer[kind] = await this.answer(kind);
    return answer as RecordsTogether<K>;
  }

  health(): Promise<ConnectorHealth> {
    return Promise.resolve({
      status: "up",
      checkedAt: "2026-12-01T10:00:00.000Z",
      detail: "fine",
    });
  }

  get calls(): number {
    return this.reads.length + this.togethers.length;
  }

  private async answer<K extends RecordKind>(kind: K): Promise<RecordsOf<K>> {
    if (this.gate !== null) await this.gate;
    if (this.fail !== null) throw this.fail;
    this.serial += 1;
    // The serial tells the reads apart; the shape is not what these tests check.
    return [{ kind, serial: this.serial } as unknown as RecordMap[K]];
  }
}

const TTL = 30;

function setup(ttlSeconds = TTL) {
  const inner = new CountingConnector();
  const clock = new FakeClock();
  const cache = new CachingConnector(inner, clock, ttlSeconds);
  return { inner, clock, cache };
}

describe("CachingConnector", () => {
  it("keeps a card read for the time to live and asks again after it", async () => {
    const { inner, clock, cache } = setup();
    await cache.read("customers");
    clock.advance(29_000);
    await cache.read("customers");
    expect(inner.calls).toBe(1);
    clock.advance(1_000);
    await cache.read("customers");
    await cache.read("customers");
    expect(inner.calls).toBe(2);
  });

  it("keeps each card kind on its own", async () => {
    const { inner, cache } = setup();
    await cache.read("customers");
    await cache.read("vendors");
    await cache.read("items");
    await cache.read("customers");
    expect(inner.reads.map((r) => r.kind)).toEqual([
      "customers",
      "vendors",
      "items",
    ]);
  });

  it("never keeps stock levels or bank accounts", async () => {
    const { inner, cache } = setup();
    for (const kind of ["stockLevels", "vendorBankAccounts"] as const) {
      await cache.read(kind);
      await cache.read(kind);
      await cache.read(kind, { itemNos: ["I-0001"] });
      await cache.read(kind, { itemNos: ["I-0001"] });
      await cache.read(kind, { vendorNo: "V-0001" });
      await cache.read(kind, { vendorNo: "V-0001" });
    }
    expect(inner.calls).toBe(12);
  });

  it("never keeps a card read that has a query", async () => {
    const { inner, cache } = setup();
    await cache.read("items", { itemNos: ["I-0001"] });
    await cache.read("items", { itemNos: ["I-0001"] });
    expect(inner.calls).toBe(2);
  });

  it("shares one read between callers that arrive while it is in flight", async () => {
    const { inner, cache } = setup();
    let open: () => void = () => undefined;
    inner.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const together = Promise.all(
      Array.from({ length: 10 }, () => cache.read("stockLevels")),
    );
    open();
    const answers = await together;
    expect(inner.calls).toBe(1);
    expect(new Set(answers).size).toBe(1);
    await cache.read("stockLevels");
    expect(inner.calls).toBe(2);
  });

  it("does not share a read between callers that ask for different items", async () => {
    const { inner, cache } = setup();
    await Promise.all([
      cache.read("stockLevels", { itemNos: ["I-0001", "I-0002"] }),
      cache.read("stockLevels", { itemNos: ["I-0002", "I-0001"] }),
    ]);
    expect(inner.calls).toBe(2);
  });

  it("does not serve an old entry after a failed refresh", async () => {
    const { inner, clock, cache } = setup();
    const first = await cache.read("vendors");
    clock.advance(TTL * 1000);
    inner.fail = new ConnectorError("timeout", true);
    await expect(cache.read("vendors")).rejects.toBeInstanceOf(ConnectorError);
    inner.fail = null;
    const again = await cache.read("vendors");
    expect(again).not.toBe(first);
    expect(inner.calls).toBe(3);
  });

  it("does not keep a failed read", async () => {
    const { inner, cache } = setup();
    inner.fail = new ConnectorError("network", true);
    await expect(cache.read("customers")).rejects.toBeInstanceOf(
      ConnectorError,
    );
    await expect(cache.read("customers")).rejects.toBeInstanceOf(
      ConnectorError,
    );
    inner.fail = null;
    await cache.read("customers");
    await cache.read("customers");
    // Two failures were each asked for, then one good read that was kept.
    expect(inner.calls).toBe(3);
  });

  it("does not share a failure with a caller that arrives after it", async () => {
    const { inner, cache } = setup();
    inner.fail = new ConnectorError("network", true);
    await expect(cache.read("stockLevels")).rejects.toBeInstanceOf(
      ConnectorError,
    );
    inner.fail = null;
    await expect(cache.read("stockLevels")).resolves.toHaveLength(1);
  });

  it("reads items and stock together in one look and keeps neither", async () => {
    const { inner, cache } = setup();
    await cache.readTogether(["items", "stockLevels"]);
    await cache.readTogether(["items", "stockLevels"]);
    expect(inner.togethers).toHaveLength(2);
    expect(inner.reads).toHaveLength(0);
    await cache.read("items");
    await cache.read("items");
    expect(inner.reads).toHaveLength(1);
  });

  it("serves a together-read of cards from the cache", async () => {
    const { inner, cache } = setup();
    const first = await cache.readTogether(["customers", "vendors"]);
    const second = await cache.readTogether(["customers", "vendors"]);
    expect(inner.calls).toBe(2);
    expect(second.customers).toBe(first.customers);
  });

  it("forgets the entry and the in-flight read when invalidated", async () => {
    const { inner, cache } = setup();
    const kept = await cache.read("customers");
    cache.invalidate("customers");
    const fresh = await cache.read("customers");
    expect(fresh).not.toBe(kept);
    expect(inner.calls).toBe(2);

    let open: () => void = () => undefined;
    inner.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    cache.invalidate();
    const before = cache.read("vendors");
    cache.invalidate("vendors");
    const after = cache.read("vendors");
    open();
    const [old, next] = await Promise.all([before, after]);
    expect(old).not.toBe(next);
    expect(inner.reads.filter((r) => r.kind === "vendors")).toHaveLength(2);
    // The read that began before the call must not be stored after it.
    inner.gate = null;
    const stored = await cache.read("vendors");
    expect(stored).toBe(next);
  });

  it("does not store a read that began before an invalidation", async () => {
    const { inner, cache } = setup();
    let open: () => void = () => undefined;
    inner.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const early = cache.read("customers");
    cache.invalidate("customers");
    open();
    await early;
    inner.gate = null;
    await cache.read("customers");
    expect(inner.calls).toBe(2);
  });

  it("hands out frozen lists of frozen records, so no caller can change what another one reads", async () => {
    const { cache } = setup();
    const cards = await cache.read("customers");
    const stock = await cache.read("stockLevels");
    const narrow = await cache.read("stockLevels", { itemNos: ["I-0001"] });
    const both = await cache.readTogether(["items", "stockLevels"]);
    for (const list of [cards, stock, narrow, both.items, both.stockLevels]) {
      expect(Object.isFrozen(list)).toBe(true);
      expect(list.length).toBeGreaterThan(0);
      for (const record of list) expect(Object.isFrozen(record)).toBe(true);
    }
    const kept = cards[0] as unknown as { serial: number };
    expect(() => {
      kept.serial = 99;
    }).toThrow(TypeError);
    expect((await cache.read("customers"))[0]).toMatchObject({ serial: 1 });
  });

  it("with a time to live of 0 keeps nothing but still shares a flight", async () => {
    const { inner, cache } = setup(0);
    await cache.read("customers");
    await cache.read("customers");
    expect(inner.calls).toBe(2);
    let open: () => void = () => undefined;
    inner.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const together = Promise.all([
      cache.read("vendors"),
      cache.read("vendors"),
      cache.read("vendors"),
    ]);
    open();
    await together;
    expect(inner.reads.filter((r) => r.kind === "vendors")).toHaveLength(1);
  });

  it("speaks as the connector it wraps and passes health through", async () => {
    const { inner, cache } = setup();
    expect(cache.id).toBe(inner.id);
    expect(cache.label).toBe(inner.label);
    expect(cache.mock).toBe(true);
    expect(cache.supports("items")).toBe(true);
    await expect(cache.health()).resolves.toMatchObject({ status: "up" });
  });
});

/** A connector that can write, answering as a test says. */
class WritingConnector extends CountingConnector {
  constructor() {
    super();
    this.writable = true;
  }

  writes: ApprovedWrite[] = [];
  answer2: () => Promise<WriteResult> = () =>
    Promise.resolve({ reference: null, steps: 1 });

  async write(grant: ApprovedWrite): Promise<WriteResult> {
    this.writes.push(grant);
    return this.answer2();
  }
}

const grantOf = (command: WriteCommand): ApprovedWrite =>
  issueApprovedWrite({
    approvalId: "a",
    connectorId: "counting",
    previewHash: previewHashOf("counting", command),
    command,
  });

const customerCommand: WriteCommand = {
  operation: "customer.create",
  displayName: "Cache Test Pte Ltd",
  country: "SG",
};
const receiveCommand: WriteCommand = {
  operation: "purchase-order.receive",
  purchaseOrderNo: "PO-0001",
  expected: {
    vendorNo: "V-0001",
    lines: [{ itemNo: "I-0001", quantity: "1", unitCost: "1" }],
  },
};
const orderCommand: WriteCommand = {
  operation: "purchase-order.create",
  vendorNo: "V-0001",
  lines: [{ itemNo: "I-0001", quantity: "1" }],
};

function writer(ttlSeconds = TTL) {
  const inner = new WritingConnector();
  const cache = new CachingConnector(inner, new FakeClock(), ttlSeconds);
  return { inner, cache };
}

describe("CachingConnector: a write drops what was kept", () => {
  it("is writable only when the connector it wraps is", () => {
    expect(setup().cache.writable).toBe(false);
    expect(writer().cache.writable).toBe(true);
  });

  it("refuses to write for a connector that takes no writes", async () => {
    const { cache } = setup();
    await expect(cache.write(grantOf(customerCommand))).rejects.toMatchObject({
      reason: "write-refused",
    });
  });

  it("forgets the customer cards after a customer is written, and no other kind", async () => {
    const { inner, cache } = writer();
    await cache.read("customers");
    await cache.read("vendors");
    await cache.write(grantOf(customerCommand));
    await cache.read("customers");
    await cache.read("vendors");
    expect(inner.reads.filter((r) => r.kind === "customers")).toHaveLength(2);
    expect(inner.reads.filter((r) => r.kind === "vendors")).toHaveLength(1);
  });

  // Stock is never kept, but reads at the same moment share one answer, so a
  // write must part the callers after it from a read that began before it.
  it.each([
    ["an order", orderCommand],
    ["a receipt", receiveCommand],
  ])(
    "does not share a stock read that began before %s was written",
    async (_name, command) => {
      const { inner, cache } = writer();
      let open: () => void = () => undefined;
      inner.gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const before = cache.read("stockLevels");
      const shared = cache.read("stockLevels");
      expect(inner.reads).toHaveLength(1);
      await cache.write(grantOf(command));
      const after = cache.read("stockLevels");
      expect(inner.reads).toHaveLength(2);
      open();
      await Promise.all([before, shared, after]);
    },
  );

  it("forgets the vendors and items after a receipt", async () => {
    const { inner, cache } = writer();
    await cache.read("vendors");
    await cache.read("items");
    await cache.read("customers");
    await cache.write(grantOf(receiveCommand));
    await cache.read("vendors");
    await cache.read("items");
    await cache.read("customers");
    expect(inner.reads.filter((r) => r.kind === "vendors")).toHaveLength(2);
    expect(inner.reads.filter((r) => r.kind === "items")).toHaveLength(2);
    expect(inner.reads.filter((r) => r.kind === "customers")).toHaveLength(1);
  });

  it("forgets a read that began before the write, so it cannot store an old answer", async () => {
    const { inner, cache } = writer();
    let open: () => void = () => undefined;
    inner.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const early = cache.read("customers");
    await cache.write(grantOf(customerCommand));
    open();
    await early;
    inner.gate = null;
    await cache.read("customers");
    expect(inner.reads.filter((r) => r.kind === "customers")).toHaveLength(2);
  });

  it("forgets after a partial or unknown outcome, which may have changed the other system, and not after a rejection or a write that was not sent", async () => {
    const cases: readonly [WriteFailure["outcome"], number][] = [
      ["partial", 2],
      ["unknown", 2],
      ["rejected", 1],
      ["not-sent", 1],
    ];
    for (const [outcome, customerReads] of cases) {
      const { inner, cache } = writer();
      await cache.read("customers");
      inner.answer2 = () =>
        Promise.reject(new WriteFailure(outcome, null, 0, null));
      await expect(
        cache.write(grantOf(customerCommand)),
      ).rejects.toBeInstanceOf(WriteFailure);
      await cache.read("customers");
      expect(
        inner.reads.filter((r) => r.kind === "customers"),
        outcome,
      ).toHaveLength(customerReads);
    }
  });

  it("forgets after an error that is not a result, since it may have been sent, and rethrows it", async () => {
    const { inner, cache } = writer();
    await cache.read("customers");
    inner.answer2 = () => Promise.reject(new Error("boom"));
    await expect(cache.write(grantOf(customerCommand))).rejects.toThrow("boom");
    await cache.read("customers");
    expect(inner.reads.filter((r) => r.kind === "customers")).toHaveLength(2);
  });

  it("drops the items after an order is created", async () => {
    const { inner, cache } = writer();
    await cache.read("items");
    await cache.write(grantOf(orderCommand));
    await cache.read("items");
    expect(inner.reads.filter((r) => r.kind === "items")).toHaveLength(2);
  });
});
