import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  CLASSIFIED_DOCUMENT_TYPES,
  type ClassifiedDocumentType,
} from "@orderpilot/shared";
import {
  CHROMIUM_PO,
  DEMO_POS,
  EVAL_FOLDERS,
  HOLDOUT_LAYOUTS,
  HOLDOUT_PER_LAYOUT,
} from "./eval-catalogue.js";
import { readTypeTruth } from "./eval-truth.js";

// The 70 documents of the document-type figure (ADR 0097), apart from the cases
// of the field figure: their ids all start `types/`, they come from this loader
// and never from `loadCases`, so the 984 fields of the field gate do not move.
// The truth of a case is the type that its generator wrote, never a type read
// from the document.

/** The six demo PDFs of customer orders that are not POs. No figure counts a vendor's papers. */
export const DEMO_NON_POS = [
  "pi-so-0051",
  "pi-so-0063",
  "pi-so-0075",
  "pl-so-0026",
  "pl-so-0041-mismatch",
  "invoice-so-0001",
] as const;

/** The fixtures that are not the Chromium PO: the type is in a truth file beside each. */
export const TYPE_FIXTURE_STEMS = [
  "type-awb",
  "type-bill-of-lading",
  "type-other",
] as const;

/** Every id of a type case starts with this, which is how the harness tells it from a field case. */
export const TYPE_ID_PREFIX = "types/";

export type TypeSet = "demo" | "holdout" | "fixture";

export interface TypeCase {
  readonly id: string;
  readonly set: TypeSet;
  readonly layout: string;
  readonly pdfPath: string;
  readonly expected: ClassifiedDocumentType;
}

export interface TypeExpectation {
  readonly caseIds: readonly string[];
  /** The true type of each id, from the catalogue: the gate never takes it from a result. */
  readonly typeById: Readonly<Record<string, ClassifiedDocumentType>>;
  /** The set of each id, from the catalogue too: a result cannot relabel itself into the hold-out. */
  readonly setById: Readonly<Record<string, TypeSet>>;
  /** Every type the classifier can name must have a case. */
  readonly requiredTypes: readonly ClassifiedDocumentType[];
  /** The hold-out the gate asks for, by type. */
  readonly holdoutPerType: Readonly<
    Partial<Record<ClassifiedDocumentType, number>>
  >;
}

/**
 * The size of the hold-out by type. Written as numbers, not counted from the
 * folder, so a folder that came out short cannot lower its own bar: 10 POs for
 * each of the four layouts, and five of each other kind.
 */
export const HOLDOUT_PER_TYPE: Readonly<
  Partial<Record<ClassifiedDocumentType, number>>
> = {
  CUSTOMER_PO: HOLDOUT_PER_LAYOUT * HOLDOUT_LAYOUTS.length,
  PROFORMA_INVOICE: 5,
  PACKING_LIST: 5,
  SALES_INVOICE: 5,
};

const truthOf = (folder: string, file: string) =>
  readTypeTruth(readFileSync(resolve(folder, file), "utf8"));

/**
 * Reads the type cases from the three folders. Like `loadCases` it does not
 * decide what is missing: a hold-out folder with too few files comes back
 * short, so the gate sees the count, and a demo PDF that is gone stays in the
 * list, so the gate sees it has no result.
 */
export function loadTypeCases(
  folders: typeof EVAL_FOLDERS = EVAL_FOLDERS,
): TypeCase[] {
  const cases: TypeCase[] = [];
  for (const stem of [...DEMO_POS, ...DEMO_NON_POS]) {
    const truth = truthOf(folders.demo, `${stem}.json`);
    cases.push({
      id: `${TYPE_ID_PREFIX}demo/${stem}`,
      set: "demo",
      layout: truth.layout ?? "unknown",
      pdfPath: resolve(folders.demo, `${stem}.pdf`),
      expected: truth.documentType,
    });
  }
  let held: string[] = [];
  try {
    held = readdirSync(folders.holdout)
      .filter((n) => /^holdout-(po|pi|pl|inv)-.*\.json$/.test(n))
      .map((n) => n.replace(/\.json$/, ""))
      .sort();
  } catch {
    // No folder is no hold-out documents: the gate fails on the count.
  }
  for (const stem of held) {
    const truth = truthOf(folders.holdout, `${stem}.json`);
    cases.push({
      id: `${TYPE_ID_PREFIX}holdout/${stem}`,
      set: "holdout",
      layout: truth.layout ?? "unknown",
      pdfPath: resolve(folders.holdout, `${stem}.pdf`),
      expected: truth.documentType,
    });
  }
  // The Chromium PO's truth file was written by hand and holds fields only, so
  // its type is stated here rather than put into a file made for the fields.
  cases.push({
    id: `${TYPE_ID_PREFIX}fixture/${CHROMIUM_PO}`,
    set: "fixture",
    layout: "chromium",
    pdfPath: resolve(folders.chromium, `${CHROMIUM_PO}.pdf`),
    expected: "CUSTOMER_PO",
  });
  for (const stem of TYPE_FIXTURE_STEMS) {
    const truth = truthOf(folders.chromium, `${stem}.truth.json`);
    cases.push({
      id: `${TYPE_ID_PREFIX}fixture/${stem}`,
      set: "fixture",
      layout: "fixture",
      pdfPath: resolve(folders.chromium, `${stem}.pdf`),
      expected: truth.documentType,
    });
  }
  return cases;
}

export function typeExpectationOf(cases: readonly TypeCase[]): TypeExpectation {
  return {
    caseIds: cases.map((c) => c.id),
    typeById: Object.fromEntries(cases.map((c) => [c.id, c.expected])),
    setById: Object.fromEntries(cases.map((c) => [c.id, c.set])),
    requiredTypes: CLASSIFIED_DOCUMENT_TYPES,
    holdoutPerType: HOLDOUT_PER_TYPE,
  };
}
