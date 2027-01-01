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
import { isHelper, moduleName } from "../bundle-report.ts";
import {
  BUDGET_BYTES,
  MAX_FILES,
  TOP,
  findMixedFiles,
  findModuleFiles,
  findPdfJsInInitial,
  findPlannedText,
  initialScripts,
  isOwnCode,
  measureInitialJs,
  moduleSizes,
} from "./check-bundle-budget.mjs";

/** What Rolldown and Vite put into a build: no package, and not ours. */
const HELPERS = [
  "rolldown/runtime.js",
  "vite/preload-helper.js",
  "@oxc-project+runtime@0.161.0/helpers/esm/usingCtx.js",
  "__vite-browser-external",
];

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

  it("knows the modules that the build tools add themselves", () => {
    const root = "C:/repo";
    const added = HELPERS.map((name) => `\u0000${name}`);
    for (const id of added) expect(isHelper(id, root), id).toBe(true);
    const others = [
      String.raw`C:\repo\node_modules\.pnpm\react@19\node_modules\react\index.js`,
      "\u0000C:/repo/node_modules/react/index.js?commonjs-exports",
      "C:/repo/node_modules/vite/dist/client/env.mjs",
      "D:/store/node_modules/react/index.js",
      "C:/repo/apps/web/src/main.tsx?v=1",
    ];
    for (const id of others) expect(isHelper(id, root), id).toBe(false);
  });
});

describe("our own code and the packages", () => {
  const own = { module: "apps/web/src/app/App.tsx", weight: 400 };
  const shared = { module: "packages/shared/src/roles.ts", weight: 30 };
  const icon = { module: "lucide-react/dist/esm/icons/bell.mjs", weight: 20 };
  const react = { module: "react-dom/client.js", weight: 900 };
  const zod = { module: "zod/v4/core/parse.js", weight: 70 };
  const files = [
    { file: "assets/vendor-def.js", gzipBytes: 900 },
    { file: "assets/web-abc.js", gzipBytes: 450 },
  ];
  /** What is astray when the two files hold these modules. */
  const astray = (vendor, web) =>
    findMixedFiles(files, {
      "assets/vendor-def.js": vendor,
      "assets/web-abc.js": web,
    });

  it("may share no file, but for the icons our code draws and the bundler's helpers", () => {
    const helpers = HELPERS.map((module) => ({
      module,
      weight: 10,
      helper: true,
    }));
    expect(
      astray([react, zod, ...helpers], [own, shared, icon, ...helpers]),
    ).toEqual([]);
  });

  it("does not take a package for a helper by its name", () => {
    const client = { module: "vite/dist/client/env.mjs", weight: 5 };
    expect(astray([react], [own, client])).toEqual([
      { file: "assets/web-abc.js", astray: [client.module] },
    ]);
  });

  it("names a module of ours among the packages", () => {
    expect(astray([react, zod, shared], [own, icon])).toEqual([
      { file: "assets/vendor-def.js", astray: [shared.module] },
    ]);
  });

  it("names a package in our own file", () => {
    expect(astray([react], [own, shared, icon, zod])).toEqual([
      { file: "assets/web-abc.js", astray: [zod.module] },
    ]);
  });

  it("counts an icon as ours, so that a new one does not renew the packages", () => {
    expect(astray([react, zod, icon], [own, shared])).toEqual([
      { file: "assets/vendor-def.js", astray: [icon.module] },
    ]);
  });

  it("are not known when the report is from another build", () => {
    expect(findMixedFiles(files, { "assets/vendor-old.js": [] })).toBeNull();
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
  const own = { module: "apps/web/src/main.tsx", weight: 5 };
  const react = { module: "react-dom/client.js", weight: 9 };
  /** Runs the script against a dist and a report of what its files hold. */
  function run(
    dist,
    holds = {
      "assets/index-abc.js": [own],
      "assets/vendor-def.js": [react],
    },
  ) {
    const report = path.join(
      mkdtempSync(path.join(tmpdir(), "op-report-")),
      "report.json",
    );
    writeFileSync(report, JSON.stringify(holds));
    return spawnSync(
      process.execPath,
      [
        path.join(import.meta.dirname, "check-bundle-budget.mjs"),
        dist,
        `--report=${report}`,
      ],
      { encoding: "utf8" },
    );
  }

  /** A build whose first load is in this many files: a package, and the rest ours. */
  function scattered(count) {
    const dist = build("a=1", "b=2");
    const names = Array.from(
      { length: count },
      (_, at) => `assets/part${String(at)}-abc.js`,
    );
    for (const name of names) writeFileSync(path.join(dist, name), "x=1");
    writeFileSync(
      path.join(dist, "index.html"),
      names
        .map((name) => `<link rel="modulepreload" href="/${name}">`)
        .join(""),
    );
    return run(
      dist,
      Object.fromEntries(names.map((name, at) => [name, [at ? own : react]])),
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

  it("exits 1 for a first load over its budget, and says by how much", () => {
    // Random text does not pack, so it weighs more than the budget in gzip too.
    const heavy = randomBytes(BUDGET_BYTES + 5_000).toString("base64");
    const result = run(build(`a="${heavy}"`, "b=2"));
    expect(result.stdout).toMatch(/OVER the 250\.0 KB budget by \d+\.\d KB/);
    expect(result.status).toBe(1);
  });

  it("exits 0 for as many initial files as are allowed", () => {
    const result = scattered(MAX_FILES);
    expect(result.stdout).toContain(`in ${String(MAX_FILES)} files`);
    expect(result.status).toBe(0);
  });

  it("exits 1 for one initial file more, and says where to look", () => {
    const result = scattered(MAX_FILES + 1);
    expect(result.stdout).toContain(
      `More than ${String(MAX_FILES)} initial files`,
    );
    expect(result.stdout).toContain("codeSplitting.groups in vite.config.ts");
    expect(result.status).toBe(1);
  });

  it("exits 1 when our own code is among the packages, and names the file and the module", () => {
    const result = run(build("a=1", "b=2"), {
      "assets/index-abc.js": [],
      "assets/vendor-def.js": [react, own],
    });
    expect(result.stdout).toContain(
      "assets/vendor-def.js holds our own code and packages together (apps/web/src/main.tsx)",
    );
    expect(result.stdout).toContain("codeSplitting.groups in vite.config.ts");
    expect(result.status).toBe(1);
  });

  it("names the first few of many modules astray, and counts the rest", () => {
    const many = Array.from({ length: TOP + 2 }, (_, at) => ({
      module: `apps/web/src/part${String(at)}.ts`,
      weight: 1,
    }));
    const { stdout } = run(build("a=1", "b=2"), {
      "assets/index-abc.js": [],
      "assets/vendor-def.js": [{ ...react, weight: 99 }, ...many],
    });
    const few = many.slice(0, TOP).map(({ module }) => module);
    expect(stdout).toContain(`(${few.join(", ")} and 2 more)`);
  });

  describe("when the report does not tell our own code from the packages", () => {
    const UNTOLD = "does not tell our own code from the packages";
    const icon = { module: "lucide-react/dist/esm/icons/bell.mjs", weight: 2 };

    /** Runs the script on a build that took this path for the repository's. */
    function builtIn(root) {
      const [main, shared, dom] = [
        "C:/repo/apps/web/src/main.tsx",
        // An alias of vite.config.ts leads here, so it has the path that the build took.
        `${root}/packages/shared/src/roles.ts`,
        "C:/repo/node_modules/react-dom/client.js",
      ].map((id) => ({
        module: moduleName(id, root),
        weight: 5,
        helper: isHelper(id, root),
      }));
      return run(build("a=1", "b=2"), {
        "assets/index-abc.js": [main, shared, icon],
        "assets/vendor-def.js": [dom],
      });
    }

    it("exits 1 when the folder was opened in other capitals than it has on disk", () => {
      expect(builtIn("C:/repo").status).toBe(0);
      const result = builtIn("C:/Repo");
      expect(result.stdout).toContain(UNTOLD);
      expect(result.status).toBe(1);
    });

    it.each([
      ["every module", [own, react]],
      ["our own code", [own]],
      ["the packages", [react]],
    ])("exits 1 when the report takes %s for helpers", (_, taken) => {
      const [ours, packages] = [own, react].map((entry) =>
        taken.includes(entry) ? { ...entry, helper: true } : entry,
      );
      const result = run(build("a=1", "b=2"), {
        // An icon is not proof enough: it has the same name in every folder.
        "assets/index-abc.js": [ours, icon],
        "assets/vendor-def.js": [packages],
      });
      expect(result.stdout).toContain(UNTOLD);
      expect(result.status).toBe(1);
    });
  });

  it("exits 1 when the build has no report, which would leave the files unchecked", () => {
    const result = run(build("a=1", "b=2"), { "assets/other.js": [own] });
    expect(result.stdout).toContain("this build has no report");
    expect(result.status).toBe(1);
  });
});
