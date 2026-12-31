import {
  DEFAULT_ROLE_PERMISSIONS,
  documentChoicesResponseSchema,
  documentListSchema,
  documentPath,
  errorEnvelopeSchema,
  ROLES,
  type Role,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  auditEvents,
  call,
  demoSignIn,
  emailForRole,
} from "../support/auth.js";
import {
  putInCabinet,
  visitorOf,
  type CabinetDocument,
  type Visitor,
} from "../support/cabinet.js";
import { DOCUMENTS_PATH, prismaOf } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// Synthetic data only. The documents are stored straight into a visitor's scope
// and filed by the app's own writer. A document that goes the whole way, from
// its upload to its order, is in documents-filing.test.ts.

const FILTERS_PATH = `${DOCUMENTS_PATH}/filters`;
const QUILLON = "Quillon Trading Pte Ltd";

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
      poNumber: "PO-4500123",
      customerName: QUILLON,
      piDate: "5 Dec 2026",
      total: "12,500.00",
      currency: "USD",
    },
    parts: ["HX-MK-750B"],
  },
  {
    fileName: "december.pdf",
    type: "SALES_INVOICE",
    fields: {
      invoiceNumber: "88020",
      poNumber: "BC/2026/77",
      customerName: "Barrow 100% Cables",
      invoiceDate: "12 Dec 2026",
      total: "980.00",
      currency: "USD",
    },
    parts: ["CB-USB4-1M"],
  },
  {
    fileName: "scan-0031.pdf",
    type: "PACKING_LIST",
    fields: {
      packingListNumber: "PK-5512",
      poNumber: "BC/2026/77",
      customerName: "Barrow 100 Cables",
      packingListDate: "14 Dec 2026",
    },
    parts: ["CB-USB4-1M"],
  },
  { fileName: "618-55512345.pdf", type: "AWB" },
  { fileName: "shipping costs.pdf", type: "OTHER" },
  { fileName: "trading quillon.pdf" },
];

describe("the document cabinet (P-92 step 2, ADR 0130)", () => {
  let t: TestApp;
  let me: Visitor;

  const accountOf = async (role: Role) =>
    prismaOf(t).user.findFirstOrThrow({
      where: { email: await emailForRole(role) },
    });

  /** A new visitor with these documents, the first one the newest. */
  async function visitorWith(
    documents: readonly CabinetDocument[],
    role: Role = "SUPPORT",
  ): Promise<Visitor> {
    const visitor = await visitorOf(t, role);
    for (const [at, document] of documents.entries()) {
      await putInCabinet(t, visitor, { minutesAgo: at + 1, ...document });
    }
    return visitor;
  }

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    const logistics = await accountOf("LOGISTICS");
    me = await visitorWith(
      CABINET.map((document) =>
        document.type === "AWB"
          ? { ...document, storedBy: logistics.id }
          : document,
      ),
    );
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  const ask = (visitor: Visitor, query: Record<string, string>) =>
    call(
      t,
      visitor.browser,
      "get",
      `${DOCUMENTS_PATH}?${new URLSearchParams(query).toString()}`,
    );

  /** The page that a query finds, read with the contract's own schema. */
  async function found(visitor: Visitor, query: Record<string, string>) {
    const res = await ask(visitor, query);
    expect(res.status, res.text).toBe(200);
    const { data, meta } = documentListSchema.parse(res.body);
    return {
      names: data.map((row) => row.name),
      data,
      meta,
      raw: res.text,
    };
  }
  const search = (typed: string, visitor = me) =>
    found(visitor, { search: typed });

  describe("who may ask, and for what", () => {
    it("answers the filters' choices with 401 to nobody, and with an audited 403 to a role without documents.read", async () => {
      const nobody = await call(t, null, "get", FILTERS_PATH);
      expect(nobody.status).toBe(401);
      errorEnvelopeSchema.parse(nobody.body);
      const refused = ROLES.filter(
        (role) => !DEFAULT_ROLE_PERMISSIONS[role].includes("documents.read"),
      );
      expect(refused).toContain("SYSTEM_ADMIN");
      for (const role of refused) {
        const before = (await auditEvents(t)).length;
        const res = await call(
          t,
          await demoSignIn(t, role),
          "get",
          FILTERS_PATH,
        );
        expect(res.status, role).toBe(403);
        const events = (await auditEvents(t)).slice(before);
        expect(
          events.filter((event) => event.action === "auth.permission.refused"),
          role,
        ).toHaveLength(1);
      }
    });

    it.each([
      ["one letter", { search: "p" }],
      ["one letter among blanks", { search: "  p " }],
      ["an unknown type", { type: "INVOICE" }],
      ["an unknown role", { storedBy: "SUPPLIER" }],
      ["a day that is none", { documentDateFrom: "2026-02-30" }],
      ["a PO number of marks alone", { poNo: "--" }],
      ["a NUL character in the search", { search: "a\u0000b" }],
      ["a NUL character in a filter", { company: "a\u0000b" }],
    ])("refuses %s with 400 in the one envelope", async (_, query) => {
      const res = await ask(me, query);
      expect(res.status).toBe(400);
      expect(errorEnvelopeSchema.parse(res.body).error.code).toBe(
        "VALIDATION_FAILED",
      );
    });
  });

  describe("what holds what was typed", () => {
    it.each<[string, string, readonly string[]]>([
      ["a file name", "december", ["december.pdf"]],
      [
        "a file name with a mark that it does not have",
        "Decem-ber",
        ["december.pdf"],
      ],
      ["a company", "Quillon Trading Pte", ["scan_0031.pdf", "proforma.pdf"]],
      ["a customer number", "c-0036", ["scan_0031.pdf"]],
      ["a customer number without its mark", "C0036", ["scan_0031.pdf"]],
      [
        "a PO number, on the PI that quotes it too",
        "4500123",
        ["scan_0031.pdf", "proforma.pdf"],
      ],
      [
        "a PO number with other marks",
        "bc 2026-77",
        ["december.pdf", "scan-0031.pdf"],
      ],
      ["the number of a document", "7731", ["proforma.pdf"]],
      [
        "the number of a document without its marks",
        "pk5512",
        ["scan-0031.pdf"],
      ],
      ["an order", "so-20261202-0001", ["scan_0031.pdf"]],
      ["an order without its marks", "SO202612020001", ["scan_0031.pdf"]],
      ["the word for a type", "packing list", ["scan-0031.pdf"]],
      ["a part number", "HX-MS-310", ["scan_0031.pdf"]],
      [
        "a part number without its marks, and only the start of it",
        "hxmk75",
        ["scan_0031.pdf", "proforma.pdf"],
      ],
      ["the end of a part number", "750b", ["scan_0031.pdf", "proforma.pdf"]],
      [
        "the two letters that a part number begins with",
        "hx",
        ["scan_0031.pdf", "proforma.pdf"],
      ],
    ])("finds a document by %s", async (_, typed, names) => {
      const page = await search(typed);
      expect(page.names).toEqual(names);
      expect(page.meta).toMatchObject({ total: names.length, close: false });
    });

    it.each<[string, string, readonly string[]]>([
      ["in another order", "invoice barrow", ["december.pdf"]],
      ["in the plural", "Barrow invoices", ["december.pdf"]],
      [
        "with little words between them",
        "all documents of Quillon",
        ["scan_0031.pdf", "proforma.pdf", "trading quillon.pdf"],
      ],
      [
        "by what people call a type",
        "Barrow commercial invoice",
        ["december.pdf"],
      ],
      ["by the short name of a type", "PI 4500123", ["proforma.pdf"]],
      ["by the same with dots", "P.I. 4500123", ["proforma.pdf"]],
      ["by the short name of several", "PLs Barrow", ["scan-0031.pdf"]],
      ["with an apostrophe", "Quillon's PI", ["proforma.pdf"]],
      [
        "by the word before a number",
        "PO number 4500123",
        ["scan_0031.pdf", "proforma.pdf"],
      ],
      [
        "by that word with dots",
        "P.O. 4500123",
        ["scan_0031.pdf", "proforma.pdf"],
      ],
      [
        "by the same with no blank before the number",
        "PO No.4500123",
        ["scan_0031.pdf", "proforma.pdf"],
      ],
      [
        "by the word before a number that the papers quote without it",
        "PO BC/2026/77",
        ["december.pdf", "scan-0031.pdf"],
      ],
      [
        "by the same as one word",
        "PO-BC/2026/77",
        ["december.pdf", "scan-0031.pdf"],
      ],
      [
        "by the same with blanks in the number",
        "P.O. bc 2026 77",
        ["december.pdf", "scan-0031.pdf"],
      ],
      [
        "by the same beside a company",
        "Barrow PO BC/2026/77",
        ["december.pdf", "scan-0031.pdf"],
      ],
      ["by the word order, for a PO", "Quillon orders", ["scan_0031.pdf"]],
      ["by a type nobody reads fields of", "air waybill", ["618-55512345.pdf"]],
    ])("finds the words %s", async (_, typed, names) => {
      const page = await search(typed);
      expect(page.names).toEqual(names);
      expect(page.meta).toMatchObject({ total: names.length, close: false });
    });

    it("prefers what holds all of it in one piece, and then finds no more than that", async () => {
      expect((await search("trading quillon")).names).toEqual([
        "trading quillon.pdf",
      ]);
      expect((await search("quillon trading")).names).toEqual([
        "scan_0031.pdf",
        "proforma.pdf",
      ]);
    });

    it("finds every paper of a PO number, whether it prints PO before it or not", async () => {
      const papers: readonly CabinetDocument[] = [
        {
          fileName: "the po.pdf",
          type: "CUSTOMER_PO",
          fields: { poNumber: "PO-88-1234" },
        },
        {
          fileName: "its invoice.pdf",
          type: "SALES_INVOICE",
          fields: { invoiceNumber: "5501", poNumber: "88 1234" },
        },
        {
          fileName: "its packing list.pdf",
          type: "PACKING_LIST",
          fields: { poNumber: "881234" },
        },
        // Neither number is its PO number.
        {
          fileName: "another.pdf",
          type: "SALES_INVOICE",
          fields: { invoiceNumber: "881234", poNumber: "PO-70" },
          parts: ["88-1234"],
        },
      ];
      const visitor = await visitorWith(papers);
      const names = papers.slice(0, 3).map((paper) => paper.fileName);
      for (const typed of ["PO 88-1234", "PO-881234", "order 881234"]) {
        const page = await search(typed, visitor);
        expect(page.names, typed).toEqual(names);
        expect(page.meta, typed).toMatchObject({ close: false });
      }
    });

    it("takes two letters only where a word or a number begins: PI is no part of shipping, nor MK of HX-MK-750B", async () => {
      expect((await search("pi")).names).toEqual(["proforma.pdf"]);
      expect((await search("ship")).names).toEqual(["shipping costs.pdf"]);
      expect((await search("mk")).meta.total).toBe(0);
    });

    it("takes a part of a customer number, but two letters only where it begins", async () => {
      const visitor = await visitorWith([
        {
          fileName: "own.pdf",
          type: "CUSTOMER_PO",
          fields: { customerNumber: "SGX-0036" },
          confirmed: true,
        },
      ]);
      expect((await search("gx-0036", visitor)).names).toEqual(["own.pdf"]);
      expect((await search("sg", visitor)).names).toEqual(["own.pdf"]);
      expect((await search("gx", visitor)).meta.total).toBe(0);
    });

    it("does not find everything by a single character with a mark beside it", async () => {
      for (const typed of ["q.", "#5"]) {
        expect((await search(typed)).meta, typed).toMatchObject({
          total: 0,
          close: false,
        });
      }
    });

    it("knows where a word begins, whatever mark stands before it", async () => {
      const files = [
        "zq one.pdf",
        "a zq.pdf",
        "a-zq.pdf",
        "a_zq.pdf",
        "a.zq.pdf",
        "a/zq.pdf",
        "a(zq).pdf",
        "a[zq].pdf",
        "a#zq.pdf",
        "a+zq.pdf",
      ];
      const visitor = await visitorWith(
        [...files, "azq.pdf"].map((fileName) => ({ fileName })),
      );
      expect((await search("zq", visitor)).names).toEqual(files);
    });

    it("takes % and _ for the marks they are", async () => {
      expect((await search("100%")).names).toEqual(["december.pdf"]);
      expect((await search("scan_0031")).names).toEqual(["scan_0031.pdf"]);
      expect((await search("%%")).meta).toMatchObject({
        total: 0,
        close: false,
      });
    });

    it("never finds a document by its amount", async () => {
      for (const typed of ["12500", "12,500.00", "980.00"]) {
        expect((await search(typed)).meta, typed).toMatchObject({
          total: 0,
          close: false,
        });
      }
    });

    it("names the part numbers that brought a document up, and none when it came up by something else", async () => {
      const byPart = await search("hx-m");
      expect(byPart.data.map((row) => row.foundParts)).toEqual([
        ["HX-MK-750B", "HX-MS-310"],
        ["HX-MK-750B"],
      ]);
      const byCompany = await search("quillon trading");
      expect(byCompany.data.map((row) => row.foundParts)).toEqual([[], []]);
    });

    it("names three part numbers at most, by the alphabet", async () => {
      const visitor = await visitorWith([
        {
          fileName: "many.pdf",
          type: "CUSTOMER_PO",
          parts: ["ZZ-30", "ZZ-10", "ZZ-40", "ZZ-20"],
        },
      ]);
      expect((await search("zz-", visitor)).data[0]?.foundParts).toEqual([
        "ZZ-10",
        "ZZ-20",
        "ZZ-30",
      ]);
    });
  });

  describe("what only comes close", () => {
    it.each(["HX-MK-750D", "hx mk 750d"])(
      "finds a part number with one wrong character, says that it only comes close, and names the real one: %s",
      async (typed) => {
        const page = await search(typed);
        expect([...page.names].sort()).toEqual([
          "proforma.pdf",
          "scan_0031.pdf",
        ]);
        expect(page.meta).toMatchObject({ total: 2, close: true });
        for (const row of page.data) {
          expect(row.foundParts, row.name).toEqual(["HX-MK-750B"]);
        }
      },
    );

    it.each<[string, string, readonly string[]]>([
      [
        "a company that is spelt wrong, whatever stands first",
        "Quilon Trading",
        ["proforma.pdf", "scan_0031.pdf", "trading quillon.pdf"],
      ],
      [
        "a PO number with one wrong digit",
        "PO-4500723",
        ["proforma.pdf", "scan_0031.pdf"],
      ],
      [
        "the same without the PO before it",
        "4500723",
        ["proforma.pdf", "scan_0031.pdf"],
      ],
      [
        "the same without the mark in it",
        "PO4500723",
        ["proforma.pdf", "scan_0031.pdf"],
      ],
      [
        "a misspelt company beside the short name of a type, and no other of its documents",
        "PI Quilon",
        ["proforma.pdf"],
      ],
      [
        "a misspelt company beside a type that is right",
        "Barow invoices",
        ["december.pdf"],
      ],
    ])("finds %s", async (_, typed, names) => {
      const page = await search(typed);
      expect([...page.names].sort()).toEqual(names);
      expect(page.meta).toMatchObject({ total: names.length, close: true });
    });

    it("finds nothing at all by a word that is close to nothing", async () => {
      expect((await search("zebra")).meta).toMatchObject({
        total: 0,
        close: false,
      });
    });

    it("puts the closest first and not the newest, on every page", async () => {
      const visitor = await visitorWith([
        { fileName: "near.pdf", type: "CUSTOMER_PO", parts: ["HX-MK-75"] },
        { fileName: "nearer.pdf", type: "CUSTOMER_PO", parts: ["HX-MK-750B"] },
      ]);
      const query = { search: "HX-MK-750D", pageSize: "1" };
      const first = await found(visitor, { ...query, page: "1" });
      const second = await found(visitor, { ...query, page: "2" });
      const third = await found(visitor, { ...query, page: "3" });
      expect([first.names, second.names, third.names]).toEqual([
        ["nearer.pdf"],
        ["near.pdf"],
        [],
      ]);
      for (const page of [first, second, third]) {
        expect(page.meta).toMatchObject({ total: 2, close: true });
      }
    });

    it("keeps the filters", async () => {
      const page = await found(me, {
        search: "HX-MK-750D",
        type: "PROFORMA_INVOICE",
      });
      expect(page.names).toEqual(["proforma.pdf"]);
      expect(page.meta).toMatchObject({ total: 1, close: true });
    });
  });

  describe("the filters", () => {
    it.each<[string, Record<string, string>, readonly string[]]>([
      ["a type", { type: "PACKING_LIST" }, ["scan-0031.pdf"]],
      [
        "a company, whatever the capitals",
        { company: "QUILLON TRADING PTE LTD" },
        ["scan_0031.pdf", "proforma.pdf"],
      ],
      [
        "a company letter by letter",
        { company: "Barrow 100% Cables" },
        ["december.pdf"],
      ],
      ["the whole name of a company", { company: "Quillon" }, []],
      [
        "a PO number, whatever its marks",
        { poNo: "bc 2026 77" },
        ["december.pdf", "scan-0031.pdf"],
      ],
      ["a whole PO number", { poNo: "4500123" }, []],
      [
        "a first day, itself included",
        { documentDateFrom: "2026-12-12" },
        ["december.pdf", "scan-0031.pdf"],
      ],
      [
        "a last day, itself included",
        { documentDateTo: "2026-12-05" },
        ["scan_0031.pdf", "proforma.pdf"],
      ],
      [
        "both days",
        { documentDateFrom: "2026-12-05", documentDateTo: "2026-12-12" },
        ["proforma.pdf", "december.pdf"],
      ],
      [
        "the role of who stored it",
        { storedBy: "LOGISTICS" },
        ["618-55512345.pdf"],
      ],
      ["a role that stored nothing", { storedBy: "FINANCE" }, []],
      ["a state", { state: "confirmed" }, ["scan_0031.pdf"]],
      [
        "two things at once",
        { company: QUILLON, type: "PROFORMA_INVOICE" },
        ["proforma.pdf"],
      ],
      [
        "a type beside a search",
        { search: "barrow", type: "SALES_INVOICE" },
        ["december.pdf"],
      ],
    ])("narrow by %s", async (_, query, names) => {
      const page = await found(me, query);
      expect(page.names).toEqual(names);
      expect(page.meta).toMatchObject({ total: names.length, close: false });
    });

    it("offer the visitor's own companies and PO numbers by the alphabet, and the roles that stored something", async () => {
      const res = await call(t, me.browser, "get", FILTERS_PATH);
      expect(res.status).toBe(200);
      expect(documentChoicesResponseSchema.parse(res.body).data).toEqual({
        companies: ["Barrow 100 Cables", "Barrow 100% Cables", QUILLON],
        poNumbers: ["BC/2026/77", "PO-4500123"],
        storedBy: ["LOGISTICS", "SUPPORT"],
      });
    });

    it("offer a company once whatever its capitals, and only what the filter then finds", async () => {
      const po = (company: string, poNumber: string): CabinetDocument => ({
        fileName: `${poNumber.replaceAll("/", "-")}.pdf`,
        type: "CUSTOMER_PO",
        fields: { customerName: company, poNumber },
      });
      const visitor = await visitorWith([
        po("QUILLON TRADING", "PO 77/A"),
        po("Quillon Trading", "PO-77-A"),
        // As long as the filter takes, and longer, which could never be chosen.
        po("R".repeat(200), "PO-79"),
        po("Q".repeat(201), "PO-78"),
      ]);
      const res = await call(t, visitor.browser, "get", FILTERS_PATH);
      const { data } = documentChoicesResponseSchema.parse(res.body);
      expect(data.companies).toHaveLength(2);
      expect(data.companies).toContain("R".repeat(200));
      expect(data.poNumbers).toHaveLength(3);
      const [company = ""] = data.companies;
      expect((await found(visitor, { company })).meta.total).toBe(2);
      const [poNo = ""] = data.poNumbers;
      expect((await found(visitor, { poNo })).meta.total).toBe(2);
    });

    it("offer the 200 most recently filed when there are more", async () => {
      const visitor = await visitorOf(t, "SUPPORT");
      const id = await putInCabinet(t, visitor, { fileName: "first.pdf" });
      const document = await prismaOf(t).document.findUniqueOrThrow({
        where: { id },
      });
      const many = Array.from({ length: 201 }, (_, at) => ({
        id: `0198f2c8-0000-7000-9000-${String(at).padStart(12, "0")}`,
        name: `Company ${String(at)}`,
        poNo: `PO-${String(at)}`,
        filedAt: new Date(Date.UTC(2026, 10, 1, 0, at)),
      }));
      await prismaOf(t).document.createMany({
        data: many.map((one, at) => ({
          ...document,
          id: one.id,
          sha256: String(at).padStart(64, "0"),
          objectKey: `documents/2026/11/${one.id}.pdf`,
        })),
      });
      await prismaOf(t).documentFiling.createMany({
        data: many.map((one) => ({
          documentId: one.id,
          companyName: one.name,
          poNo: one.poNo,
          poKey: one.poNo.replace("-", "").toLowerCase(),
          storedById: visitor.userId,
          dedupeScope: document.dedupeScope,
          searchText: one.name.toLowerCase(),
          filedAt: one.filedAt,
        })),
      });
      const res = await call(t, visitor.browser, "get", FILTERS_PATH);
      const { companies, poNumbers } = documentChoicesResponseSchema.parse(
        res.body,
      ).data;
      const kept = Array.from({ length: 200 }, (_, at) => String(at + 1));
      expect(companies).toEqual(kept.map((no) => `Company ${no}`));
      expect(poNumbers).toEqual(kept.map((no) => `PO-${no}`));
    });
  });

  describe("what a row may say", () => {
    it.each<Role>(["WAREHOUSE", "LOGISTICS"])(
      "tells a role that never sees prices everything but the amount, on the bytes of the answer: %s",
      async (role) => {
        const visitor = await visitorWith(CABINET.slice(0, 1), role);
        const page = await search("4500123", visitor);
        expect(page.data[0]).toMatchObject({
          company: QUILLON,
          poNo: "PO-4500123",
          amount: { masked: true, value: null },
          currency: "USD",
        });
        expect(page.raw).not.toMatch(/12,?500/);
        expect((await search("4500123")).data[0]?.amount?.value).toBe(
          "12500.00",
        );
      },
    );

    it("never says a scope, a key, a hash, a storage key or anybody's id", async () => {
      const page = await search("quillon");
      const stored = await prismaOf(t).document.findMany({
        where: { dedupeScope: `family:${me.familyId}` },
      });
      expect(page.data.length).toBeGreaterThan(0);
      for (const secret of [
        me.familyId,
        me.userId,
        "searchText",
        "poKey",
        ...stored.flatMap((one) => [one.sha256, one.objectKey]),
      ]) {
        expect(page.raw).not.toContain(secret);
      }
    });

    it("lists a document that was never filed, and finds it by no word and no filter", async () => {
      const visitor = await visitorOf(t, "SUPPORT");
      const id = await putInCabinet(t, visitor, CABINET[0] ?? { fileName: "" });
      await prismaOf(t).documentFiling.delete({ where: { documentId: id } });
      const all = await found(visitor, {});
      expect(all.data).toMatchObject([
        {
          name: "scan_0031.pdf",
          type: null,
          amount: null,
          storedBy: "SUPPORT",
        },
      ]);
      expect((await search("4500123", visitor)).meta.total).toBe(0);
      expect((await found(visitor, { type: "CUSTOMER_PO" })).meta.total).toBe(
        0,
      );
    });
  });

  describe("another person's documents", () => {
    it("are never found, never counted, never close and never offered", async () => {
      const other = await visitorOf(t, "SUPPORT");
      for (const typed of ["4500123", "Quillon Trading", "HX-MK-750D", "pi"]) {
        expect((await search(typed, other)).meta, typed).toMatchObject({
          total: 0,
          close: false,
        });
      }
      expect((await found(other, { type: "CUSTOMER_PO" })).meta.total).toBe(0);
      const res = await call(t, other.browser, "get", FILTERS_PATH);
      expect(documentChoicesResponseSchema.parse(res.body).data).toEqual({
        companies: [],
        poNumbers: [],
        storedBy: [],
      });
    });

    it("are not found by the part numbers of one's own either", async () => {
      const other = await visitorWith([
        { fileName: "other.pdf", type: "CUSTOMER_PO", parts: ["HX-MK-750B"] },
      ]);
      expect((await search("HX-MK-750B", other)).names).toEqual(["other.pdf"]);
      expect((await search("HX-MK-750D", other)).names).toEqual(["other.pdf"]);
    });
  });

  it("no longer finds an upload once it is deleted, not even as one that comes close", async () => {
    const visitor = await visitorOf(t, "SUPPORT");
    const id = await putInCabinet(t, visitor, CABINET[1] ?? { fileName: "" });
    expect((await search("7731", visitor)).meta.total).toBe(1);
    const res = await call(t, visitor.browser, "delete", documentPath(id), {
      csrf: true,
    });
    expect(res.status, res.text).toBe(200);
    for (const typed of ["7731", "PI-7732"]) {
      expect((await search(typed, visitor)).meta, typed).toMatchObject({
        total: 0,
        close: false,
      });
    }
  });
});
