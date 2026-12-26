import type { z } from "zod";

const MOST_ISSUES = 5;

/**
 * Where a parse failed, for the log: the path and zod's code of at most five
 * issues. It never reads `message`, `input`, `received` or `expected`, because
 * those can hold what the other system sent, and that may be a name, an
 * account number or something planted. An array index is written `*`.
 */
export function describeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, MOST_ISSUES)
    .map((issue) => {
      const path = issue.path
        .map((part) => (typeof part === "string" ? part : "*"))
        .join(".");
      return `${path === "" ? "(root)" : path}: ${issue.code}`;
    })
    .join("; ");
}
