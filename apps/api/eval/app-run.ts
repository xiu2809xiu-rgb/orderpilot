import { z } from "zod";
import type { Figures } from "./accuracy-report.js";
import { appReaderSchema, type AppReader } from "./app-results.js";

// One run of `pnpm eval:app`, kept as a small file in eval-out/app-runs, so that
// runs made with different models can be put side by side (`pnpm
// eval:compare`). The app decides which model reads, so each run records the
// model its fields response named, never the one a person meant to set (ADR 0093).

const tallySchema = z.object({
  total: z.int().min(0),
  correct: z.int().min(0),
  rate: z.number().min(0).max(1),
});

export const appRunSchema = z.object({
  at: z.iso.datetime(),
  readers: z.array(appReaderSchema),
  asked: z.array(z.string()),
  holdoutAsked: z.int().min(0),
  errors: z.int().min(0),
  pass: z.boolean(),
  figures: z.object({
    documents: z.int().min(0),
    documentsCorrect: z.int().min(0),
    fields: tallySchema,
    perDocumentMean: z.number().min(0).max(1),
    required: tallySchema,
    critical: tallySchema,
    confidentFaults: z.int().min(0),
    invented: z.int().min(0),
  }),
});
export type AppRun = z.infer<typeof appRunSchema>;

export function appRunOf(input: {
  readonly at: Date;
  readonly readers: readonly AppReader[];
  readonly asked: readonly string[];
  readonly holdoutAsked: number;
  readonly errors: number;
  readonly pass: boolean;
  readonly figures: Figures;
}): AppRun {
  const f = input.figures;
  return {
    at: input.at.toISOString(),
    readers: [...input.readers],
    asked: [...input.asked],
    holdoutAsked: input.holdoutAsked,
    errors: input.errors,
    pass: input.pass,
    figures: {
      documents: f.documents,
      documentsCorrect: f.documentsCorrect,
      fields: f.fields,
      perDocumentMean: f.perDocumentMean,
      required: f.required,
      critical: f.critical,
      confidentFaults: f.wrongAtNinety + f.inventedAtNinety,
      invented: f.invented,
    },
  };
}

const labelOf = (r: AppReader): string =>
  r.mock
    ? `Mock AI (${r.model}, prompt ${r.promptVersion})`
    : `${r.model} (prompt ${r.promptVersion})`;

/** How a person reads the model of a run, for example "Mock AI (mock-po-rules, prompt po-2)". */
export function readerLabel(readers: readonly AppReader[]): string {
  const [first, ...rest] = readers;
  if (first === undefined) return "no model named";
  return rest.length === 0
    ? labelOf(first)
    : `more than one: ${readers.map(labelOf).join("; ")}`;
}

/** The file of a run: its time, then its model, so a folder lists runs in order. */
export function runFileName(run: AppRun): string {
  const [first, ...rest] = run.readers;
  const model =
    first === undefined ? "unread" : rest.length > 0 ? "mixed" : first.model;
  const slug = model
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${run.at.replace(/[:.]/g, "-")}-${slug === "" ? "model" : slug}.json`;
}

/**
 * The paragraph under an app report's title. A run the Mock AI read shows only
 * that the command works; a real model's run measures that model on these
 * synthetic layouts, which is not the same as every customer's PO.
 */
export function appDisclaimer(readers: readonly AppReader[]): string {
  const [first, ...rest] = readers;
  if (rest.length > 0) {
    return `Synthetic demo data. The app used more than one model in this run (${readerLabel(readers)}), so the figure is not one model's. Run it again once the app's settings are steady.`;
  }
  if (first === undefined) {
    return "Synthetic demo data. No document was read, or the app did not say which model read them, so this figure says nothing about any model.";
  }
  if (first.mock) {
    return "Synthetic demo data. The app read these POs with its Mock AI, the rules that were written and tuned on these templates, so this run shows that `pnpm eval:app` works from end to end. It is not a measure of accuracy on real documents.";
  }
  return `Synthetic demo data. The app read these POs with ${first.model}, through its gateway, data policy and daily ceiling. The documents come from our generator's four templates and one Chromium-printed PO, so the figure says how well this model reads these synthetic layouts, not how well it reads every customer's PO.`;
}

const pct = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

const SINGAPORE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** A run's time as the team reads it: Singapore time, to the second, so two runs a minute apart differ. */
export function singaporeTime(iso: string): string {
  const part = Object.fromEntries(
    SINGAPORE.formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  return `${part.year ?? ""}-${part.month ?? ""}-${part.day ?? ""} ${part.hour ?? ""}:${part.minute ?? ""}:${part.second ?? ""} SGT`;
}

/** The runs side by side, oldest first, as Markdown. */
export function compareRuns(runs: readonly AppRun[]): string {
  if (runs.length === 0) {
    return "# Extraction accuracy: runs side by side\n\nNo runs yet. Run `pnpm eval:app` first: each run leaves a file in `eval-out/app-runs`.\n";
  }
  const sorted = [...runs].sort((a, b) => a.at.localeCompare(b.at));
  const sets = new Set(sorted.map((r) => [...r.asked].sort().join(",")));
  const rows = sorted.map((r) => {
    const f = r.figures;
    return `| ${singaporeTime(r.at)} | ${readerLabel(r.readers)} | ${String(f.documents)} of ${String(r.asked.length)} | ${String(f.fields.correct)} of ${String(f.fields.total)} (${pct(f.fields.rate)}) | ${pct(f.perDocumentMean)} | ${String(f.required.correct)} of ${String(f.required.total)} | ${String(f.critical.correct)} of ${String(f.critical.total)} | ${String(f.confidentFaults)} | ${String(f.invented)} | ${String(f.documentsCorrect)} | ${String(r.errors)} | ${r.pass ? "PASS" : "FAIL"} |`;
  });
  return [
    "# Extraction accuracy: runs side by side",
    "",
    "Synthetic demo data. Each row is one run of `pnpm eval:app`, read by the model the app was set to at the time. Documents counts those read of those asked for. Rows compare well only when they read the same documents.",
    "",
    sets.size > 1
      ? "These runs did not all ask for the same documents, so their figures are not like for like."
      : "Every run asked for the same documents.",
    "",
    "| Run | Model | Documents | Fields right | Mean per document | Required fields right | Match-critical right | Confident faults | Invented values | Documents all right | Errors | Gate |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}
