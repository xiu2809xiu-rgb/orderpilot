import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateHoldoutTypeFiles } from "../../../packages/synthetic-documents/src/holdout.js";
import type { GivenField } from "./accuracy-scorer.js";
import { EVAL_FOLDERS } from "./eval-catalogue.js";
import { profileOf } from "./field-profile.js";
import { MockTypedExtractor } from "./mock-typed-extractor.js";
import {
  TYPED_FIELD_TYPES,
  loadTypedFieldCases,
  type TypedFieldCase,
  type TypedFieldType,
} from "./typed-fields-catalogue.js";
import type { TypedResult } from "./typed-fields-gate.js";
import { TypedFieldsScorer } from "./typed-fields-scorer.js";

// What the tests of the typed-field figures read from: every case with what the
// Mock AI really reads from it, so a test changes one value of real output and
// not a hand-made object. Test support, not part of the harness.

export interface TypedFixture {
  readonly cases: readonly TypedFieldCase[];
  readonly given: ReadonlyMap<string, readonly GivenField[]>;
  readonly folder: string;
  dispose(): void;
}

/**
 * Writes the hold-out of the three types to a temp folder and reads every
 * case. A type with no Chromium case gets the last of its own hold-out
 * documents under a Chromium id, so a gate that asks for one can be driven
 * before the page is printed: the set comes from the catalogue's id.
 */
export async function buildTypedFixture(): Promise<TypedFixture> {
  const folder = mkdtempSync(join(tmpdir(), "eval-typed-fixture-"));
  for (const file of await generateHoldoutTypeFiles()) {
    writeFileSync(join(folder, file.name), file.bytes);
  }
  const loaded = loadTypedFieldCases({ ...EVAL_FOLDERS, holdout: folder });
  const extractor = new MockTypedExtractor();
  const given = new Map<string, readonly GivenField[]>();
  for (const c of loaded) {
    given.set(c.id, await extractor.extract(c.pdfPath, c.type));
  }
  const cases = [...loaded];
  for (const { type, short } of TYPED_FIELD_TYPES) {
    if (loaded.some((c) => c.type === type && c.set === "chromium")) continue;
    const source = loaded.filter((c) => c.type === type).at(-1);
    if (source === undefined) throw new Error("no hold-out document");
    const id = `typed-fields/${short}/chromium/synthetic-${short}-chromium`;
    cases.push({ ...source, id, set: "chromium", layout: "chromium" });
    given.set(id, given.get(source.id) ?? []);
  }
  return {
    cases,
    given,
    folder,
    dispose: () => {
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

/** A case scored as a typed run scores it. */
export function resultOf(
  c: TypedFieldCase,
  given: readonly GivenField[],
): TypedResult {
  const scored = new TypedFieldsScorer(profileOf(c.type)).score(c.truth, given);
  return {
    caseId: c.id,
    type: c.type,
    set: c.set,
    score: scored.score,
    notRead: scored.notRead,
    readNotScored: scored.readNotScored,
    error: null,
  };
}

export const casesOfType = (
  fixture: TypedFixture,
  type: TypedFieldType,
): TypedFieldCase[] => fixture.cases.filter((c) => c.type === type);

/** The results of a type, with one document's fields changed by `edit`. */
export function resultsOfType(
  fixture: TypedFixture,
  type: TypedFieldType,
  edit?: {
    readonly caseId: string;
    readonly by: (g: GivenField[]) => GivenField[];
  },
): TypedResult[] {
  return casesOfType(fixture, type).map((c) => {
    const given = fixture.given.get(c.id) ?? [];
    return resultOf(c, edit?.caseId === c.id ? edit.by([...given]) : given);
  });
}
