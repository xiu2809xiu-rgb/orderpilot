import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "vitest";
import { ensureReaderFiles } from "./prepare.mjs";

const FOLDER = "src/modules/documents/reader";

/** An api folder with a reader folder that holds one .mjs file, one other file and a fixtures folder. */
function apiRoot() {
  const root = mkdtempSync(join(tmpdir(), "prepare-"));
  const reader = join(root, FOLDER);
  mkdirSync(join(reader, "fixtures"), { recursive: true });
  writeFileSync(join(reader, "child.mjs"), "export const a = 1;\n");
  writeFileSync(join(reader, "notes.txt"), "not code\n");
  writeFileSync(join(reader, "fixtures", "stand-in.mjs"), "export {};\n");
  return root;
}

describe("ensureReaderFiles", () => {
  it("copies the reader's .mjs files to dist, and leaves other files and the fixtures behind", () => {
    const root = apiRoot();
    try {
      ensureReaderFiles(root);
      const out = join(root, "dist/modules/documents/reader");
      assert.equal(
        readFileSync(join(out, "child.mjs"), "utf8"),
        "export const a = 1;\n",
      );
      assert.equal(existsSync(join(out, "notes.txt")), false);
      assert.equal(existsSync(join(out, "fixtures")), false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("copies a file again when its source is newer, and not otherwise", () => {
    const root = apiRoot();
    try {
      ensureReaderFiles(root);
      const source = join(root, FOLDER, "child.mjs");
      const target = join(root, "dist/modules/documents/reader/child.mjs");
      writeFileSync(target, "changed in dist\n");
      // The copy in dist is newer than the source: it is left as it is.
      utimesSync(source, new Date(2020, 0, 1), new Date(2020, 0, 1));
      ensureReaderFiles(root);
      assert.equal(readFileSync(target, "utf8"), "changed in dist\n");
      // The source is edited: dist follows.
      writeFileSync(source, "export const a = 2;\n");
      utimesSync(source, new Date(2030, 0, 1), new Date(2030, 0, 1));
      ensureReaderFiles(root);
      assert.equal(readFileSync(target, "utf8"), "export const a = 2;\n");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
