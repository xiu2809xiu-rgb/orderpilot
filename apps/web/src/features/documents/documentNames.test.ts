import { CLASSIFIED_DOCUMENT_TYPES } from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  amountOf,
  documentInWords,
  documentTitle,
  documentType,
  foundBy,
  onlyReadByAi,
} from "./documentNames";
import {
  confirmedPo,
  documentRow,
  MASKED,
  readInvoice,
} from "./documentsTestKit";

const t = i18n.t.bind(i18n);

beforeAll(async () => {
  await i18n.loadNamespaces(["documents", "directions-intake"]);
});

describe("what a document is called", () => {
  it("is its own number, and a PO's is its PO number", () => {
    expect(documentTitle(confirmedPo(1))).toBe("PO-4500123");
    expect(documentTitle(readInvoice(1))).toBe("PI-7731");
  });

  it("is the name of its file until a number is read", () => {
    expect(documentTitle(documentRow(1))).toBe("synthetic order 0001.pdf");
    expect(documentTitle(confirmedPo(2, { poNo: null }))).toBe(
      "synthetic order 0002.pdf",
    );
  });

  it("is never the number of the PO that another paper belongs to", () => {
    expect(documentTitle(readInvoice(3, { documentNo: null }))).toBe(
      "synthetic order 0003.pdf",
    );
  });
});

describe("what paper it is", () => {
  it("is said in the words of the review page", () => {
    for (const type of CLASSIFIED_DOCUMENT_TYPES) {
      expect(documentType(t, documentRow(1, "needs_review", { type }))).toBe(
        t(`directions-intake:type.names.${type}`),
      );
    }
    expect(documentType(t, documentRow(1))).toBeNull();
  });

  it("names the PO of any other paper, as a PO number", () => {
    const forPo = (poNo: string) => documentType(t, readInvoice(1, { poNo }));
    expect(forPo("PO-4500123")).toBe("Proforma invoice for PO-4500123");
    expect(forPo("po 4500123")).toBe("Proforma invoice for po 4500123");
    expect(forPo("P.O. 4500123")).toBe("Proforma invoice for P.O. 4500123");
    expect(forPo("P/O 4500123")).toBe("Proforma invoice for P/O 4500123");
    expect(forPo("4500123")).toBe("Proforma invoice for PO 4500123");
    expect(forPo("Portland-12")).toBe("Proforma invoice for PO Portland-12");
  });

  it("does not say a PO's own number twice", () => {
    expect(documentType(t, confirmedPo(1))).toBe("Customer PO");
  });

  it("stands behind the title where both are on one line", () => {
    expect(documentInWords(t, readInvoice(1))).toBe(
      "PI-7731, Proforma invoice for PO 4500124",
    );
    expect(documentInWords(t, documentRow(1))).toBe("synthetic order 0001.pdf");
  });
});

describe("whether the AI alone stands behind a row", () => {
  it("is so until a person has decided the type and every value", () => {
    expect(onlyReadByAi(readInvoice(1))).toBe(true);
    expect(onlyReadByAi(readInvoice(1, { typeDecided: true }))).toBe(true);
    expect(
      onlyReadByAi(
        readInvoice(1, { typeDecided: true, valuesConfirmed: true }),
      ),
    ).toBe(false);
    // The values alone are not all: nobody has said that this is an invoice.
    expect(onlyReadByAi(readInvoice(1, { valuesConfirmed: true }))).toBe(true);
  });

  it.each([
    ["company", { company: "Barrow Components" }],
    ["PO number", { poNo: "4500124" }],
    ["own number", { documentNo: "PL-1" }],
    ["date", { documentDate: "2026-12-18" }],
    ["amount", { amount: readInvoice(1).amount }],
  ])("is so with only a %s that nobody has decided", (_name, value) => {
    const row = documentRow(1, "needs_review", {
      type: "PACKING_LIST",
      typeDecided: true,
      ...value,
    });
    expect(onlyReadByAi(row)).toBe(true);
  });

  it("is not so where nothing was read, and is not said while it is being read", () => {
    expect(onlyReadByAi(documentRow(1))).toBe(false);
    const awb = documentRow(1, "needs_review", {
      type: "AWB",
      typeDecided: true,
    });
    expect(onlyReadByAi(awb)).toBe(false);
    expect(onlyReadByAi(readInvoice(1, { state: "reading" }))).toBe(false);
  });

  it("is not so once a person has confirmed the document, also where nobody was asked for its type", () => {
    const po = confirmedPo(1, { typeDecided: false, valuesConfirmed: false });
    expect(onlyReadByAi(po)).toBe(false);
  });
});

describe("the amount", () => {
  it("has the currency on the paper, or none where none was read", () => {
    expect(amountOf(confirmedPo(1))).toBe("USD 7,862.10");
    expect(amountOf(readInvoice(1))).toBe("SGD 1,200.00");
    expect(amountOf(readInvoice(1, { currency: null }))).toBe("1,200.00");
  });

  it("is nothing where there is none, or where the server kept it back", () => {
    expect(amountOf(documentRow(1))).toBeNull();
    expect(amountOf(confirmedPo(1, { amount: MASKED }))).toBeNull();
  });
});

describe("why a search found it", () => {
  const found = (over: Parameters<typeof confirmedPo>[1], search: string) =>
    foundBy(t, confirmedPo(1, over), search);

  it("is its part numbers, when the search found it by them", () => {
    expect(found({ foundParts: ["HX-MK-750B"] }, "hx mk")).toBe(
      "Part HX-MK-750B",
    );
    expect(found({ foundParts: ["HX-MK-750B", "HX-MK-900"] }, "hx mk")).toBe(
      "Parts HX-MK-750B, HX-MK-900",
    );
  });

  it.each([
    "march",
    "  MARCH  quillon ",
    "#0031",
    "0031,",
    "(March)",
    "no.:0031",
    "Ma-rch",
    "scan-0031",
    // Two letters are the fewest that the search looks for.
    "31",
  ])(
    "is the name of its file, when a typed word stands only there: %s",
    (typed) => {
      const name = "March scan_0031.pdf";
      expect(found({ name }, typed)).toBe(name);
    },
  );

  it("is not said when the row says it already", () => {
    const name = "quillon po-4500123 c-0036 so-20261202-0001 customer.pdf";
    for (const word of [
      "Quillon",
      "PO-4500123",
      "c-0036",
      "SO-20261202-0001",
      "SO202612020001",
      "customer",
      "#4500123",
      "nothing",
      "--",
      "",
    ]) {
      expect(found({ name }, word)).toBeNull();
    }
    // Its file's name is its title.
    expect(foundBy(t, documentRow(1), "synthetic")).toBeNull();
  });

  it("counts no single letter, as the search does not", () => {
    expect(found({ name: "x.pdf" }, "x quillon")).toBeNull();
  });
});
