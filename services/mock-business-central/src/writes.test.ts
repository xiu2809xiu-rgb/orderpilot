import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, startHarness, type Harness } from "./test-harness.js";

type Rec = Record<string, unknown>;

describe("the write paths API v2.0 has", () => {
  let h: Harness;
  let api: Client;
  beforeAll(async () => {
    h = await startHarness();
    api = new Client(h);
  });
  afterAll(async () => {
    await h.close();
  });

  async function firstOf(path: string): Promise<Rec> {
    const row = (await api.get<{ value: Rec[] }>(path)).body.value[0];
    if (!row) throw new Error(`no row at ${path}`);
    return row;
  }

  describe("customers", () => {
    it("creates one, numbers it after the last, and lists it with the others", async () => {
      const made = await api.send("POST", "customers", {
        displayName: "Mock Trading Co",
        country: "IN",
        paymentTermsCode: "60 DAYS",
      });
      expect(made.status).toBe(201);
      const last = h.dataset.customers.at(-1)?.no ?? "";
      const next = `C-${String(Number(last.slice(2)) + 1).padStart(4, "0")}`;
      expect(made.body).toMatchObject({
        number: next,
        displayName: "Mock Trading Co",
        country: "IN",
        currencyCode: "USD",
      });
      expect(made.body["@mock.label"]).toContain("Mock");
      const again = await api.get(`customers(${String(made.body.id)})`);
      expect(again.body.number).toBe(next);
      const partners = await api.all(
        `businessPartners?$filter=number eq '${next}'`,
      );
      expect(partners).toHaveLength(1);
    });

    it("refuses a body that is not valid, with a 400 that names the field", async () => {
      const cases: [unknown, string][] = [
        [{}, "displayName"],
        [{ displayName: "" }, "displayName"],
        [{ displayName: "x".repeat(101) }, "displayName"],
        [{ displayName: "A", country: "India" }, "country"],
        [{ displayName: "A", currencyCode: "EUR" }, "currencyCode"],
        [{ displayName: "A", blocked: "Payment" }, "blocked"],
        [{ displayName: "A", creditLimit: 5 }, "creditLimit"],
        [{ displayName: "A", number: "bad number" }, "number"],
        [{ displayName: 5 }, "displayName"],
        ["text", "body"],
      ];
      for (const [body, field] of cases) {
        const res = await api.send("POST", "customers", body);
        expect(res.status, JSON.stringify(body)).toBe(400);
        expect(JSON.stringify(res.body)).toContain(field);
      }
    });

    it("refuses a number that is already used, and a body that is not JSON", async () => {
      const taken = h.dataset.customers[0]?.no;
      const res = await api.send("POST", "customers", {
        displayName: "Copy",
        number: taken,
      });
      expect(res.status).toBe(400);
      const raw = await fetch(api.url("customers"), {
        method: "POST",
        headers: { Authorization: `Bearer ${h.token}` },
        body: "{not json",
      });
      expect(raw.status).toBe(400);
    });

    it("refuses a body over the size limit", async () => {
      const res = await api.send("POST", "customers", {
        displayName: "A",
        addressLine1: "x".repeat(150_000),
      });
      expect(res.status).toBe(413);
    });

    it("changes one with PATCH when it quotes the etag it read", async () => {
      const row = await firstOf("customers?$top=1");
      const patched = await api.send(
        "PATCH",
        `customers(${String(row.id)})`,
        { city: "Mock City", blocked: "Ship" },
        { "If-Match": String(row["@odata.etag"]) },
      );
      expect(patched.status).toBe(200);
      expect(patched.body).toMatchObject({
        city: "Mock City",
        blocked: "Ship",
      });
      expect(patched.body["@odata.etag"]).not.toBe(row["@odata.etag"]);
    });

    it("refuses a PATCH with no If-Match, with an old etag, or with a field it may not change", async () => {
      const row = await firstOf("customers?$top=1&$skip=1");
      const path = `customers(${String(row.id)})`;
      expect((await api.send("PATCH", path, { city: "X" })).status).toBe(400);
      expect(
        (await api.send("PATCH", path, { city: "X" }, { "If-Match": 'W/"99"' }))
          .status,
      ).toBe(409);
      expect(
        (
          await api.send(
            "PATCH",
            path,
            { number: "C-9999" },
            { "If-Match": "*" },
          )
        ).status,
      ).toBe(400);
      expect(
        (await api.send("PATCH", path, { balance: 5 }, { "If-Match": "*" }))
          .status,
      ).toBe(400);
      expect(
        (await api.send("PATCH", path, { city: "Y" }, { "If-Match": "*" }))
          .status,
      ).toBe(200);
      expect((await api.get(path)).body.balance).toBe(row.balance);
    });

    it("answers a PATCH of a customer that does not exist with a 404", async () => {
      const res = await api.send(
        "PATCH",
        "customers(00000000-0000-4000-8000-000000000000)",
        { city: "X" },
        { "If-Match": "*" },
      );
      expect(res.status).toBe(404);
    });
  });

  describe("vendors", () => {
    it("creates one and changes one, with a block that is a vendor's own", async () => {
      const made = await api.send("POST", "vendors", {
        displayName: "Mock Supplies",
      });
      expect(made.status).toBe(201);
      expect(String(made.body.number)).toMatch(/^V-\d{4}$/u);
      const patched = await api.send(
        "PATCH",
        `vendors(${String(made.body.id)})`,
        { blocked: "All" },
        { "If-Match": "*" },
      );
      expect(patched.body.blocked).toBe("All");
      expect(
        (
          await api.send(
            "PATCH",
            `vendors(${String(made.body.id)})`,
            { blocked: "Ship" },
            { "If-Match": "*" },
          )
        ).status,
      ).toBe(400);
    });
  });

  describe("purchase orders and their lines", () => {
    const item = (n: number): string => h.dataset.items[n]?.no ?? "";

    it("creates an order for a vendor, then lines that price it", async () => {
      const vendor = h.dataset.vendors[1];
      const order = await api.send("POST", "purchaseOrders", {
        vendorNumber: vendor?.no,
        expectedReceiptDate: "2026-12-01",
      });
      expect(order.status).toBe(201);
      expect(order.body).toMatchObject({
        vendorNumber: vendor?.no,
        vendorName: vendor?.name,
        status: "Open",
        totalAmountIncludingTax: 0,
      });
      const lines = `purchaseOrders(${String(order.body.id)})/purchaseOrderLines`;
      const first = await api.send("POST", lines, {
        lineObjectNumber: item(0),
        quantity: 10,
      });
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({
        lineObjectNumber: item(0),
        quantity: 10,
        directUnitCost: Number(h.dataset.items[0]?.unitCost),
      });
      const second = await api.send("POST", lines, {
        lineObjectNumber: item(1),
        quantity: 4,
        directUnitCost: 2.5,
        description: "Custom",
      });
      expect(second.body).toMatchObject({
        sequence: 20000,
        netAmount: 10,
        description: "Custom",
      });
      const total =
        Math.round((10 * Number(h.dataset.items[0]?.unitCost) + 10) * 100) /
        100;
      expect(
        (await api.get(`purchaseOrders(${String(order.body.id)})`)).body
          .totalAmountIncludingTax,
      ).toBe(total);
      expect(await api.all(lines)).toHaveLength(2);
    });

    it("changes a line with PATCH and re-prices the order", async () => {
      const order = await api.send("POST", "purchaseOrders", {
        vendorNumber: h.dataset.vendors[2]?.no,
      });
      const path = `purchaseOrders(${String(order.body.id)})`;
      const line = await api.send("POST", `${path}/purchaseOrderLines`, {
        lineObjectNumber: item(2),
        quantity: 2,
        directUnitCost: 100,
      });
      const patched = await api.send(
        "PATCH",
        `${path}/purchaseOrderLines(${String(line.body.id)})`,
        { quantity: 5 },
        { "If-Match": String(line.body["@odata.etag"]) },
      );
      expect(patched.body).toMatchObject({ quantity: 5, netAmount: 500 });
      expect((await api.get(path)).body.totalAmountIncludingTax).toBe(500);
      const stale = await api.send(
        "PATCH",
        `purchaseOrderLines(${String(line.body.id)})`,
        { quantity: 6 },
        { "If-Match": String(line.body["@odata.etag"]) },
      );
      expect(stale.status).toBe(409);
    });

    it("changes an order's dates with PATCH", async () => {
      const order = await api.send("POST", "purchaseOrders", {
        vendorNumber: h.dataset.vendors[2]?.no,
      });
      const patched = await api.send(
        "PATCH",
        `purchaseOrders(${String(order.body.id)})`,
        { expectedReceiptDate: "2027-01-15" },
        { "If-Match": "*" },
      );
      expect(patched.body.expectedReceiptDate).toBe("2027-01-15");
      expect(
        (
          await api.send(
            "PATCH",
            `purchaseOrders(${String(order.body.id)})`,
            { expectedReceiptDate: "soon" },
            { "If-Match": "*" },
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await api.send(
            "PATCH",
            `purchaseOrders(${String(order.body.id)})`,
            { vendorNumber: "V-0002" },
            { "If-Match": "*" },
          )
        ).status,
      ).toBe(400);
    });

    it("refuses an order for no vendor, an unknown vendor, a blocked vendor, and an odd body", async () => {
      expect((await api.send("POST", "purchaseOrders", {})).status).toBe(400);
      expect(
        (await api.send("POST", "purchaseOrders", { vendorNumber: "V-9999" }))
          .status,
      ).toBe(400);
      expect(
        (
          await api.send("POST", "purchaseOrders", {
            vendorNumber: "V-0001",
            currencyCode: "EUR",
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await api.send("POST", "purchaseOrders", {
            vendorNumber: "V-0001",
            totalAmountIncludingTax: 1,
          })
        ).status,
      ).toBe(400);
      const vendor = await api.send("POST", "vendors", {
        displayName: "Blocked Ltd",
        blocked: "All",
      });
      expect(
        (
          await api.send("POST", "purchaseOrders", {
            vendorNumber: String(vendor.body.number),
          })
        ).status,
      ).toBe(400);
    });

    it("refuses lines with no item, an unknown item, a zero or negative quantity, or a wrong type", async () => {
      const order = await api.send("POST", "purchaseOrders", {
        vendorNumber: h.dataset.vendors[0]?.no,
      });
      const lines = `purchaseOrders(${String(order.body.id)})/purchaseOrderLines`;
      for (const body of [
        { quantity: 1 },
        { lineObjectNumber: "I-9999", quantity: 1 },
        { lineObjectNumber: item(0), quantity: 0 },
        { lineObjectNumber: item(0), quantity: -3 },
        { lineObjectNumber: item(0), quantity: "5" },
        { lineObjectNumber: item(0), quantity: 1, directUnitCost: -1 },
        { lineObjectNumber: item(0), quantity: 1, lineType: "Comment" },
        { lineObjectNumber: item(0), quantity: 1, netAmount: 1 },
      ]) {
        expect(
          (await api.send("POST", lines, body)).status,
          JSON.stringify(body),
        ).toBe(400);
      }
      expect(
        (
          await api.send("POST", "purchaseOrderLines", {
            lineObjectNumber: item(0),
            quantity: 1,
          })
        ).status,
      ).toBe(405);
      const missing = await api.send(
        "POST",
        "purchaseOrders(00000000-0000-4000-8000-000000000000)/purchaseOrderLines",
        { lineObjectNumber: item(0), quantity: 1 },
      );
      expect(missing.status).toBe(404);
    });
  });

  describe("receiveAndInvoice", () => {
    it("posts a receipt and an invoice, takes the order off the list, and moves the books", async () => {
      const vendor = h.dataset.vendors[3];
      const made = await api.send("POST", "purchaseOrders", {
        vendorNumber: vendor?.no,
      });
      const path = `purchaseOrders(${String(made.body.id)})`;
      const target = h.dataset.items[5];
      await api.send("POST", `${path}/purchaseOrderLines`, {
        lineObjectNumber: target?.no,
        quantity: 12,
        directUnitCost: 10,
      });
      const before = (
        await api.all(`items?$filter=number eq '${String(target?.no)}'`)
      )[0];
      const vendorBefore = (
        await api.get(
          `vendors(${String(vendor && (await api.all(`vendors?$filter=number eq '${vendor.no}'`))[0]?.id)})`,
        )
      ).body;

      const res = await api.send(
        "POST",
        `${path}/Microsoft.NAV.receiveAndInvoice`,
      );
      expect(res.status).toBe(204);
      expect(res.headers.get("x-mock-label")).toContain("Mock");

      expect((await api.get(path)).status).toBe(404);
      const receipts = await api.all(
        `purchaseReceipts?$filter=orderNumber eq '${String(made.body.number)}'`,
      );
      expect(receipts).toHaveLength(1);
      expect(
        await api.all(
          `purchaseReceipts(${String(receipts[0]?.id)})/purchaseReceiptLines`,
        ),
      ).toHaveLength(1);
      const invoices = await api.all(
        `purchaseInvoices?$filter=purchaseOrderNumber eq '${String(made.body.number)}'`,
      );
      expect(invoices[0]).toMatchObject({
        totalAmountIncludingTax: 120,
        status: "Open",
      });
      const after = (
        await api.all(`items?$filter=number eq '${String(target?.no)}'`)
      )[0];
      expect(Number(after?.inventory) - Number(before?.inventory)).toBe(12);
      const vendorAfter = (await api.get(`vendors(${String(vendorBefore.id)})`))
        .body;
      expect(
        Number(vendorAfter.balance) - Number(vendorBefore.balance),
      ).toBeCloseTo(120, 2);
    });

    it("refuses an order with no lines, one already posted, an unknown one, and another method", async () => {
      const empty = await api.send("POST", "purchaseOrders", {
        vendorNumber: h.dataset.vendors[0]?.no,
      });
      const action = (id: unknown): string =>
        `purchaseOrders(${String(id)})/Microsoft.NAV.receiveAndInvoice`;
      expect((await api.send("POST", action(empty.body.id))).status).toBe(400);
      const open = h.dataset.purchaseOrders.find((p) => p.status === "open");
      const row = (
        await api.all(`purchaseOrders?$filter=number eq '${String(open?.no)}'`)
      )[0];
      expect((await api.send("GET", action(row?.id))).status).toBe(405);
      expect((await api.send("POST", action(row?.id))).status).toBe(204);
      expect((await api.send("POST", action(row?.id))).status).toBe(404);
      expect(
        (await api.send("POST", action("00000000-0000-4000-8000-000000000000")))
          .status,
      ).toBe(404);
      expect(
        (
          await api.send(
            "POST",
            `salesOrders(${String(row?.id)})/Microsoft.NAV.receiveAndInvoice`,
          )
        ).status,
      ).toBe(404);
    });
  });

  describe("everything else stays read-only, as in API v2.0", () => {
    it("refuses a write to a resource that has no write path, with a 405 that says what it allows", async () => {
      const receipt = (await api.all("purchaseReceipts"))[0];
      const order = (await api.all("salesOrders"))[0];
      const item = (await api.all("items"))[0];
      const attempts: [string, string, unknown][] = [
        ["POST", "purchaseReceipts", { vendorNumber: "V-0001" }],
        [
          "PATCH",
          `purchaseReceipts(${String(receipt?.id)})`,
          { postingDate: "2026-01-01" },
        ],
        ["POST", "salesOrders", { customerNumber: "C-0001" }],
        ["PATCH", `salesOrders(${String(order?.id)})`, { status: "Open" }],
        ["PATCH", `items(${String(item?.id)})`, { inventory: 99999 }],
        ["POST", "items", { displayName: "x" }],
        ["POST", "vendorBankAccounts", { iban: "ZZ" }],
        ["PATCH", `salesInvoices(${String(order?.id)})`, {}],
        ["DELETE", `customers(${String(item?.id)})`, undefined],
        ["POST", "companies", {}],
      ];
      for (const [method, path, body] of attempts) {
        const res = await api.send(method, path, body, { "If-Match": "*" });
        expect([404, 405], `${method} ${path}`).toContain(res.status);
        expect(res.body, `${method} ${path}`).toMatchObject({
          error: { code: expect.any(String) as string },
        });
      }
      const post = await api.send("POST", "purchaseReceipts", {});
      expect(post.status).toBe(405);
      expect(post.headers.get("allow")).toBe("GET");
      const after = (await api.all("items"))[0];
      expect(after?.inventory).toBe(item?.inventory);
    });
  });
});
