import type { AuditPackContents, AuditPackLeftOut } from "@orderpilot/shared";
import type { PackFile, PackPaper, PackPlan } from "./pack-types.js";

/** One pack is made on one small server while people work on it. A larger scope is asked for in parts. */
export const MOST_FILES = 3_000;
export const MOST_BYTES = 300 * 1_048_576;

export function papersOf(plan: PackPlan): readonly PackPaper[] {
  return [...plan.orders.flatMap((order) => order.papers), ...plan.loose];
}

export function filesOf(papers: readonly PackPaper[]): readonly PackFile[] {
  return papers.flatMap(({ file }) =>
    file !== null && "read" in file ? [file] : [],
  );
}

/** What a person is told before they ask for the pack. */
export function contentsOf(plan: PackPlan): AuditPackContents {
  const papers = papersOf(plan);
  const files = filesOf(papers);
  const leftOut = new Map<AuditPackLeftOut, number>();
  for (const { file } of papers) {
    if (file === null || "read" in file) continue;
    leftOut.set(file.leftOut, (leftOut.get(file.leftOut) ?? 0) + 1);
  }
  const bytes = files.reduce((sum, { byteSize }) => sum + byteSize, 0);
  return {
    scope: plan.scope,
    title: plan.title,
    orders: plan.orders.length,
    files: files.length,
    leftOut: [...leftOut].map(([why, count]) => ({ why, papers: count })),
    state:
      plan.orders.length === 0 && plan.loose.length === 0
        ? "empty"
        : files.length > MOST_FILES || bytes > MOST_BYTES
          ? "too_large"
          : "ready",
  };
}
