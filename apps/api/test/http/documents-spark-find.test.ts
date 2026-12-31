import {
  documentListSchema,
  documentPath,
  documentSearchSchema,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { DocumentFilingService } from "../../src/modules/documents/document-filing.service.js";
import { DocumentSparkReadService } from "../../src/modules/documents/document-spark-read.service.js";
import { auditEvents, call } from "../support/auth.js";
import {
  putInCabinet,
  visitorOf,
  type CabinetDocument,
  type Visitor,
} from "../support/cabinet.js";
import { DOCUMENTS_PATH, prismaOf } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// Synthetic data only. What Spark's gate finds is held beside what the Documents
// page lists for the same filters, on the real database, so that the button
// under an answer opens the papers that the answer named (P-97, ADR 0133).

const QUILLON = "Quillon Trading Pte Ltd";
const HALVORN = "Halvorn Devices";

/** Newest first, as the cabinet lists them. */
const CABINET: readonly CabinetDocument[] = [
  {
    fileName: "scan_0031.pdf",
    type: "CUSTOMER_PO",
    fields: {
      poNumber: "PO-4500123",
      customerName: QUILLON,
      customerNumber: "C-0036",
      poDate: "2 Dec 2026",
      total: "12,500.00",
      currency: "USD",
    },
    parts: ["HX-MK-750B", "HX-MS-310"],
    confirmed: true,
    status: "CONFIRMED",
    orderNo: "SO-20261202-0001",
  },
  {
    fileName: "proforma.pdf",
    type: "PROFORMA_INVOICE",
    fields: {
      piNumber: "PI-7731",
      poNumber: "BC/2026/77",
      customerName: "Spectra Innovations",
      piDate: "5 Dec 2026",
    },
    parts: ["HX-MK-750B"],
  },
  {
    fileName: "december.pdf",
    type: "SALES_INVOICE",
    fields: {
      invoiceNumber: "88020",
      poNumber: "4500123",
      customerName: QUILLON,
      invoiceDate: "12 Dec 2026",
    },
    parts: ["CB-USB4-1M"],
  },
  {
    fileName: "scan-0032.pdf",
    type: "PACKING_LIST",
    fields: {
      packingListNumber: "PK-5512",
      poNumber: "PO 4500123",
      customerName: QUILLON,
      packingListDate: "14 Dec 2026",
    },
    parts: ["HX-MK-750B"],
  },
  {
    fileName: "barrow.pdf",
    type: "PACKING_LIST",
    fields: {
      packingListNumber: "PK-9001",
      poNumber: "PO-7700412",
      customerName: "Barrow Components",
      packingListDate: "3 Nov 2026",
    },
    parts: ["CB-USB4-1M"],
  },
  { fileName: "618-55512345.pdf", type: "AWB" },
  { fileName: "just came in.pdf", status: "READING" },
  // Read as an invoice, and nobody has said so yet: it files no number and no company.
  { fileName: "what is it.pdf", type: "SALES_INVOICE" },
];
const EVERY_NAME = CABINET.map((document) => document.fileName);

describe("what Spark finds among a person's documents (P-97, ADR 0133)", () => {
  let t: TestApp;
  let me: Visitor;

  /** A new visitor with these documents, the first one the newest, all of them stated to be synthetic. */
  async function visitorWith(
    documents: readonly CabinetDocument[],
  ): Promise<Visitor & { readonly ids: readonly string[] }> {
    const visitor = await visitorOf(t, "SUPPORT");
    const ids: string[] = [];
    for (const [at, document] of documents.entries()) {
      ids.push(
        await putInCabinet(t, visitor, {
          attested: true,
          minutesAgo: at + 1,
          ...document,
        }),
      );
    }
    return { ...visitor, ids };
  }

  /** A person said that this PI asks to be paid to a vendor: the vendor's name is filed for it (ADR 0113). */
  async function paidTo(vendorName: string, documentId: string, by: string) {
    const decided = { decidedById: by, decidedAt: new Date() };
    const none = "NONE";
    await prismaOf(t).documentClassification.create({
      data: {
        documentId,
        runNo: 1,
        mock: true,
        model: "mock",
        promptVersion: "fixture/1",
        type: "PROFORMA_INVOICE",
        certainty: "clear",
        confidence: 0.95,
        reasons: [],
        evidence: "exact",
        segmentIds: [],
        decidedType: "PROFORMA_INVOICE",
        ...decided,
      },
    });
    await prismaOf(t).documentPayee.create({
      data: {
        documentId,
        issuer: "VENDOR",
        vendorNo: "V-0001",
        vendorName,
        ways: { bankAccountNo: none, swiftCode: none, iban: none },
        sealed: { bankAccountNo: null, swiftCode: null, iban: null },
        ...decided,
      },
    });
    const filings = t.app.get(DocumentFilingService);
    await t.app.get(Database).transaction(() => filings.refresh(documentId));
  }

  /** What the gate finds for a visitor, by the same words that the page's address holds. */
  const gateFinds = (visitor: Visitor, query: Record<string, string>) =>
    t.app.get(DocumentSparkReadService).find(
      {
        userId: visitor.userId,
        role: "SUPPORT",
        displayName: "Support",
        demo: true,
        sessionId: visitor.familyId,
      },
      documentSearchSchema.parse(query),
      "trace-spark-find",
    );

  async function pageLists(visitor: Visitor, query: Record<string, string>) {
    const res = await call(
      t,
      visitor.browser,
      "get",
      `${DOCUMENTS_PATH}?${new URLSearchParams(query).toString()}`,
    );
    expect(res.status, res.text).toBe(200);
    return documentListSchema.parse(res.body);
  }

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    const visitor = await visitorWith(CABINET);
    const [, proforma = ""] = visitor.ids;
    await paidTo(HALVORN, proforma, visitor.userId);
    me = visitor;
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  const OF_THE_PO = ["scan_0031.pdf", "december.pdf", "scan-0032.pdf"];
  const WITH_THE_PART = ["scan_0031.pdf", "proforma.pdf", "scan-0032.pdf"];

  it.each<[string, Record<string, string>, readonly string[]]>([
    ["nothing at all", {}, EVERY_NAME],
    ["a customer's name", { search: "Quillon" }, OF_THE_PO],
    ["a vendor's name", { search: "Halvorn" }, ["proforma.pdf"]],
    ["a customer's number", { search: "C-0036" }, ["scan_0031.pdf"]],
    ["a PO number as it is printed", { search: "PO-4500123" }, OF_THE_PO],
    ["a PO number with a blank", { search: "PO 4500123" }, OF_THE_PO],
    ["a PO number with dots", { search: "P.O. 4500123" }, OF_THE_PO],
    ["a PO number in one word", { search: "po4500123" }, OF_THE_PO],
    ["a PO number without PO", { search: "4500123" }, OF_THE_PO],
    ["a paper's own number", { search: "pk5512" }, ["scan-0032.pdf"]],
    ["a part number", { search: "HX-MK-750B" }, WITH_THE_PART],
    ["an order's number", { search: "SO-20261202-0001" }, ["scan_0031.pdf"]],
    ["the name of a file", { search: "just came" }, ["just came in.pdf"]],
    ["a type", { type: "PACKING_LIST" }, ["scan-0032.pdf", "barrow.pdf"]],
    ["a type whose fields nobody reads", { type: "AWB" }, ["618-55512345.pdf"]],
    ["a state", { state: "reading" }, ["just came in.pdf"]],
    [
      "a first day, itself included",
      { documentDateFrom: "2026-12-12" },
      ["december.pdf", "scan-0032.pdf"],
    ],
    [
      "a last day, itself included",
      { documentDateTo: "2026-12-02" },
      ["scan_0031.pdf", "barrow.pdf"],
    ],
    [
      "all of them together",
      {
        search: "Quillon 4500123",
        type: "PACKING_LIST",
        state: "needs_review",
        documentDateFrom: "2026-12-01",
        documentDateTo: "2026-12-31",
      },
      ["scan-0032.pdf"],
    ],
  ])(
    "finds by %s the papers that the page lists, in the same order",
    async (_, query, names) => {
      const found = await gateFinds(me, query);
      const page = await pageLists(me, query);
      expect(page.data.map((row) => row.name)).toEqual(names);
      expect(found).toMatchObject({
        kind: "found",
        matched: names.length,
        close: false,
      });
      if (found.kind !== "found") return;
      expect(found.papers.map(({ id }) => id)).toEqual(
        page.data.map(({ id }) => id),
      );
      expect(found.papers.map(({ foundParts }) => foundParts)).toEqual(
        page.data.map(({ foundParts }) => foundParts),
      );
    },
  );

  it.each([
    ["a part number with two digits swapped", "HX-MK-705B", WITH_THE_PART],
    ["a part number with one wrong letter", "HX-MK-750D", WITH_THE_PART],
    ["a part number with a digit left out", "HX-MK-70B", WITH_THE_PART],
    ["a PO number that is one digit off", "PO 4500723", OF_THE_PO],
    ["a company that is spelt wrong", "Quilon", OF_THE_PO],
  ])(
    "finds what comes close to %s through pg_trgm, says so, and puts it in the page's order",
    async (_, search, names) => {
      const found = await gateFinds(me, { search });
      const page = await pageLists(me, { search });
      expect(page.meta).toMatchObject({ total: names.length, close: true });
      expect(found).toMatchObject({
        kind: "found",
        matched: names.length,
        close: true,
      });
      if (found.kind !== "found") return;
      expect(found.papers.map(({ name }) => name).sort()).toEqual(
        [...names].sort(),
      );
      expect(found.papers.map(({ id }) => id)).toEqual(
        page.data.map(({ id }) => id),
      );
    },
  );

  it("names the parts that a mistyped one was found by", async () => {
    const found = await gateFinds(me, { search: "HX-MK-705B" });
    expect(found.kind === "found" && found.papers).toHaveLength(3);
    if (found.kind !== "found") return;
    for (const paper of found.papers) {
      expect(paper.foundParts, paper.name).toEqual(["HX-MK-750B"]);
    }
  });

  it("gives the newest eight of more, and how many there are", async () => {
    const visitor = await visitorWith(
      Array.from({ length: 10 }, (_, at) => ({
        fileName: `paper ${String(at)}.pdf`,
        type: "PACKING_LIST",
        fields: {
          packingListNumber: `PK-${String(at)}`,
          customerName: QUILLON,
        },
      })),
    );
    const found = await gateFinds(visitor, { search: "Quillon" });
    const page = await pageLists(visitor, { search: "Quillon" });
    expect(page.data).toHaveLength(10);
    expect(found).toMatchObject({ kind: "found", matched: 10, close: false });
    if (found.kind !== "found") return;
    expect(found.papers.map(({ id }) => id)).toEqual(
      page.data.slice(0, 8).map(({ id }) => id),
    );
  });

  describe("when nothing matches", () => {
    it("says how much there was to look through, what is still being read and what waits for its type", async () => {
      expect(await gateFinds(me, { search: "zebra" })).toEqual({
        kind: "nothing",
        documents: CABINET.length,
        reading: 1,
        // The air waybill has no type decided either, and nothing more would be known of it.
        typeOpen: 1,
      });
    });

    it("says that there is nothing to look through", async () => {
      expect(await gateFinds(await visitorWith([]), {})).toEqual({
        kind: "nothing",
        documents: 0,
        reading: 0,
        typeOpen: 0,
      });
    });
  });

  describe("what it never tells of", () => {
    const paper = {
      type: "PACKING_LIST",
      fields: { packingListNumber: "PK-5512", customerName: QUILLON },
      parts: ["HX-MK-750B"],
    } as const satisfies Partial<CabinetDocument>;
    const NOTHING = { kind: "nothing", documents: 0, reading: 0, typeOpen: 0 };
    const ASKED: readonly Record<string, string>[] = [
      {},
      { search: "Quillon" },
      { search: "Quilon" },
      { search: "HX-MK-750B" },
      { search: "HX-MK-705B" },
      { type: "PACKING_LIST" },
      { state: "needs_review" },
    ];

    it("another visitor's upload, by no filter, no close match and no count", async () => {
      await visitorWith([{ fileName: "theirs.pdf", ...paper }]);
      const visitor = await visitorWith([]);
      for (const query of ASKED) {
        expect(await gateFinds(visitor, query), JSON.stringify(query)).toEqual(
          NOTHING,
        );
      }
    });

    it("a deleted upload", async () => {
      const visitor = await visitorWith([{ fileName: "gone.pdf", ...paper }]);
      const [id = ""] = visitor.ids;
      const res = await call(t, visitor.browser, "delete", documentPath(id), {
        csrf: true,
      });
      expect(res.status, res.text).toBe(200);
      for (const query of ASKED) {
        expect(await gateFinds(visitor, query), JSON.stringify(query)).toEqual(
          NOTHING,
        );
      }
    });

    it("an upload that nobody stated to be synthetic, which the page still lists to the person", async () => {
      const visitor = await visitorWith([
        { fileName: "real.pdf", ...paper, attested: false },
        { fileName: "real and open.pdf", type: "OTHER", attested: false },
        {
          fileName: "real and new.pdf",
          status: "READING",
          attested: false,
        },
      ]);
      for (const query of ASKED) {
        expect(await gateFinds(visitor, query), JSON.stringify(query)).toEqual(
          NOTHING,
        );
      }
      expect((await pageLists(visitor, {})).meta.total).toBe(3);
    });

    it("that an exact match exists which it may not name: what it may name then only comes close", async () => {
      const visitor = await visitorWith([
        { fileName: "real.pdf", ...paper, attested: false },
        { fileName: "synthetic.pdf", ...paper, parts: ["HX-MK-750D"] },
      ]);
      const found = await gateFinds(visitor, { search: "HX-MK-750B" });
      expect(found).toMatchObject({
        kind: "found",
        matched: 1,
        close: true,
        papers: [{ name: "synthetic.pdf" }],
      });
    });
  });

  it("writes how many papers it named, and no word of what was asked or found", async () => {
    const before = (await auditEvents(t)).length;
    await gateFinds(me, { search: "Quillon" });
    const [event, ...more] = (await auditEvents(t)).slice(before);
    expect(more).toEqual([]);
    expect(event).toMatchObject({
      action: "spark.document.listed",
      entityType: "User",
      entityId: me.userId,
      changes: { count: 3, demoSession: true },
    });
    expect(JSON.stringify(event)).not.toContain("Quillon");
  });
});
