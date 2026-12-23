import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { HOLDOUT_FILE_NAME, writeHoldoutFolder } from "./holdout-folder.js";

describe("the folder of hold-out documents", () => {
  const folder = mkdtempSync(join(tmpdir(), "holdout-folder-"));
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it("removes stale hold-out files of every kind before it writes, and leaves other files alone", async () => {
    const stale = [
      "holdout-po-boxed-so-9999.pdf",
      "holdout-pi-so-9999.pdf",
      "holdout-pi-so-9999.json",
      "holdout-pl-so-9999.pdf",
      "holdout-inv-so-9999.json",
    ];
    for (const name of [...stale, "notes.txt"]) {
      writeFileSync(join(folder, name), "stale");
    }
    const written = await writeHoldoutFolder(folder, {
      perLayout: 1,
      perKind: 1,
    });
    expect(written).toEqual({ pos: 4, others: 3 });
    for (const name of stale) {
      expect(existsSync(join(folder, name)), name).toBe(false);
    }
    expect(existsSync(join(folder, "notes.txt"))).toBe(true);
    const names = readdirSync(folder).filter((n) => n !== "notes.txt");
    expect(names).toHaveLength(14);
    expect(names.every((n) => HOLDOUT_FILE_NAME.test(n))).toBe(true);
    expect(names).toContain("holdout-pi-so-0002.pdf");
  }, 120_000);

  it("matches only the four hold-out prefixes with a PDF or JSON extension", () => {
    for (const ok of [
      "holdout-po-table-so-0002.json",
      "holdout-pi-so-0002.pdf",
      "holdout-pl-so-0002.pdf",
      "holdout-inv-so-0002.json",
    ]) {
      expect(HOLDOUT_FILE_NAME.test(ok), ok).toBe(true);
    }
    for (const no of [
      "holdout-xx-so-0002.pdf",
      "holdout-pi-so-0002.txt",
      "po-table-so-0115.pdf",
      "synthetic-po-chromium.pdf",
    ]) {
      expect(HOLDOUT_FILE_NAME.test(no), no).toBe(false);
    }
  });
});
