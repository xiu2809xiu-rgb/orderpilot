import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  generateHoldoutFiles,
  generateHoldoutTypeFiles,
} from "../../../packages/synthetic-documents/src/holdout.js";
import { EVAL_FOLDERS } from "./eval-catalogue.js";
import { MockClassifier } from "./mock-classifier.js";
import { loadTypeCases, typeExpectationOf } from "./type-catalogue.js";
import type { TypeResult } from "./type-gate.js";
import { renderTypeSection } from "./type-report.js";

// The figure of the types, pinned as field-figure.test.ts pins the fields. The
// golden text is the type section of `pnpm eval` on main (c6e940f1) byte for
// byte, measured and never typed. A story that adds a figure after it must not
// move a word of it.

const GOLDEN = readFileSync(
  join(import.meta.dirname, "golden/type-report.golden.txt"),
  "utf8",
);

describe("the figure of the types", () => {
  const folder = mkdtempSync(join(tmpdir(), "eval-type-figure-"));
  const folders = { ...EVAL_FOLDERS, holdout: folder };
  let results: TypeResult[] = [];

  beforeAll(async () => {
    const files = [
      ...(await generateHoldoutFiles()),
      ...(await generateHoldoutTypeFiles()),
    ];
    for (const file of files) {
      writeFileSync(join(folder, file.name), file.bytes);
    }
    const classifier = new MockClassifier();
    for (const c of loadTypeCases(folders)) {
      const read = await classifier.classify(c.pdfPath);
      results.push({
        caseId: c.id,
        set: c.set,
        expected: c.expected,
        given: { type: read.type, confidence: read.confidence },
        error: null,
      });
    }
  }, 300_000);

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
    results = [];
  });

  it("is 70 documents, all right", () => {
    expect(results).toHaveLength(70);
    expect(results.every((r) => r.given?.type === r.expected)).toBe(true);
  });

  it("is reported in the very words of main's report", () => {
    const { text, pass } = renderTypeSection(
      results,
      typeExpectationOf(loadTypeCases(folders)),
    );
    expect(pass).toBe(true);
    expect(text).toBe(GOLDEN);
  });
});
