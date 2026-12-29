import { describe, expect, it } from "vitest";
import { customer, order, receive } from "./write-fixtures.js";
import {
  customerCreateSchema,
  expectedReceiptSchema,
  purchaseLineSchema,
  purchaseOrderCreateSchema,
  purchaseOrderReceiveSchema,
  type CustomerCreate,
  type WriteCommand,
} from "./write-command.js";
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
    // One other value for every field a command may hold. A new field without a
    // row here fails the comparison with its schema below.
    const card: Required<Omit<CustomerCreate, "operation" | "currencyCode">> = {
      displayName: "Other",
      addressLine1: "2 Example Road",
      addressLine2: "Unit 2",
      city: "Other",
      state: "Other",
      country: "MY",
      postalCode: "111111",
      taxRegistrationNumber: "T-2",
      paymentTermsCode: "60 DAYS",
    };
    const header = {
      vendorNo: "V-0002",
      orderDate: "2026-12-02",
      expectedReceiptDate: "2026-12-30",
    };
    const line = { itemNo: "I-0009", quantity: "11", unitCost: "12.6" };
    const fields = (value: object, ...more: string[]) =>
      [...Object.keys(value), ...more].sort();
    const inSchema = (shape: object) =>
      Object.keys(shape)
        .filter((key) => key !== "operation")
        .sort();
    // The only currency is USD, so its other value is none at all.
    expect(fields(card, "currencyCode")).toEqual(
      inSchema(customerCreateSchema.shape),
    );
    expect(fields(header, "lines")).toEqual(
      inSchema(purchaseOrderCreateSchema.shape),
    );
    expect(fields(line)).toEqual(inSchema(purchaseLineSchema.shape));
    expect(fields({}, "purchaseOrderNo", "expected")).toEqual(
      inSchema(purchaseOrderReceiveSchema.shape),
    );
    expect(fields({}, "vendorNo", "lines")).toEqual(
      inSchema(expectedReceiptSchema.shape),
    );
    expect(fields(line)).toEqual(
      inSchema(expectedReceiptSchema.shape.lines.element.shape),
    );

    const each = (value: Record<string, string>) =>
      Object.entries(value).map(([key, other]) => ({ [key]: other }));
    const noCurrency = Object.fromEntries(
      Object.entries(customer).filter(([key]) => key !== "currencyCode"),
    ) as CustomerCreate;
    const first = { itemNo: "I-0001", quantity: "10", unitCost: "12.5" };
    expect(order.lines[0]).toEqual(first);
    expect(receive.expected.lines).toEqual([first]);
    const changes: WriteCommand[] = [
      ...each(card).map((change) => ({ ...customer, ...change })),
      noCurrency,
      ...each(header).map((change) => ({ ...order, ...change })),
      { ...order, lines: [first] },
      ...each(line).map((change) => ({
        ...order,
        lines: [{ ...first, ...change }, ...order.lines.slice(1)],
      })),
      { ...receive, purchaseOrderNo: "PO-0002" },
      { ...receive, expected: { ...receive.expected, vendorNo: "V-0002" } },
      ...each(line).map((change) => ({
        ...receive,
        expected: { ...receive.expected, lines: [{ ...first, ...change }] },
      })),
    ];
    // 9 fields of a card and its currency, 3 of an order's head, one line less,
    // 3 of a line, 2 of a receipt's head and 3 of its line.
    expect(changes).toHaveLength(22);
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
