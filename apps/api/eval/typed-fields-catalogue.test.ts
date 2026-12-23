import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  generateHoldoutFiles,
  generateHoldoutTypeFiles,
} from "../../../packages/synthetic-documents/src/holdout.js";
import { EVAL_FOLDERS, isAllowedPath, loadCases } from "./eval-catalogue.js";
import { DEMO_NON_POS, loadTypeCases } from "./type-catalogue.js";
import {
  TYPED_FIELD_TYPES,
  TYPED_ID_PREFIX,
  TYPED_PER_TYPE,
  loadTypedFieldCases,
  typedExpectationOf,
  type TypedFieldCase,
} from "./typed-fields-catalogue.js";

// One hold-out folder for the whole file: writing the PDFs takes seconds.
const folder = mkdtempSync(join(tmpdir(), "eval-typed-catalogue-"));
const folders = { ...EVAL_FOLDERS, holdout: folder };
let files: { name: string; bytes: Uint8Array }[] = [];
let cases: TypedFieldCase[] = [];

beforeAll(async () => {
  files = [
    ...(await generateHoldoutFiles()),
    ...(await generateHoldoutTypeFiles()),
  ];
  for (const file of files) writeFileSync(join(folder, file.name), file.bytes);
  cases = loadTypedFieldCases(folders);
}, 300_000);

afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

const countOf = (pick: (c: TypedFieldCase) => boolean): number =>
  cases.filter(pick).length;

describe("the typed-field cases", () => {
  it("are 24: 6 demo, 15 hold-out and the 3 printed pages", () => {
    expect(cases).toHaveLength(24);
    expect(countOf((c) => c.set === "demo")).toBe(6);
    expect(countOf((c) => c.set === "holdout")).toBe(15);
    expect(countOf((c) => c.set === "chromium")).toBe(3);
  });

  it("are, by type and set, the numbers written down", () => {
    for (const { type } of TYPED_FIELD_TYPES) {
      const want = TYPED_PER_TYPE[type];
      expect(countOf((c) => c.type === type && c.set === "demo")).toBe(
        want.demo,
      );
      expect(countOf((c) => c.type === type && c.set === "holdout")).toBe(
        want.holdout,
      );
      expect(want.demo + want.holdout + want.chromium).toBe(want.total);
    }
    expect(TYPED_PER_TYPE).toEqual({
      PROFORMA_INVOICE: { demo: 3, holdout: 5, chromium: 1, total: 9 },
      SALES_INVOICE: { demo: 1, holdout: 5, chromium: 1, total: 7 },
      PACKING_LIST: { demo: 2, holdout: 5, chromium: 1, total: 8 },
    });
  });

  it("have ids that all start typed-fields/, each once, with the short and the set", () => {
    expect(cases.every((c) => c.id.startsWith(TYPED_ID_PREFIX))).toBe(true);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    const ids = cases.map((c) => c.id);
    expect(ids).toContain("typed-fields/pi/demo/pi-so-0051");
    expect(ids).toContain("typed-fields/inv/demo/invoice-so-0001");
    expect(ids).toContain("typed-fields/pl/demo/pl-so-0041-mismatch");
    expect(ids).toContain("typed-fields/pi/holdout/holdout-pi-so-0002");
    expect(ids).toContain("typed-fields/inv/holdout/holdout-inv-so-0006");
    expect(ids).toContain("typed-fields/pl/holdout/holdout-pl-so-0004");
  });

  it("start with no other figure's prefix, and no other figure's id starts with theirs", () => {
    for (const id of cases.map((c) => c.id)) {
      for (const other of ["demo/", "holdout/", "chromium/", "types/"]) {
        expect(id.startsWith(other)).toBe(false);
      }
    }
    const others = [
      ...loadCases(folders).map((c) => c.id),
      ...loadTypeCases(folders).map((c) => c.id),
    ];
    expect(others.some((id) => id.startsWith(TYPED_ID_PREFIX))).toBe(false);
  });

  it("take the type of each from its truth file, and the short follows the type", () => {
    for (const c of cases) {
      const entry = TYPED_FIELD_TYPES.find((t) => t.type === c.type);
      expect(entry?.short).toBe(c.short);
      expect(c.id.split("/")[1]).toBe(c.short);
    }
    // The six demo documents are the type figure's own list, not a second copy.
    expect(
      cases
        .filter((c) => c.set === "demo")
        .map((c) => c.pdfPath.split(/[\\/]/).at(-1)),
    ).toEqual(DEMO_NON_POS.map((s) => `${s}.pdf`));
    const types = loadTypeCases(folders);
    // The three printed pages are not among the 70 documents of the type figure.
    expect(types.some((t) => t.pdfPath.includes("-pi-chromium"))).toBe(false);
    for (const c of cases.filter((x) => x.set !== "chromium")) {
      const same = types.find(
        (t) => t.pdfPath === c.pdfPath && t.set === c.set,
      );
      expect(same?.expected).toBe(c.type);
    }
  });

  it("hold the truth of each, the bank and carton keys included", () => {
    const pi = cases.find((c) => c.id.endsWith("/pi-so-0051"));
    const ids = pi?.truth.map((t) => t.id) ?? [];
    expect(ids).toContain("piNumber");
    expect(ids).toContain("bankName");
    const pl = cases.find((c) => c.id.endsWith("/pl-so-0026"));
    expect(pl?.truth.map((t) => t.id)).toContain("totalCartons");
  });

  it("leave the PO figure at 46 cases and the type figure at 70", () => {
    expect(loadCases(folders)).toHaveLength(46);
    expect(loadTypeCases(folders)).toHaveLength(70);
  });

  it("name only PDFs inside the three folders, and only the hold-out generator's 15 files", () => {
    // The hold-out folder of this test is a temporary one: its files sit
    // directly in it, as the real ones sit directly in eval-out/holdout.
    expect(
      cases
        .filter((c) => c.set === "demo")
        .every((c) => isAllowedPath(c.pdfPath)),
    ).toBe(true);
    expect(
      cases
        .filter((c) => c.set === "holdout")
        .every((c) => dirname(c.pdfPath) === folder),
    ).toBe(true);
    const written = files
      .map((f) => f.name)
      .filter((n) => /^holdout-(pi|pl|inv)-.*\.pdf$/.test(n))
      .sort();
    expect(written).toHaveLength(15);
    expect(
      cases
        .filter((c) => c.set === "holdout")
        .map((c) => c.pdfPath.split(/[\\/]/).at(-1))
        .sort(),
    ).toEqual(written);
  });

  it("is short, not hidden, when a hold-out file is missing, and the bar does not drop", () => {
    const short = mkdtempSync(join(tmpdir(), "eval-typed-short-"));
    try {
      for (const f of files) {
        if (f.name.startsWith("holdout-pi-so-0006")) continue;
        writeFileSync(join(short, f.name), f.bytes);
      }
      const loaded = loadTypedFieldCases({ ...EVAL_FOLDERS, holdout: short });
      expect(loaded).toHaveLength(23);
      const expectation = typedExpectationOf(loaded, "PROFORMA_INVOICE");
      expect(expectation.perSet.holdout).toBe(5);
      expect(
        Object.values(expectation.setById).filter((s) => s === "holdout"),
      ).toHaveLength(4);
    } finally {
      rmSync(short, { recursive: true, force: true });
    }
  });

  it("refuses a hold-out file named for one type whose truth says another", () => {
    const odd = mkdtempSync(join(tmpdir(), "eval-typed-odd-"));
    try {
      for (const f of files) {
        if (f.name === "holdout-pl-so-0002.json") {
          const swapped = new TextEncoder().encode(
            new TextDecoder()
              .decode(f.bytes)
              .replace(
                '"documentType": "PACKING_LIST"',
                '"documentType": "PROFORMA_INVOICE"',
              ),
          );
          writeFileSync(join(odd, "holdout-pl-so-0002.json"), swapped);
        } else {
          writeFileSync(join(odd, f.name), f.bytes);
        }
      }
      expect(() =>
        loadTypedFieldCases({ ...EVAL_FOLDERS, holdout: odd }),
      ).toThrow("named for one type");
    } finally {
      rmSync(odd, { recursive: true, force: true });
    }
  });

  it("gives each type an expectation of its own ids and sets", () => {
    const pi = typedExpectationOf(cases, "PROFORMA_INVOICE");
    expect(pi.caseIds).toHaveLength(9);
    expect(pi.perSet).toEqual({ demo: 3, holdout: 5, chromium: 1 });
    expect(pi.setById["typed-fields/pi/demo/pi-so-0051"]).toBe("demo");
    expect(typedExpectationOf(cases, "SALES_INVOICE").caseIds).toHaveLength(7);
    expect(typedExpectationOf(cases, "PACKING_LIST").caseIds).toHaveLength(8);
  });
});
