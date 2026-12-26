import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { ConnectorFactory } from "../connector-factory.js";
import {
  customerRecordSchema,
  itemCardSchema,
  stockLevelRecordSchema,
  vendorBankAccountRecordSchema,
  vendorRecordSchema,
} from "../domain/records.js";
import {
  ConnectorError,
  RECORD_KINDS,
  type RecordKind,
} from "../domain/system-connector.js";
import { OfflineConnector } from "./offline-connector.js";

const dataset = createSyntheticDataset();

function counted() {
  const calls = { n: 0 };
  const connector = new OfflineConnector(() => {
    calls.n += 1;
    return dataset;
  });
  return { connector, calls };
}

describe("OfflineConnector", () => {
  it("is labelled Mock and supports every kind", () => {
    const { connector } = counted();
    expect(connector.mock).toBe(true);
    expect(connector.label).toContain("Mock");
    expect(connector.label).toContain("Synthetic demo data");
    for (const kind of RECORD_KINDS)
      expect(connector.supports(kind)).toBe(true);
  });

  it("returns exactly each record's keys, and no others", async () => {
    const { connector } = counted();
    const checks = [
      ["items", itemCardSchema, 300],
      ["customers", customerRecordSchema, dataset.customers.length],
      ["vendors", vendorRecordSchema, dataset.vendors.length],
      [
        "vendorBankAccounts",
        vendorBankAccountRecordSchema,
        dataset.vendorBankAccounts.length,
      ],
      ["stockLevels", stockLevelRecordSchema, 300],
    ] as const;
    for (const [kind, schema, count] of checks) {
      const records = await connector.read(kind);
      expect(records).toHaveLength(count);
      // strictObject: a key beyond the record's own fails the parse.
      for (const record of records)
        expect(schema.safeParse(record).success).toBe(true);
    }
  });

  it("keeps the order of the source", async () => {
    const { connector } = counted();
    const items = await connector.read("items");
    const stock = await connector.read("stockLevels");
    expect(items.map((i) => i.no)).toEqual(dataset.items.map((i) => i.no));
    expect(stock.map((s) => s.itemNo)).toEqual(dataset.items.map((i) => i.no));
  });

  it("narrows bank accounts by vendor", async () => {
    const { connector } = counted();
    const vendorNo = dataset.vendorBankAccounts[0]?.vendorNo ?? "";
    const some = await connector.read("vendorBankAccounts", { vendorNo });
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThanOrEqual(dataset.vendorBankAccounts.length);
    expect(
      await connector.read("vendorBankAccounts", { vendorNo: "V-NONE" }),
    ).toEqual([]);
  });

  it("looks the source up once per call, also for several kinds", async () => {
    const { connector, calls } = counted();
    await connector.read("items");
    expect(calls.n).toBe(1);
    await connector.readTogether(["items", "stockLevels", "vendors"]);
    expect(calls.n).toBe(2);
  });

  it("refuses a kind it does not know with a typed, non-retryable error", async () => {
    const { connector } = counted();
    // A kind outside RECORD_KINDS is a type error, so the test forces one in.
    const unknownKind = "mailMessages" as unknown as RecordKind;
    const error: unknown = await connector
      .read(unknownKind)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConnectorError);
    expect(error).toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
      reason: "unsupported",
      retryable: false,
      details: null,
    });
  });

  it("reports itself up with a fixed phrase", async () => {
    const { connector } = counted();
    const health = await connector.health();
    expect(health.status).toBe("up");
    expect(health.detail).toBe("In-process synthetic data");
  });
});

describe("ConnectorFactory", () => {
  it("builds the offline connector for the synthetic source", () => {
    const connector = new ConnectorFactory().create(
      { source: "synthetic" },
      { source: () => dataset },
    );
    expect(connector).toBeInstanceOf(OfflineConnector);
    expect(connector.id).toBe("offline");
  });
});

describe("OfflineConnector takes no writes", () => {
  it("is not writable and has no write method", async () => {
    const { isWritable } = await import("../domain/writable-connector.js");
    const connector = new OfflineConnector(() => dataset);
    expect(connector.writable).toBe(false);
    expect(isWritable(connector)).toBe(false);
    expect("write" in connector).toBe(false);
  });
});
