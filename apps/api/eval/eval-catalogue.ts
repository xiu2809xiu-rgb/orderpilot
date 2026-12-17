import { readFileSync, readdirSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import type { TruthEntry } from "./accuracy-scorer.js";
import type { EvalSet, Expectation } from "./accuracy-report.js";
import { readEvalTruth } from "./eval-truth.js";

// The documents the harness may read, and nothing else. A file outside these
// three folders is refused by name, so a client's file in samples/ can never
// be scored, and never sent anywhere (ADR 0093).

const REPO = resolve(import.meta.dirname, "../../..");

export const EVAL_FOLDERS = {
  demo: resolve(REPO, "apps/web/public/demo-documents"),
  holdout: resolve(REPO, "eval-out/holdout"),
  chromium: resolve(REPO, "apps/api/test/fixtures/documents"),
} as const;

/** The five demo POs that have a text layer. The sixth, the scan, needs the vision step and is not scored. */
export const DEMO_POS = [
  "po-boxed-so-0102",
  "po-branded-so-0101",
  "po-letter-so-0119",
  "po-table-so-0041",
  "po-table-so-0115",
] as const;

export const CHROMIUM_PO = "synthetic-po-chromium";

export const HOLDOUT_LAYOUTS = ["boxed", "letter", "table", "branded"] as const;
export const HOLDOUT_PER_LAYOUT = 10;

export interface EvalCase {
  readonly id: string;
  readonly set: EvalSet;
  readonly layout: string;
  readonly pdfPath: string;
  readonly truth: readonly TruthEntry[];
}

/** Whether a path is inside one of the three folders. */
export function isAllowedPath(path: string): boolean {
  const target = resolve(path);
  return Object.values(EVAL_FOLDERS).some((folder) => {
    const rel = relative(folder, target);
    return (
      rel !== "" &&
      rel.toLowerCase().endsWith(".pdf") &&
      !rel.startsWith("..") &&
      !rel.includes(sep) &&
      !/^[a-z]:/i.test(rel)
    );
  });
}

/** Throws unless the path is a file directly inside the demo, hold-out or fixtures folder. */
export function assertAllowedPath(path: string): string {
  if (!isAllowedPath(path)) {
    throw new Error(
      `Refused: ${path} is not a PDF in the demo documents, the hold-out folder or the test fixtures.`,
    );
  }
  return resolve(path);
}

function caseOf(
  id: string,
  set: EvalSet,
  folder: string,
  stem: string,
  truthFile: string,
): EvalCase {
  const truth = readEvalTruth(readFileSync(resolve(folder, truthFile), "utf8"));
  return {
    id,
    set,
    layout: set === "chromium" ? "chromium" : truth.layout,
    pdfPath: resolve(folder, `${stem}.pdf`),
    truth: truth.fields,
  };
}

/**
 * Reads the cases from the three folders. It does not decide what is missing:
 * a demo PDF that is gone is still in the list (so the gate sees it has no
 * result), and a hold-out folder with too few files comes back short (so the
 * gate sees the count per layout).
 */
export function loadCases(
  folders: typeof EVAL_FOLDERS = EVAL_FOLDERS,
): EvalCase[] {
  const cases: EvalCase[] = [];
  for (const stem of DEMO_POS) {
    cases.push(
      caseOf(`demo/${stem}`, "demo", folders.demo, stem, `${stem}.json`),
    );
  }
  let held: string[] = [];
  try {
    held = readdirSync(folders.holdout)
      .filter((n) => /^holdout-po-.*\.json$/.test(n))
      .map((n) => n.replace(/\.json$/, ""))
      .sort();
  } catch {
    // No folder is no hold-out documents: the gate fails on the count.
  }
  for (const stem of held) {
    cases.push(
      caseOf(
        `holdout/${stem}`,
        "holdout",
        folders.holdout,
        stem,
        `${stem}.json`,
      ),
    );
  }
  cases.push(
    caseOf(
      `chromium/${CHROMIUM_PO}`,
      "chromium",
      folders.chromium,
      CHROMIUM_PO,
      `${CHROMIUM_PO}.truth.json`,
    ),
  );
  return cases;
}

export function expectationOf(cases: readonly EvalCase[]): Expectation {
  return {
    caseIds: cases.map((c) => c.id),
    holdoutPerLayout: HOLDOUT_PER_LAYOUT,
    layouts: HOLDOUT_LAYOUTS,
  };
}
