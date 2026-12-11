import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { moduleName } from "../bundle-report.ts";
import {
  BUDGET_BYTES,
  findModuleFiles,
  findPdfJsInInitial,
  findPlannedText,
  initialScripts,
  isOwnCode,
  measureInitialJs,
  moduleSizes,
} from "./check-bundle-budget.mjs";

const fixture = path.join(import.meta.dirname, "fixtures/budget-index.html");
const html = readFileSync(fixture, "utf8");

describe("bundle budget", () => {
  it("counts only the module script and preloads as initial", () => {
    expect(initialScripts(html)).toEqual([
      "assets/index-abc.js",
      "assets/vendor-def.js",
    ]);
  });

  it("sums gzip sizes of the initial files and ignores other chunks", () => {
    const dist = mkdtempSync(path.join(tmpdir(), "op-budget-"));
    mkdirSync(path.join(dist, "assets"));
    copyFileSync(fixture, path.join(dist, "index.html"));
    writeFileSync(path.join(dist, "assets/index-abc.js"), "a".repeat(5000));
    writeFileSync(path.join(dist, "assets/vendor-def.js"), "b".repeat(5000));
    writeFileSync(path.join(dist, "assets/three-lazy.js"), "c".repeat(900_000));
    const { files, total } = measureInitialJs(dist);
    expect(files).toHaveLength(2);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThan(BUDGET_BYTES);
  });

  it("is over budget for a big initial chunk", () => {
    const dist = mkdtempSync(path.join(tmpdir(), "op-budget-"));
    mkdirSync(path.join(dist, "assets"));
    copyFileSync(fixture, path.join(dist, "index.html"));
    // Random-looking bytes do not compress, so this is over 250 KB gzipped.
    const noise = randomBytes(400_000);
    writeFileSync(path.join(dist, "assets/index-abc.js"), noise);
    writeFileSync(path.join(dist, "assets/vendor-def.js"), "x");
    expect(measureInitialJs(dist).total).toBeGreaterThan(BUDGET_BYTES);
  });

  it("shares each file's gzip size among its modules and adds them up", () => {
    const files = [
      { file: "assets/index-abc.js", gzipBytes: 1000 },
      { file: "assets/vendor-def.js", gzipBytes: 600 },
    ];
    const report = {
      "assets/index-abc.js": [
        { module: "apps/web/src/main.tsx", weight: 1 },
        { module: "react-dom/client.js", weight: 3 },
      ],
      "assets/vendor-def.js": [{ module: "react-dom/client.js", weight: 9 }],
      "assets/lazy-xyz.js": [{ module: "cmdk/index.js", weight: 50 }],
    };
    expect(moduleSizes(files, report)).toEqual([
      { module: "react-dom/client.js", gzipBytes: 1350 },
      { module: "apps/web/src/main.tsx", gzipBytes: 250 },
    ]);
  });

  it("has no module sizes when the report is from another build", () => {
    const files = [{ file: "assets/index-new.js", gzipBytes: 10 }];
    expect(moduleSizes(files, { "assets/index-old.js": [] })).toBeNull();
  });

  it("tells our own code from a package's", () => {
    expect(isOwnCode("apps/web/src/app/shell/AppShell.tsx")).toBe(true);
    expect(isOwnCode("packages/shared/src/roles.ts")).toBe(true);
    expect(isOwnCode("react-dom/cjs/react-dom-client.production.js")).toBe(
      false,
    );
  });

  it("names a module by its package path or its repository path", () => {
    const root = "C:/repo";
    expect(
      moduleName(
        String.raw`C:\repo\node_modules\.pnpm\react@19\node_modules\react\index.js`,
        root,
      ),
    ).toBe("react/index.js");
    expect(moduleName("C:/repo/apps/web/src/main.tsx?v=1", root)).toBe(
      "apps/web/src/main.tsx",
    );
    expect(moduleName("\u0000rolldown/runtime.js", root)).toBe(
      "rolldown/runtime.js",
    );
  });
});

describe("developers-only text", () => {
  const planned = {
    badge: "Planned",
    lists: { a: ["A sentence that is long enough"] },
  };

  it("is found in a build that contains it, and only there", () => {
    const dist = mkdtempSync(path.join(tmpdir(), "op-planned-"));
    mkdirSync(path.join(dist, "assets"));
    writeFileSync(path.join(dist, "assets/clean.js"), 'x="Planned";y=1');
    expect(findPlannedText(dist, planned)).toEqual([]);
    const leak = path.join(dist, "assets/leak.js");
    writeFileSync(leak, 'x="A sentence that is long enough"');
    expect(findPlannedText(dist, planned)).toEqual([leak]);
  });
});

describe("pdf.js and the worker file", () => {
  /** A build with the fixture's two initial files and one lazy chunk. */
  function build(initial, lazy) {
    const dist = mkdtempSync(path.join(tmpdir(), "op-pdfjs-"));
    mkdirSync(path.join(dist, "assets"));
    copyFileSync(fixture, path.join(dist, "index.html"));
    writeFileSync(path.join(dist, "assets/index-abc.js"), initial);
    writeFileSync(path.join(dist, "assets/vendor-def.js"), "x=1");
    writeFileSync(path.join(dist, "assets/pdf-lazy.js"), lazy);
    return dist;
  }
  const pdfJsText =
    'throw new Error(`No "GlobalWorkerOptions.workerSrc" set.`)';

  it("passes when pdf.js is only in a chunk that loads later", () => {
    const dist = build("a=1", pdfJsText);
    expect(findPdfJsInInitial(dist, measureInitialJs(dist).files)).toEqual([]);
  });

  it("fails when an initial file holds pdf.js, and names the file", () => {
    const dist = build(`a=1;${pdfJsText}`, pdfJsText);
    expect(findPdfJsInInitial(dist, measureInitialJs(dist).files)).toEqual([
      "assets/index-abc.js",
    ]);
  });

  it("finds a .mjs file anywhere in dist, and nothing in a build of .js files", () => {
    const dist = build("a=1", "b=2");
    expect(findModuleFiles(dist)).toEqual([]);
    const worker = path.join(dist, "assets/pdf.worker.min-abc.mjs");
    writeFileSync(worker, "export {}");
    expect(findModuleFiles(dist)).toEqual([worker]);
  });

  // The script is the second fence that keeps pdf.js out of the first load, so
  // what matters is its exit status, which only a run of main() shows.
  /** Runs the script against a dist, as `pnpm budget` does. */
  function run(dist) {
    return spawnSync(
      process.execPath,
      [path.join(import.meta.dirname, "check-bundle-budget.mjs"), dist],
      { encoding: "utf8" },
    );
  }

  it("exits 0 for a clean build", () => {
    const result = run(build("a=1", pdfJsText));
    expect(result.stdout).toContain("No pdf.js in the initial files.");
    expect(result.status).toBe(0);
  });

  it("exits 1 when an initial file holds pdf.js, and names the file", () => {
    const result = run(build(`a=1;${pdfJsText}`, "b=2"));
    expect(result.stdout).toContain(
      "pdf.js found in the initial files: assets/index-abc.js",
    );
    expect(result.status).toBe(1);
  });

  it("exits 1 when the build holds a .mjs file", () => {
    const dist = build("a=1", "b=2");
    writeFileSync(
      path.join(dist, "assets/pdf.worker.min-abc.mjs"),
      "export {}",
    );
    const result = run(dist);
    expect(result.stdout).toContain(".mjs files in the build:");
    expect(result.status).toBe(1);
  });
});
