import { describe, expect, it } from "vitest";
import {
  DOCUMENT_FILTER_MAX,
  DOCUMENT_FOUND_PARTS_MAX,
  documentChoicesResponseSchema,
  documentListQuerySchema,
  documentListRowSchema,
  documentListSchema,
  documentSearchSchema,
  onlyReadByAi,
  type DocumentListRow,
} from "./document-cabinet.js";

const asked = (query: Record<string, string>) =>
  documentListQuerySchema.safeParse(query);

describe("what the document cabinet can be asked", () => {
  it("takes page 1 and 25 by default, and asks for nothing else", () => {
    expect(documentListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 25,
    });
  });

  it("refuses page 0, a page size of 201, NEEDS_REVIEW and DELETED as a state", () => {
    expect(asked({ page: "0" }).success).toBe(false);
    expect(asked({ pageSize: "201" }).success).toBe(false);
    for (const state of ["NEEDS_REVIEW", "DELETED"]) {
      expect(asked({ state }).success, state).toBe(false);
    }
  });

  it("takes a search of two characters and up to a hundred, without the blanks around it", () => {
    expect(asked({ search: " pi " }).data?.search).toBe("pi");
    expect(asked({ search: "x".repeat(100) }).success).toBe(true);
    // One letter is in nearly every document, blanks around it or not.
    for (const search of ["", " ", "p", " p ", "x".repeat(101)]) {
      expect(asked({ search }).success, search).toBe(false);
    }
  });

  it("takes a type, a company, a PO number, two dates and a role to filter by", () => {
    const filters = {
      type: "PROFORMA_INVOICE",
      company: "Quillon Trading Pte Ltd",
      poNo: "PO-4500123",
      documentDateFrom: "2026-12-01",
      documentDateTo: "2026-12-31",
      storedBy: "SUPPORT",
    };
    expect(asked(filters).data).toEqual({ page: 1, pageSize: 25, ...filters });
  });

  it("refuses a filter that can match nothing: an unknown type or role, a day that is none, an empty name, a PO number of marks alone", () => {
    const refused: Record<string, string>[] = [
      { type: "INVOICE" },
      { storedBy: "SUPPLIER" },
      { documentDateFrom: "2026-02-30" },
      { documentDateTo: "31/12/2026" },
      { company: " " },
      { company: "x".repeat(DOCUMENT_FILTER_MAX + 1) },
      { poNo: "--/--" },
      { poNo: "9".repeat(DOCUMENT_FILTER_MAX + 1) },
    ];
    for (const query of refused) {
      expect(asked(query).success, JSON.stringify(query)).toBe(false);
    }
  });

  it("takes a PO number in any script and of any length, because a customer writes its own", () => {
    for (const poNo of ["4500123", "订单-77", "PO/2026/77", "7"]) {
      expect(asked({ poNo }).success, poNo).toBe(true);
    }
  });
});

describe("what Spark can narrow a person's documents by", () => {
  it("is five filters of the list, by the same rules", () => {
    const search = {
      search: "4500123 Quillon",
      type: "PACKING_LIST",
      state: "needs_review",
      documentDateFrom: "2026-12-01",
      documentDateTo: "2026-12-31",
    };
    expect(documentSearchSchema.parse(search)).toEqual(search);
    expect(asked(search).data).toEqual({ page: 1, pageSize: 25, ...search });
    for (const [field, value] of [
      ["search", "p"],
      ["type", "INVOICE"],
      ["state", "NEEDS_REVIEW"],
      ["documentDateFrom", "2026-02-30"],
    ] as const) {
      expect(
        documentSearchSchema.safeParse({ [field]: value }).success,
        field,
      ).toBe(false);
    }
  });

  it("asks for everything with nothing in it", () => {
    expect(documentSearchSchema.parse({})).toEqual({});
  });
});

const row: DocumentListRow = {
  id: "0198f2c8-0000-7000-8000-000000000001",
  name: "po.pdf",
  kind: "pdf",
  byteSize: 1234,
  state: "confirmed",
  createdAt: "2026-12-17T04:00:00.000Z",
  type: "CUSTOMER_PO",
  typeDecided: true,
  company: "Quillon Trading Pte Ltd",
  customerNo: "C-0036",
  poNo: "PO-4500123",
  documentNo: null,
  documentDate: "2026-12-16",
  amount: {
    field: "amount",
    classification: "confidential",
    masked: true,
    value: null,
    reason: "role",
  },
  currency: "USD",
  valuesConfirmed: true,
  orderNo: "SO-20261217-0001",
  orderLink: "MADE_FROM",
  storedBy: "SUPPORT",
  foundParts: ["HX-MK-750B"],
};

describe("what the document cabinet answers", () => {
  it("gives a row exactly these twenty things, so nothing else of a document can slip out", () => {
    expect(Object.keys(documentListRowSchema.shape).sort()).toEqual([
      "amount",
      "byteSize",
      "company",
      "createdAt",
      "currency",
      "customerNo",
      "documentDate",
      "documentNo",
      "foundParts",
      "id",
      "kind",
      "name",
      "orderLink",
      "orderNo",
      "poNo",
      "state",
      "storedBy",
      "type",
      "typeDecided",
      "valuesConfirmed",
    ]);
    expect(documentListRowSchema.parse(row)).toEqual(row);
  });

  it("knows a document that nobody has read yet, stored by an account that is gone", () => {
    const unread = {
      ...row,
      state: "uploaded",
      type: null,
      typeDecided: false,
      company: null,
      customerNo: null,
      poNo: null,
      documentDate: null,
      amount: null,
      currency: null,
      valuesConfirmed: false,
      orderNo: null,
      orderLink: null,
      storedBy: null,
      foundParts: [],
    };
    expect(documentListRowSchema.parse(unread)).toEqual(unread);
  });

  it("never lets an amount out without saying whether it is masked", () => {
    expect(
      documentListRowSchema.safeParse({ ...row, amount: "12500.00" }).success,
    ).toBe(false);
  });

  it("names at most three part numbers", () => {
    const parts = Array.from({ length: DOCUMENT_FOUND_PARTS_MAX + 1 }, String);
    expect(
      documentListRowSchema.safeParse({ ...row, foundParts: parts }).success,
    ).toBe(false);
  });

  it("must say of every page whether it holds what was typed or only comes close to it", () => {
    const meta = { page: 1, pageSize: 25, total: 1 };
    expect(documentListSchema.safeParse({ data: [row], meta }).success).toBe(
      false,
    );
    const page = { data: [row], meta: { ...meta, close: true } };
    expect(documentListSchema.parse(page)).toEqual(page);
  });

  it("says that the AI alone has read a row, until a person stands behind its type and its values", () => {
    const read: DocumentListRow = {
      ...row,
      state: "needs_review",
      typeDecided: false,
      valuesConfirmed: false,
    };
    expect(onlyReadByAi(read)).toBe(true);
    expect(onlyReadByAi({ ...read, typeDecided: true })).toBe(true);
    expect(
      onlyReadByAi({ ...read, typeDecided: true, valuesConfirmed: true }),
    ).toBe(false);
    expect(onlyReadByAi({ ...read, state: "confirmed" })).toBe(false);
    expect(onlyReadByAi({ ...read, state: "reading" })).toBe(false);
    expect(onlyReadByAi({ ...read, type: null })).toBe(false);
  });

  it("says it for any one value that only the AI has read, and not when a person gave the type and nothing was read", () => {
    const nothing: DocumentListRow = {
      ...row,
      state: "needs_review",
      valuesConfirmed: false,
      company: null,
      poNo: null,
      documentNo: null,
      documentDate: null,
      amount: null,
    };
    expect(onlyReadByAi(nothing)).toBe(false);
    const { company, poNo, documentDate, amount } = row;
    for (const one of [
      { company },
      { poNo },
      { documentNo: "PI-7731" },
      { documentDate },
      { amount },
    ]) {
      expect(onlyReadByAi({ ...nothing, ...one }), JSON.stringify(one)).toBe(
        true,
      );
    }
  });

  it("offers companies, PO numbers and roles to filter by", () => {
    const choices = {
      data: {
        companies: ["Quillon Trading Pte Ltd"],
        poNumbers: ["PO-4500123"],
        storedBy: ["SUPPORT"],
      },
    };
    expect(documentChoicesResponseSchema.parse(choices)).toEqual(choices);
  });
});
