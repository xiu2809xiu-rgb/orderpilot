// The silent ways for a run to pass, shared by the gate of the typed-field
// figures (#632): a case that never ran leaves the figure as it was, a case
// that came twice counts twice, and a case that nobody asked for pads the
// figure. AccuracyGate and TypeGate hold the same checks in their own bodies,
// word for word, and are not edited, so the PO text and the type text cannot
// move (ADR 0093, ADR 0097). A test feeds one fault to the three gates and pins
// that they give the same sentence.

export const NO_RESULTS = "The run returned no results.";

/** What the checks need of one result: its case, and why it has no score if it has none. */
export interface SilentPassRow {
  readonly caseId: string;
  /** The reason the case ended in an error ("no score" when it carries none), or null when it has a score. */
  readonly failure: string | null;
}

/**
 * One plain sentence for each silent way that was used, in the order the other
 * gates write them. The caller handles an empty run first, with NO_RESULTS.
 */
export function silentPassFailures(
  rows: readonly SilentPassRow[],
  expectedIds: readonly string[],
): string[] {
  const failures: string[] = [];
  const seen = new Map<string, number>();
  for (const r of rows) seen.set(r.caseId, (seen.get(r.caseId) ?? 0) + 1);
  const missing = expectedIds.filter((id) => !seen.has(id));
  const repeated = [...seen].filter(([, n]) => n > 1).map(([id]) => id);
  const unknown = [...seen.keys()].filter((id) => !expectedIds.includes(id));
  if (rows.length !== expectedIds.length) {
    failures.push(
      `The run returned ${String(rows.length)} results but ${String(expectedIds.length)} were expected.`,
    );
  }
  if (missing.length > 0) {
    failures.push(`No result for: ${missing.join(", ")}.`);
  }
  if (repeated.length > 0) {
    failures.push(`More than one result for: ${repeated.join(", ")}.`);
  }
  if (unknown.length > 0) {
    failures.push(
      `Results for cases that were not asked for: ${unknown.join(", ")}.`,
    );
  }
  const errored = rows.filter((r) => r.failure !== null);
  if (errored.length > 0) {
    failures.push(
      `${String(errored.length)} cases ended in an error and count as failed: ${errored
        .map((r) => `${r.caseId} (${String(r.failure)})`)
        .join("; ")}.`,
    );
  }
  return failures;
}
