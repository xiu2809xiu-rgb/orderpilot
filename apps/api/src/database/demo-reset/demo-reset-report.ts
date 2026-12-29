import type { DemoResetResult } from "./demo-reset.service.js";

const count = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

/** The lines the script prints: numbers and the name of the copy, nothing a visitor wrote. */
export function reportLines(result: DemoResetResult, backup: string): string[] {
  const { removed, filesDeleted, filesLeft, redisEmptied } = result;
  return [
    "The demo is back at its sample data.",
    `Gone: ${count(removed.orders, "order", "orders")}, ${count(removed.documents, "document", "documents")}, ${count(filesDeleted, "stored file", "stored files")} and ${count(removed.auditEvents, "audit event", "audit events")}.`,
    `How it was before is in ${backup}.`,
    ...(filesLeft === 0
      ? []
      : [
          `LEFT OVER: ${count(filesLeft, "file", "files")} in the document store could not be deleted.`,
        ]),
    ...(redisEmptied
      ? []
      : ["LEFT OVER: Redis did not answer, so old jobs are still in it."]),
  ];
}

/** True when a person has something to look at. */
export function leftOver(result: DemoResetResult): boolean {
  return result.filesLeft > 0 || !result.redisEmptied;
}
