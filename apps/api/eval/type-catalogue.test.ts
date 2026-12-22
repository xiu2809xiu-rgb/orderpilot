import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  generateHoldoutFiles,
  generateHoldoutTypeFiles,
} from "../../../packages/synthetic-documents/src/holdout.js";
import { EVAL_FOLDERS, isAllowedPath, loadCases } from "./eval-catalogue.js";
import {
  HOLDOUT_PER_TYPE,
  loadTypeCases,
  typeExpectationOf,
  type TypeCase,
} from "./type-catalogue.js";

// One hold-out folder for the whole file: writing 55 PDFs takes seconds.
const folder = mkdtempSync(join(tmpdir(), "eval-type-catalogue-"));
const folders = { ...EVAL_FOLDERS, holdout: folder };
let cases: TypeCase[] = [];

beforeAll(async () => {
  const files = [
    ...(await generateHoldoutFiles()),
    ...(await generateHoldoutTypeFiles()),
  ];
  for (const file of files) writeFileSync(join(folder, file.name), file.bytes);
  cases = loadTypeCases(folders);
}, 300_000);

afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

const countOf = (pick: (c: TypeCase) => boolean): number =>
  cases.filter(pick).length;

describe("the 70 cases of the document-type figure", () => {
  it("are 46 POs, 8 PIs, 7 packing lists, 6 invoices, and one each of the three the demo does not make", () => {
    expect(cases).toHaveLength(70);
    const by = (type: string): number => countOf((c) => c.expected === type);
    expect([
      by("CUSTOMER_PO"),
      by("PROFORMA_INVOICE"),
      by("PACKING_LIST"),
      by("SALES_INVOICE"),
      by("AWB"),
      by("BILL_OF_LADING"),
      by("OTHER"),
    ]).toEqual([46, 8, 7, 6, 1, 1, 1]);
  });

  it("are 11 demo documents, 55 hold-out documents and 4 fixtures", () => {
    expect(countOf((c) => c.set === "demo")).toBe(11);
    expect(countOf((c) => c.set === "holdout")).toBe(55);
    expect(countOf((c) => c.set === "fixture")).toBe(4);
    expect(
      countOf((c) => c.set === "holdout" && c.expected === "CUSTOMER_PO"),
    ).toBe(40);
  });

  it("have ids that all start types/, each once", () => {
    expect(cases.every((c) => c.id.startsWith("types/"))).toBe(true);
    expect(new Set(cases.map((c) => c.id)).size).toBe(70);
    expect(cases.map((c) => c.id)).toContain("types/demo/pi-so-0051");
    expect(cases.map((c) => c.id)).toContain(
      "types/holdout/holdout-pi-so-0002",
    );
    expect(cases.map((c) => c.id)).toContain("types/fixture/type-awb");
  });

  it("take the true type from the generator's truth, and the Chromium PO's from the catalogue", () => {
    const type = (id: string): string | undefined =>
      cases.find((c) => c.id === id)?.expected;
    expect(type("types/demo/pl-so-0041-mismatch")).toBe("PACKING_LIST");
    expect(type("types/demo/invoice-so-0001")).toBe("SALES_INVOICE");
    expect(type("types/holdout/holdout-inv-so-0003")).toBe("SALES_INVOICE");
    expect(type("types/fixture/synthetic-po-chromium")).toBe("CUSTOMER_PO");
    expect(type("types/fixture/type-bill-of-lading")).toBe("BILL_OF_LADING");
    expect(type("types/fixture/type-other")).toBe("OTHER");
  });

  it("leave the scanned PO out, which has no text layer", () => {
    expect(cases.some((c) => c.id.includes("scanned"))).toBe(false);
  });

  it("are kept apart from the field cases: a hold-out PI is never found by loadCases", () => {
    const fieldCases = loadCases(folders);
    expect(fieldCases).toHaveLength(46);
    expect(fieldCases.some((c) => /holdout-(pi|pl|inv)-/.test(c.id))).toBe(
      false,
    );
    expect(fieldCases.some((c) => c.id.startsWith("types/"))).toBe(false);
  });

  it("read only files inside the demo, hold-out and fixtures folders", () => {
    const own = loadTypeCases({ ...EVAL_FOLDERS });
    expect(own.length).toBeGreaterThanOrEqual(15);
    for (const c of own) expect(isAllowedPath(c.pdfPath), c.id).toBe(true);
  });
});

describe("what the gate asks for", () => {
  it("is every type, the ids asked for, and a hold-out size that does not come from the folder", () => {
    const short = loadTypeCases({ ...folders, holdout: "C:/no/such/folder" });
    expect(short).toHaveLength(15);
    const expected = typeExpectationOf(short);
    expect(expected.caseIds).toEqual(short.map((c) => c.id));
    expect(expected.requiredTypes).toEqual([
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
      "AWB",
      "BILL_OF_LADING",
      "OTHER",
    ]);
    expect(expected.holdoutPerType).toEqual({
      CUSTOMER_PO: 40,
      PROFORMA_INVOICE: 5,
      PACKING_LIST: 5,
      SALES_INVOICE: 5,
    });
    expect(HOLDOUT_PER_TYPE.CUSTOMER_PO).toBe(40);
  });
});
