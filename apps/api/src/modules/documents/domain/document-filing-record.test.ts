import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  DocumentFilingRecord,
  FILING_SEARCH_TEXT_MAX,
  filingKey,
  type FilingFacts,
  type FilingField,
} from "./document-filing-record.js";

const ID = "01900000-0000-7000-8000-000000000001";
const USER = "01900000-0000-7000-8000-000000000002";

function facts(over: Partial<FilingFacts> = {}): FilingFacts {
  return {
    documentId: ID,
    fileName: "Synthetic PO.pdf",
    storedById: USER,
    dedupeScope: `user:${USER}`,
    classifiedType: null,
    decidedType: null,
    readAs: null,
    fields: [],
    droppedLines: [],
    madeOrderNo: null,
    attachedOrderNo: null,
    vendorName: null,
    ...over,
  };
}

/** A field the AI read and nobody decided. */
function read(
  key: string,
  value: string | null,
  lineIndex: number | null = null,
): FilingField {
  return { key, lineIndex, value, finalValue: null, reviewStatus: "PENDING" };
}

function confirmed(key: string, value: string): FilingField {
  return {
    key,
    lineIndex: null,
    value,
    finalValue: value,
    reviewStatus: "CONFIRMED",
  };
}

function corrected(key: string, value: string, final: string): FilingField {
  return {
    key,
    lineIndex: null,
    value,
    finalValue: final,
    reviewStatus: "CORRECTED",
  };
}

const PO = { classifiedType: "CUSTOMER_PO", readAs: "CUSTOMER_PO" } as const;

describe("DocumentFilingRecord", () => {
  it("takes the decided type over the classified one", () => {
    const record = DocumentFilingRecord.of(
      facts({ classifiedType: "CUSTOMER_PO", decidedType: "PACKING_LIST" }),
    );
    expect(record.docType).toBe("PACKING_LIST");
    expect(record.typeDecided).toBe(true);
    const reader = DocumentFilingRecord.of(
      facts({ classifiedType: "CUSTOMER_PO" }),
    );
    expect(reader.docType).toBe("CUSTOMER_PO");
    expect(reader.typeDecided).toBe(false);
  });

  it("files no type while the document is unread", () => {
    const record = DocumentFilingRecord.of(facts());
    expect(record.docType).toBeNull();
    expect(record.typeDecided).toBe(false);
    expect(record.valuesConfirmed).toBe(false);
    expect(record.parts).toEqual([]);
    expect(record.searchText).toBe("synthetic po.pdf");
  });

  it("files a type for a legacy document with fields and no classification", () => {
    const record = DocumentFilingRecord.of(
      facts({ readAs: "CUSTOMER_PO", fields: [read("poNumber", "PO-1")] }),
    );
    expect(record.docType).toBe("CUSTOMER_PO");
    expect(record.typeDecided).toBe(false);
    expect(record.poNo).toBe("PO-1");
  });

  it("takes finalValue over the AI value and says whether all were confirmed", () => {
    const fields = [
      corrected("poNumber", "PO-0042", "PO-0043"),
      confirmed("customerName", "Acme Synthetic Pte Ltd"),
    ];
    const done = DocumentFilingRecord.of(facts({ ...PO, fields }));
    expect(done.poNo).toBe("PO-0043");
    expect(done.valuesConfirmed).toBe(true);

    const drafts = DocumentFilingRecord.of(
      facts({
        ...PO,
        fields: [read("poNumber", "PO-0042"), ...fields.slice(1)],
      }),
    );
    expect(drafts.poNo).toBe("PO-0042");
    expect(drafts.valuesConfirmed).toBe(false);
  });

  it("is not confirmed with no fields", () => {
    expect(DocumentFilingRecord.of(facts({ ...PO })).valuesConfirmed).toBe(
      false,
    );
    expect(
      DocumentFilingRecord.of(
        facts({ ...PO, fields: [read("poNumber", null)] }),
      ).valuesConfirmed,
    ).toBe(false);
  });

  it("files a PO number from every readable type", () => {
    for (const type of [
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
    ] as const) {
      const record = DocumentFilingRecord.of(
        facts({
          classifiedType: type,
          readAs: type,
          fields: [read("poNumber", "PO-77")],
        }),
      );
      expect(record.poNo).toBe("PO-77");
      expect(record.poKey).toBe("po77");
    }
  });

  it("files a document number from a PI, an invoice and a packing list, and none for a PO", () => {
    const of = (
      type:
        "CUSTOMER_PO" | "PROFORMA_INVOICE" | "SALES_INVOICE" | "PACKING_LIST",
      key: string,
    ) =>
      DocumentFilingRecord.of(
        facts({
          classifiedType: type,
          readAs: type,
          fields: [read(key, "No-9/1")],
        }),
      );
    expect(of("PROFORMA_INVOICE", "piNumber").documentNo).toBe("No-9/1");
    expect(of("PROFORMA_INVOICE", "piNumber").documentNoKey).toBe("no91");
    expect(of("SALES_INVOICE", "invoiceNumber").documentNo).toBe("No-9/1");
    expect(of("PACKING_LIST", "packingListNumber").documentNo).toBe("No-9/1");
    // A PO has no number of its own besides the PO number, and a PI number
    // key outside its set is not filed.
    expect(of("CUSTOMER_PO", "piNumber").documentNo).toBeNull();
    expect(of("CUSTOMER_PO", "poNumber").documentNo).toBeNull();
  });

  it("files the customer number only from a PO and never from a name", () => {
    const named = DocumentFilingRecord.of(
      facts({
        ...PO,
        fields: [confirmed("customerName", "CUST-0001 Synthetic Ltd")],
      }),
    );
    expect(named.customerNo).toBeNull();
    expect(named.companyName).toBe("CUST-0001 Synthetic Ltd");

    const draft = DocumentFilingRecord.of(
      facts({ ...PO, fields: [read("customerNumber", "C00010")] }),
    );
    expect(draft.customerNo).toBeNull();

    const decided = DocumentFilingRecord.of(
      facts({ ...PO, fields: [confirmed("customerNumber", "C00010")] }),
    );
    expect(decided.customerNo).toBe("C00010");

    const invoice = DocumentFilingRecord.of(
      facts({
        classifiedType: "SALES_INVOICE",
        readAs: "SALES_INVOICE",
        fields: [confirmed("customerNumber", "C00010")],
      }),
    );
    expect(invoice.customerNo).toBeNull();
  });

  it("files no customer number for a PI, an invoice or a packing list that names a customer", () => {
    for (const type of [
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
    ] as const) {
      const named = DocumentFilingRecord.of(
        facts({
          classifiedType: type,
          readAs: type,
          fields: [confirmed("customerName", "CUST-0001 Synthetic Ltd")],
        }),
      );
      expect(named.customerNo, type).toBeNull();
      expect(named.companyName, type).toBe("CUST-0001 Synthetic Ltd");
    }
  });

  it("files a vendor's paper under the vendor, not under the customer on it, which is Spectra", () => {
    const filed = DocumentFilingRecord.of(
      facts({
        decidedType: "PROFORMA_INVOICE",
        readAs: "PROFORMA_INVOICE",
        fields: [confirmed("customerName", "Spectra Demo Pte Ltd")],
        vendorName: "Demo Vendor Pte Ltd",
      }),
    );
    expect(filed.companyName).toBe("Demo Vendor Pte Ltd");
    expect(filed.searchText).toContain("demo vendor pte ltd");
    expect(filed.searchText).not.toContain("spectra");
    expect(filed.customerNo).toBeNull();
  });

  it("keeps a date only when it is one real calendar date", () => {
    const dated = (printed: string) =>
      DocumentFilingRecord.of(
        facts({ ...PO, fields: [read("poDate", printed)] }),
      ).documentDate;
    expect(dated("2026-03-14")).toBe("2026-03-14");
    expect(dated("14 March 2026")).toBe("2026-03-14");
    expect(dated("2026-02-30")).toBeNull();
    expect(dated("not a date")).toBeNull();
  });

  it("files no date for an ambiguous day and month", () => {
    const record = DocumentFilingRecord.of(
      facts({ ...PO, fields: [read("poDate", "03/04/2026")] }),
    );
    expect(record.documentDate).toBeNull();
  });

  it("reads an amount with thousands separators and drops one it cannot read", () => {
    const priced = (printed: string) =>
      DocumentFilingRecord.of(
        facts({ ...PO, fields: [read("total", printed)] }),
      ).amount;
    expect(priced("1,234.50")).toBe("1234.50");
    expect(priced("USD 12,000.00")).toBe("12000.00");
    expect(priced("abc")).toBeNull();
    expect(priced("1,234")).toBeNull();
  });

  it("files no amount with more than two decimals", () => {
    const record = DocumentFilingRecord.of(
      facts({ ...PO, fields: [read("total", "12.345")] }),
    );
    expect(record.amount).toBeNull();
  });

  it("files a currency only as three capital letters", () => {
    const of = (printed: string) =>
      DocumentFilingRecord.of(
        facts({ ...PO, fields: [read("currency", printed)] }),
      ).currency;
    expect(of("USD")).toBe("USD");
    expect(of("usd")).toBeNull();
    expect(of("US$")).toBeNull();
  });

  it("files no amount for a packing list", () => {
    const record = DocumentFilingRecord.of(
      facts({
        classifiedType: "PACKING_LIST",
        readAs: "PACKING_LIST",
        fields: [read("totalQuantity", "120"), read("total", "9,999.00")],
      }),
    );
    expect(record.amount).toBeNull();
    expect(record.currency).toBeNull();
  });

  it("makes the key by lower-casing and removing everything but letters and digits", () => {
    expect(filingKey("PO-0042/A")).toBe("po0042a");
    expect(filingKey("PO-0042/A")).toBe(filingKey("po 0042 a"));
    expect(filingKey("  --  ")).toBeNull();
    expect(filingKey(null)).toBeNull();
  });

  it("leaves no underscore or percent sign in a key", () => {
    expect(filingKey("A_B%C_100%")).toBe("abc100");
    const record = DocumentFilingRecord.of(
      facts({
        ...PO,
        fields: [
          read("poNumber", "P_O%1"),
          read("lines.partNumber", "X_1%", 0),
        ],
      }),
    );
    expect(record.poKey).toBe("po1");
    expect(record.parts).toEqual([{ partNo: "X_1%", partKey: "x1" }]);
  });

  it("never puts an amount or a price into search text", () => {
    const record = DocumentFilingRecord.of(
      facts({
        ...PO,
        fields: [
          read("poNumber", "PO-9"),
          read("total", "7,149.60"),
          read("lines.unitPrice", "88.40", 0),
        ],
      }),
    );
    expect(record.amount).toBe("7149.60");
    expect(record.searchText).not.toContain("7,149.60");
    expect(record.searchText).not.toContain("7149.60");
    expect(record.searchText).not.toContain("88.40");
    expect(record.searchText).toBe("synthetic po.pdf po-9 customer po");
  });

  it("cuts search text at 600 characters", () => {
    const record = DocumentFilingRecord.of(
      facts({ fileName: "A".repeat(900) }),
    );
    expect(record.searchText).toHaveLength(FILING_SEARCH_TEXT_MAX);
    expect(record.searchText).toBe("a".repeat(FILING_SEARCH_TEXT_MAX));
  });

  it("cuts search text by character, so a character of two UTF-16 units is never split", () => {
    const name = "a".repeat(FILING_SEARCH_TEXT_MAX - 1) + "📦" + "b".repeat(10);
    const record = DocumentFilingRecord.of(facts({ fileName: name }));
    const characters = Array.from(record.searchText);
    expect(characters).toHaveLength(FILING_SEARCH_TEXT_MAX);
    expect(characters.at(-1)).toBe("📦");
    expect(record.searchText.isWellFormed()).toBe(true);
  });

  it("puts the order and the type word in search text", () => {
    const record = DocumentFilingRecord.of(
      facts({
        classifiedType: "PROFORMA_INVOICE",
        madeOrderNo: "SO-20261225-0001",
      }),
    );
    expect(record.searchText).toBe(
      "synthetic po.pdf proforma invoice so-20261225-0001",
    );
  });

  it("lists each part number once and no more than the type's line cap", () => {
    const lines = Array.from({ length: 50 }, (_, index) =>
      read("lines.partNumber", `PN-${String(index)}`, index),
    );
    lines.push(read("lines.partNumber", "pn 3", 60));
    const record = DocumentFilingRecord.of(facts({ ...PO, fields: lines }));
    expect(record.parts).toHaveLength(DOCUMENT_FIELD_SETS.CUSTOMER_PO.maxLines);
    expect(record.parts[3]).toEqual({ partNo: "PN-3", partKey: "pn3" });
    expect(new Set(record.parts.map((part) => part.partKey)).size).toBe(
      record.parts.length,
    );
  });

  it("leaves out a dropped line from the parts", () => {
    const record = DocumentFilingRecord.of(
      facts({
        ...PO,
        droppedLines: [1],
        fields: [
          read("lines.partNumber", "KEEP-0", 0),
          read("lines.partNumber", "GONE-1", 1),
          read("lines.partNumber", "KEEP-2", 2),
        ],
      }),
    );
    expect(record.parts.map((part) => part.partNo)).toEqual([
      "KEEP-0",
      "KEEP-2",
    ]);
  });

  it("files a part number a person corrected, not the one the AI read", () => {
    const record = DocumentFilingRecord.of(
      facts({
        ...PO,
        fields: [
          {
            key: "lines.partNumber",
            lineIndex: 0,
            value: "OLD-1",
            finalValue: "NEW-1",
            reviewStatus: "CORRECTED",
          },
        ],
      }),
    );
    expect(record.parts).toEqual([{ partNo: "NEW-1", partKey: "new1" }]);
  });

  it("files nothing from a field whose key belongs to another type", () => {
    const record = DocumentFilingRecord.of(
      facts({
        classifiedType: "PACKING_LIST",
        readAs: "PACKING_LIST",
        fields: [
          read("packingListNumber", "PL-1"),
          read("customerNumber", "C1"),
          read("total", "5.00"),
          read("invoiceNumber", "INV-1"),
        ],
      }),
    );
    expect(record.documentNo).toBe("PL-1");
    expect(record.customerNo).toBeNull();
    expect(record.amount).toBeNull();
  });

  it("files the fields of the type they were read as, not of a changed type", () => {
    const record = DocumentFilingRecord.of(
      facts({
        classifiedType: "CUSTOMER_PO",
        decidedType: "PROFORMA_INVOICE",
        readAs: "CUSTOMER_PO",
        fields: [read("poNumber", "PO-5"), read("piNumber", "PI-5")],
      }),
    );
    expect(record.docType).toBe("PROFORMA_INVOICE");
    expect(record.poNo).toBe("PO-5");
    expect(record.documentNo).toBeNull();
  });

  it("links an order made from the document before an attached one", () => {
    const none = DocumentFilingRecord.of(facts());
    expect(none.orderNo).toBeNull();
    expect(none.orderLinkKind).toBeNull();
    const attached = DocumentFilingRecord.of(
      facts({ attachedOrderNo: "SO-A" }),
    );
    expect([attached.orderNo, attached.orderLinkKind]).toEqual([
      "SO-A",
      "ATTACHED",
    ]);
    const made = DocumentFilingRecord.of(
      facts({ attachedOrderNo: "SO-A", madeOrderNo: "SO-M" }),
    );
    expect([made.orderNo, made.orderLinkKind]).toEqual(["SO-M", "MADE_FROM"]);
  });
});
