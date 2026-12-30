import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { ReadableDocumentType } from "@orderpilot/shared";
import type { EvalSet } from "./accuracy-report.js";
import type { TruthEntry } from "./accuracy-scorer.js";
import { EVAL_FOLDERS } from "./eval-catalogue.js";
import { readEvalTruth, readTypeTruth } from "./eval-truth.js";
import { DEMO_NON_POS } from "./type-catalogue.js";

// The documents of the field figures of a PI, an invoice and a packing list
// (#632), apart from the PO's 46 and the 70 of the type figure: their ids all
// start `typed-fields/`, which no other figure's id does, and they come from
// this loader and never from `loadCases`, so the 984 fields of the PO gate and
// the 70 documents of the type gate do not move.
//
// Where a case comes from: the demo PDF of one of the six demo documents of
// customer orders that are not POs, a hold-out file written by the hold-out
// generator, or the page a person wrote by hand and Chromium printed. The type
// of each is its truth file's `documentType`, never read from the PDF or guessed
// from its name.

export type TypedFieldType = Extract<
  ReadableDocumentType,
  "PROFORMA_INVOICE" | "SALES_INVOICE" | "PACKING_LIST"
>;

export type TypedShort = "pi" | "inv" | "pl";

/** The three types and the short each has in a case id and a hold-out file name. */
export const TYPED_FIELD_TYPES: readonly {
  readonly type: TypedFieldType;
  readonly short: TypedShort;
}[] = [
  { type: "PROFORMA_INVOICE", short: "pi" },
  { type: "SALES_INVOICE", short: "inv" },
  { type: "PACKING_LIST", short: "pl" },
];

/**
 * The three pages a person wrote and Chromium printed, one for each type, beside
 * the PO's. Their names start neither `synthetic-po-` nor `type-`, which the
 * other loaders read by name. The type of each is its truth file's own.
 */
export const TYPED_CHROMIUM_STEMS = [
  "synthetic-pi-chromium",
  "synthetic-invoice-chromium",
  "synthetic-pl-chromium",
] as const;

/** Every id of a typed-field case starts with this, which is how the harness tells it from the others. */
export const TYPED_ID_PREFIX = "typed-fields/";

/**
 * How many documents each type must have, by set. Written as numbers, not
 * counted from a folder, so a folder that came out short cannot lower its own
 * bar. The Chromium count is one page for each type, committed under
 * apps/api/test/fixtures/documents.
 */
export const TYPED_PER_TYPE: Readonly<
  Record<
    TypedFieldType,
    Readonly<Record<EvalSet, number>> & { readonly total: number }
  >
> = {
  PROFORMA_INVOICE: { demo: 3, holdout: 5, chromium: 1, total: 9 },
  SALES_INVOICE: { demo: 1, holdout: 5, chromium: 1, total: 7 },
  PACKING_LIST: { demo: 2, holdout: 5, chromium: 1, total: 8 },
};

export interface TypedFieldCase {
  readonly id: string;
  readonly type: TypedFieldType;
  readonly short: TypedShort;
  readonly set: EvalSet;
  readonly layout: string;
  readonly pdfPath: string;
  /** Every field the truth file holds, the ones not read included: the scorer sets those aside. */
  readonly truth: readonly TruthEntry[];
}

/** What a run of one type must contain, from the catalogue and from the numbers above. */
export interface TypedExpectation {
  readonly type: TypedFieldType;
  readonly caseIds: readonly string[];
  /** The set of each id, from the catalogue: a result cannot relabel itself. */
  readonly setById: Readonly<Record<string, EvalSet>>;
  /** How many documents of each set the type must have, written as numbers. */
  readonly perSet: Readonly<Record<EvalSet, number>>;
}

const shortOf = (type: TypedFieldType): TypedShort =>
  TYPED_FIELD_TYPES.find((t) => t.type === type)?.short ?? "pi";

function typedTypeOf(documentType: string, where: string): TypedFieldType {
  const found = TYPED_FIELD_TYPES.find((t) => t.type === documentType);
  if (found === undefined) {
    throw new RangeError(
      `${where} is a ${documentType}, which the typed-field figures do not score.`,
    );
  }
  return found.type;
}

function caseOf(
  set: EvalSet,
  folder: string,
  stem: string,
  truthFile: string,
): TypedFieldCase {
  const json = readFileSync(resolve(folder, truthFile), "utf8");
  const type = typedTypeOf(readTypeTruth(json).documentType, truthFile);
  const truth = readEvalTruth(json);
  const short = shortOf(type);
  return {
    id: `${TYPED_ID_PREFIX}${short}/${set}/${stem}`,
    type,
    short,
    set,
    layout: set === "chromium" ? "chromium" : truth.layout,
    pdfPath: resolve(folder, `${stem}.pdf`),
    truth: truth.fields,
  };
}

/**
 * Reads the typed-field cases from the three folders. Like `loadCases` it does
 * not decide what is missing: a demo PDF that is gone stays in the list, so the
 * gate sees it has no result, and a hold-out folder with too few files comes
 * back short, so the gate sees the count.
 */
export function loadTypedFieldCases(
  folders: typeof EVAL_FOLDERS = EVAL_FOLDERS,
): TypedFieldCase[] {
  const cases = DEMO_NON_POS.map((stem) =>
    caseOf("demo", folders.demo, stem, `${stem}.json`),
  );
  let held: string[] = [];
  try {
    // Never `holdout-po-`: those are the PO figure's, and loadCases reads them.
    held = readdirSync(folders.holdout)
      .filter((n) => /^holdout-(pi|pl|inv)-.*\.json$/.test(n))
      .map((n) => n.replace(/\.json$/, ""))
      .sort();
  } catch {
    // No folder is no hold-out documents: the gate fails on the count.
  }
  for (const stem of held) {
    const found = caseOf("holdout", folders.holdout, stem, `${stem}.json`);
    // A file named for one type whose truth says another would count in the wrong figure.
    if (!stem.startsWith(`holdout-${found.short}-`)) {
      throw new RangeError(
        `${stem} is named for one type but its truth says ${found.type}.`,
      );
    }
    cases.push(found);
  }
  for (const stem of TYPED_CHROMIUM_STEMS) {
    const truthFile = `${stem}.truth.json`;
    // A page that is not there is no case, and the gate sees the count.
    if (existsSync(resolve(folders.chromium, truthFile))) {
      cases.push(caseOf("chromium", folders.chromium, stem, truthFile));
    }
  }
  return cases;
}

/** The expectation of one type's gate, from the cases that were loaded. */
export function typedExpectationOf(
  cases: readonly TypedFieldCase[],
  type: TypedFieldType,
): TypedExpectation {
  const own = cases.filter((c) => c.type === type);
  const { demo, holdout, chromium } = TYPED_PER_TYPE[type];
  return {
    type,
    caseIds: own.map((c) => c.id),
    setById: Object.fromEntries(own.map((c) => [c.id, c.set])),
    perSet: { demo, holdout, chromium },
  };
}
