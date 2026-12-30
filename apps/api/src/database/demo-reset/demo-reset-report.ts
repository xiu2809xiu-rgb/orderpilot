import { errorNameOf } from "../../common/error-name.js";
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

/**
 * An error by its name and its short code, such as P2010 or ECONNREFUSED. Never
 * its message, which could carry a connection string or a row.
 */
export function failureWords(error: unknown): string {
  const code: unknown =
    error instanceof Error && "code" in error ? error.code : undefined;
  return typeof code === "string" && /^[A-Z][A-Z0-9_]{2,30}$/.test(code)
    ? `${errorNameOf(error)} ${code}`
    : errorNameOf(error);
}

/** True when a person has something to look at. */
export function leftOver(result: DemoResetResult): boolean {
  return result.filesLeft > 0 || !result.redisEmptied;
}
