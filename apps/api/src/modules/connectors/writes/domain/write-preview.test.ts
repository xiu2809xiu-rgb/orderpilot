import { describe, expect, it } from "vitest";
import { customer, order, receive } from "./write-fixtures.js";
import type { WriteCommand } from "./write-command.js";
import { HASH_VERSION, previewHashOf, renderPreview } from "./write-preview.js";

const connector = {
  id: "business-central",
  label: "Mock Business Central (Synthetic demo data)",
  mock: true,
};

describe("the hash of a write", () => {
  it("hashes the same command the same way whatever the key order", () => {
    const reordered = Object.fromEntries(
      Object.entries(customer).reverse(),
    ) as WriteCommand;
    expect(Object.keys(reordered)[0]).not.toBe(Object.keys(customer)[0]);
    expect(previewHashOf("business-central", reordered)).toBe(
      previewHashOf("business-central", customer),
    );
    expect(previewHashOf("business-central", customer)).toMatch(
      /^[0-9a-f]{64}$/u,
    );
  });

  // The version is a constant, so no test can change it: this pins the hash it
  // is part of. A new canonical form or version shows here, and needs a new number.
  it("is this exact hash for this command, version included", () => {
    expect(HASH_VERSION).toBe(1);
    expect(previewHashOf("business-central", customer)).toBe(
      "febab2f3b4cb6085e2c43ac03472a7fc5de664e40de26c61979328be432c2121",
    );
  });

  it("changes the hash when any field or the connector changes", () => {
    const base = (command: WriteCommand) =>
      previewHashOf("business-central", command);
    const seen = new Set<string>();
    const note = (hash: string) => {
      expect(seen.has(hash)).toBe(false);
      seen.add(hash);
    };
    for (const command of [customer, order, receive]) {
      note(base(command));
      note(previewHashOf("another-connector", command));
    }
    // Every field of each command, changed one at a time.
    const changes: WriteCommand[] = [
      { ...customer, displayName: "Other" },
      { ...customer, addressLine1: "2 Example Road" },
      { ...customer, city: "Other" },
      { ...customer, country: "MY" },
      { ...customer, postalCode: "111111" },
      { ...customer, paymentTermsCode: "60 DAYS" },
      { ...order, vendorNo: "V-0002" },
      { ...order, orderDate: "2026-12-02" },
      { ...order, expectedReceiptDate: "2026-12-30" },
      {
        ...order,
        lines: [order.lines[0] ?? { itemNo: "I-0001", quantity: "1" }],
      },
      {
        ...order,
        lines: [
          { itemNo: "I-0001", quantity: "11", unitCost: "12.5" },
          ...order.lines.slice(1),
        ],
      },
      {
        ...order,
        lines: [
          { itemNo: "I-0001", quantity: "10", unitCost: "12.6" },
          ...order.lines.slice(1),
        ],
      },
      { ...receive, purchaseOrderNo: "PO-0002" },
      { ...receive, expected: { ...receive.expected, vendorNo: "V-0002" } },
      {
        ...receive,
        expected: {
          ...receive.expected,
          lines: [{ itemNo: "I-0001", quantity: "9", unitCost: "12.5" }],
        },
      },
      {
        ...receive,
        expected: {
          ...receive.expected,
          lines: [{ itemNo: "I-0001", quantity: "10", unitCost: "12.6" }],
        },
      },
    ];
    for (const command of changes) note(base(command));
  });
});

describe("the preview of a write", () => {
  it("renders the same preview twice and names the connector and its mock label", () => {
    const first = renderPreview(connector, order);
    expect(renderPreview(connector, order)).toEqual(first);
    expect(first.target).toBe("Mock Business Central (Synthetic demo data)");
    expect(first.operation).toBe("purchase-order.create");
    expect(first.effects).toEqual(["Creates a purchase order with 2 lines"]);
    expect(first.rows.map((r) => r.label)).toContain("Vendor");
  });

  it("shows a receipt's vendor, quantities and unit costs, not only a number", () => {
    const preview = renderPreview(connector, receive);
    expect(preview.rows).toContainEqual({ label: "Vendor", value: "V-0001" });
    expect(preview.rows).toContainEqual({
      label: "Line 1",
      value: "I-0001 x 10 at 12.5",
    });
    expect(preview.effects[0]).toContain("stock goes up");
  });

  it("a preview never shows a bank field", () => {
    const banned = ["iban", "bank", "swift", "account"];
    for (const command of [customer, order, receive]) {
      const text = JSON.stringify(
        renderPreview(connector, command),
      ).toLowerCase();
      for (const word of banned) expect(text.includes(word), word).toBe(false);
    }
  });
});
