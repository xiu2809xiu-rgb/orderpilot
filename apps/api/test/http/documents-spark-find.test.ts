import {
  documentListSchema,
  documentPath,
  documentSearchSchema,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DocumentSparkReadService } from "../../src/modules/documents/document-spark-read.service.js";
import { auditEvents, call } from "../support/auth.js";
import type { CabinetDocument, Visitor } from "../support/cabinet.js";
import { DOCUMENTS_PATH } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import {
  decideType,
  HALVORN,
  paidTo,
  QUILLON,
  SAMPLE_CABINET,
  visitorWith,
} from "../support/sample-cabinet.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// Synthetic data only. What Spark's gate finds is held beside what the Documents
// page lists for the same filters, on the real database, so that the button
// under an answer opens the papers that the answer named (P-97, ADR 0133).

const EVERY_NAME = SAMPLE_CABINET.map((document) => document.fileName);
/** How many papers the gate names. It says how many there are as well. */
const NAMED = 5;

describe("what Spark finds among a person's documents (P-97, ADR 0133)", () => {
  let t: TestApp;
  let me: Visitor;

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
    const visitor = await visitorWith(t, SAMPLE_CABINET);
    const [, proforma = ""] = visitor.ids;
    await paidTo(t, HALVORN, proforma, visitor.userId);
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
    "finds by %s the papers that stand first on the page, in the same order",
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
      const first = page.data.slice(0, NAMED);
      expect(found.papers.map(({ id }) => id)).toEqual(
        first.map(({ id }) => id),
      );
      expect(found.papers.map(({ foundParts }) => foundParts)).toEqual(
        first.map(({ foundParts }) => foundParts),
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

  // A photo that nobody has read yet files no number: its name is all there is.
  it.each([
    ["a PO number", "PO 4500123.png", "PO 4500723"],
    ["a PO number in one word", "PO 4500123.png", "PO-4500723"],
    ["a part number", "HX-MK-750B.png", "HX-MK-705B"],
  ])(
    "finds what comes close to %s that only the name of a file holds",
    async (_, fileName, search) => {
      const visitor = await visitorWith(t, [{ fileName }]);
      const found = await gateFinds(visitor, { search });
      expect(found).toMatchObject({
        kind: "found",
        matched: 1,
        close: true,
        papers: [{ name: fileName }],
      });
    },
  );

  // The labels of nearly every paper hold a "PO".
  it.each(["PO 9999999", "PO-9999999", "PO 98", "P.O. 999"])(
    "does not take papers for close to %s that share no more than the PO with it",
    async (search) => {
      expect(await gateFinds(me, { search })).toMatchObject({
        kind: "nothing",
      });
      expect((await pageLists(me, { search })).meta).toMatchObject({
        total: 0,
        close: false,
      });
    },
  );

  describe("by a PO number in the form of the sample orders, where those of one customer begin alike", () => {
    let theirs: Visitor;
    beforeAll(async () => {
      const po = (poNumber: string): CabinetDocument => ({
        fileName: `${poNumber.slice(3).toLowerCase()}.pdf`,
        type: "CUSTOMER_PO",
        fields: { poNumber, customerName: QUILLON },
      });
      theirs = await visitorWith(t, [
        po("PO-BD-4380"),
        po("PO-BD-4217"),
        po("PO-LK-4462"),
        po("PO-PK-4405"),
      ]);
    });

    it.each<[string, string, readonly string[]]>([
      ["another number of that customer", "PO-BD-4999", []],
      ["another one without its marks", "pobd4999", []],
      ["another number of a second customer", "PO-LK-4999", []],
      ["another number of a third", "PO-PK-4111", []],
      ["two digits that changed places", "PO-BD-3480", ["bd-4380.pdf"]],
      ["the same without its marks", "pobd3480", ["bd-4380.pdf"]],
      ["one wrong digit", "PO-LK-4467", ["lk-4462.pdf"]],
      ["two wrong digits", "PO-PK-4411", ["pk-4405.pdf"]],
    ])(
      "takes for close to %s no paper that is more than two characters away",
      async (_, search, names) => {
        const page = await pageLists(theirs, { search });
        expect(page.data.map((row) => row.name)).toEqual(names);
        expect(page.meta).toMatchObject({
          total: names.length,
          close: names.length > 0,
        });
        const found = await gateFinds(theirs, { search });
        expect(found.kind).toBe(names.length > 0 ? "found" : "nothing");
      },
    );
  });

  it("does not take for close a longer number of which only the beginning is right", async () => {
    expect((await pageLists(me, { search: "PO 4500999" })).meta).toMatchObject({
      total: 0,
      close: false,
    });
  });

  it("names the parts that a mistyped one was found by", async () => {
    const found = await gateFinds(me, { search: "HX-MK-705B" });
    expect(found.kind === "found" && found.papers).toHaveLength(3);
    if (found.kind !== "found") return;
    for (const paper of found.papers) {
      expect(paper.foundParts, paper.name).toEqual(["HX-MK-750B"]);
    }
  });

  it("gives the newest five of more, and how many there are", async () => {
    const visitor = await visitorWith(
      t,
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
      page.data.slice(0, NAMED).map(({ id }) => id),
    );
  });

  describe("when nothing matches", () => {
    it("says how much there was to look through, what is still being read and what waits for its type", async () => {
      expect(await gateFinds(me, { search: "zebra" })).toEqual({
        kind: "nothing",
        documents: SAMPLE_CABINET.length,
        reading: 1,
        // The air waybill has no type decided either, and nothing more would be known of it.
        typeOpen: 1,
      });
    });

    it("counts as waiting for its type only what files no number and no company for want of it", async () => {
      const visitor = await visitorWith(t, [
        { fileName: "an invoice, it seems.pdf", type: "SALES_INVOICE" },
        { fileName: "of no kind it knows.pdf", type: "OTHER" },
        // None of these waits for a person to say what it is.
        { fileName: "an air waybill.pdf", type: "AWB" },
        {
          fileName: "its fields are being read.pdf",
          type: "CUSTOMER_PO",
          status: "EXTRACTING",
        },
        {
          fileName: "with a company.pdf",
          type: "CUSTOMER_PO",
          fields: { customerName: QUILLON },
        },
        {
          fileName: "with a PO number.pdf",
          type: "CUSTOMER_PO",
          fields: { poNumber: "PO-4500123" },
        },
        {
          fileName: "with a number of its own.pdf",
          type: "PACKING_LIST",
          fields: { packingListNumber: "PK-5512" },
        },
        { fileName: "said to be a packing list.pdf", type: "PACKING_LIST" },
      ]);
      const said = visitor.ids.at(-1) ?? "";
      await decideType(t, "PACKING_LIST", said, visitor.userId);
      expect(await gateFinds(visitor, { search: "zebra" })).toEqual({
        kind: "nothing",
        documents: 8,
        reading: 1,
        typeOpen: 2,
      });
    });

    it("says that there is nothing to look through", async () => {
      expect(await gateFinds(await visitorWith(t, []), {})).toEqual({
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
      await visitorWith(t, [{ fileName: "theirs.pdf", ...paper }]);
      const visitor = await visitorWith(t, []);
      for (const query of ASKED) {
        expect(await gateFinds(visitor, query), JSON.stringify(query)).toEqual(
          NOTHING,
        );
      }
    });

    it("a deleted upload", async () => {
      const visitor = await visitorWith(t, [
        { fileName: "gone.pdf", ...paper },
      ]);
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
      const visitor = await visitorWith(t, [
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
      const visitor = await visitorWith(t, [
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
