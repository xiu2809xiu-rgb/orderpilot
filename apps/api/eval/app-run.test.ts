import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { figuresOf } from "./accuracy-report.js";
import { readersOf, type AppReader } from "./app-results.js";
import {
  appDisclaimer,
  appRunOf,
  appRunSchema,
  compareRuns,
  readerLabel,
  runFileName,
  singaporeTime,
  type AppRun,
} from "./app-run.js";
import { loadCases } from "./eval-catalogue.js";
import { renderReport } from "./report-text.js";

// The comparison of models (criterion 2 of #74): each run of pnpm eval:app is
// kept with the model the app named, and pnpm eval:compare puts the runs side
// by side. A run is only as honest as its label, so the label comes from the
// app's own fields response, never from the person (ADR 0093).

const MOCK: AppReader = {
  mock: true,
  model: "mock-po-rules",
  promptVersion: "po-2",
};
const REAL: AppReader = {
  mock: false,
  model: "claude-opus-5-5",
  promptVersion: "po-2",
};

const runOf = (
  at: string,
  readers: readonly AppReader[],
  asked: readonly string[],
  pass = true,
): AppRun =>
  appRunOf({
    at: new Date(at),
    readers,
    asked,
    holdoutAsked: 0,
    errors: 0,
    pass,
    figures: figuresOf([]),
  });

describe("the model of a run", () => {
  it("is each reader the app named, once, and none for a document with no fields", () => {
    const json = JSON.stringify({
      asked: ["a", "b", "c"],
      holdoutAsked: 0,
      results: [
        { caseId: "a", error: null, reader: REAL, fields: [] },
        { caseId: "b", error: null, reader: REAL, fields: [] },
        {
          caseId: "c",
          error: "the document ended FAILED",
          reader: null,
          fields: [],
        },
      ],
    });
    expect(readersOf(json)).toEqual([REAL]);
    expect(readerLabel([REAL])).toBe("claude-opus-5-5 (prompt po-2)");
    expect(readerLabel([MOCK])).toBe("Mock AI (mock-po-rules, prompt po-2)");
    expect(readerLabel([MOCK, REAL])).toMatch(/^more than one: /);
    expect(readerLabel([])).toBe("no model named");
  });

  it("names the file by its time and model, so a folder lists runs in order", () => {
    expect(runFileName(runOf("2026-12-18T07:12:05.123Z", [REAL], []))).toBe(
      "2026-12-18T07-12-05-123Z-claude-opus-5-5.json",
    );
    expect(
      runFileName(runOf("2026-12-18T07:12:05.000Z", [MOCK, REAL], [])),
    ).toMatch(/-mixed\.json$/);
    expect(runFileName(runOf("2026-12-18T07:12:05.000Z", [], []))).toMatch(
      /-unread\.json$/,
    );
  });
});

describe("the words of an app report", () => {
  it("never call a real model's run a run of the Mock AI rules", () => {
    const real = renderReport({
      mode: readerLabel([REAL]),
      results: [],
      appMode: true,
      disclaimer: appDisclaimer([REAL]),
      expected: { caseIds: [], holdoutPerLayout: 0, layouts: [] },
    }).text;
    expect(real).not.toContain("Mock AI");
    expect(real).toContain("The app read these POs with claude-opus-5-5");
    expect(real).toContain("not how well it reads every customer's PO");
  });

  it("say a run the app's Mock AI read only shows the command works, a mixed run is not one model's, and a run with no model named says nothing about any", () => {
    expect(appDisclaimer([MOCK])).toContain(
      "It is not a measure of accuracy on real documents.",
    );
    expect(appDisclaimer([])).not.toContain("Mock AI");
    expect(appDisclaimer([])).toContain("says nothing about any model");
    expect(appDisclaimer([MOCK, REAL])).toContain("not one model's");
  });
});

describe("runs side by side", () => {
  it("shows each run in Singapore time, to the second", () => {
    expect(singaporeTime("2026-12-17T22:25:13.000Z")).toBe(
      "2026-12-18 06:25:13 SGT",
    );
  });

  it("lists every run oldest first, with its model, documents, figures and gate", () => {
    const text = compareRuns([
      runOf("2026-12-18T09:00:00.000Z", [REAL], ["a", "b"], false),
      runOf("2026-12-18T08:00:00.000Z", [MOCK], ["b", "a"]),
    ]);
    const rows = text.split("\n").filter((l) => l.startsWith("| 2026"));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Mock AI (mock-po-rules, prompt po-2)");
    expect(rows[0]).toMatch(/\| PASS \|$/);
    expect(rows[1]).toContain("claude-opus-5-5 (prompt po-2)");
    expect(rows[1]).toMatch(/\| FAIL \|$/);
    expect(text).toContain("Every run asked for the same documents.");
  });

  it("says when the runs did not ask for the same documents, and when there are none", () => {
    expect(
      compareRuns([
        runOf("2026-12-18T08:00:00.000Z", [MOCK], ["a"]),
        runOf("2026-12-18T09:00:00.000Z", [REAL], ["a", "b"]),
      ]),
    ).toContain("not like for like");
    expect(compareRuns([])).toContain("No runs yet.");
  });
});

describe("pnpm eval:compare after pnpm eval:app, through the command line", () => {
  const folder = mkdtempSync(join(tmpdir(), "eval-runs-"));
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  const api = resolve(import.meta.dirname, "..");
  const tsx = resolve(api, "node_modules/tsx/dist/cli.mjs");
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, [tsx, "eval/eval-cli.ts", ...args], {
      cwd: api,
      encoding: "utf8",
    });
  const cliFrom = (startedIn: string, ...args: string[]) =>
    spawnSync(process.execPath, [tsx, "eval/eval-cli.ts", ...args], {
      cwd: api,
      encoding: "utf8",
      env: { ...process.env, INIT_CWD: startedIn },
    });

  it("keeps each scored run with its model, and puts the kept runs side by side", () => {
    const demo = loadCases().find((c) => c.set === "demo");
    if (demo === undefined) throw new Error("no demo case");
    const fieldsOf = (wrong: boolean) =>
      demo.truth.map((t) => ({
        id: t.id,
        value: wrong && t.id === "poNumber" ? "WRONG-1" : t.value,
        confidence: 0.95,
      }));
    for (const [reader, wrong] of [
      [MOCK, false],
      [REAL, true],
    ] as const) {
      const file = join(folder, "app-fields.json");
      writeFileSync(
        file,
        JSON.stringify({
          asked: [demo.id],
          holdoutAsked: 0,
          results: [
            { caseId: demo.id, error: null, reader, fields: fieldsOf(wrong) },
          ],
        }),
      );
      cli("score-app", file, folder);
    }
    const kept = readdirSync(join(folder, "app-runs"));
    expect(kept).toHaveLength(2);
    for (const name of kept) {
      appRunSchema.parse(
        JSON.parse(readFileSync(join(folder, "app-runs", name), "utf8")),
      );
    }
    writeFileSync(join(folder, "app-runs", "notes.json"), "{}");

    const compared = cli("compare", folder);
    expect(compared.status).toBe(0);
    expect(compared.stdout).toContain("Mock AI (mock-po-rules, prompt po-2)");
    expect(compared.stdout).toContain("claude-opus-5-5 (prompt po-2)");
    expect(compared.stdout).toContain(
      "Not a run file, so left out: notes.json.",
    );
    expect(readFileSync(join(folder, "compare.md"), "utf8")).toBe(
      compared.stdout,
    );
    expect(readFileSync(join(folder, "app-report.md"), "utf8")).toContain(
      "The app read these POs with claude-opus-5-5",
    );
  });

  it("takes a folder named on the command line from where pnpm was started, not from apps/api", () => {
    const parent = mkdtempSync(join(tmpdir(), "eval-from-"));
    try {
      mkdirSync(join(parent, "mine", "app-runs"), { recursive: true });
      const compared = cliFrom(parent, "compare", "mine");
      expect(compared.status).toBe(0);
      expect(compared.stdout).toContain("No runs yet.");
      expect(existsSync(join(parent, "mine", "compare.md"))).toBe(true);
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });

  it("stops on a runs folder it cannot read, rather than saying there are no runs", () => {
    const parent = mkdtempSync(join(tmpdir(), "eval-broken-"));
    try {
      writeFileSync(join(parent, "app-runs"), "not a folder");
      const compared = cli("compare", parent);
      expect(compared.status).not.toBe(0);
      expect(compared.stdout).not.toContain("No runs yet.");
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });
});
