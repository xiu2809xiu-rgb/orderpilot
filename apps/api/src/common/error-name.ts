/**
 * The class of an error, for a log line or a column that must not hold its
 * text: a message can quote the data that caused it.
 */
export function errorNameOf(error: unknown): string {
  return error instanceof Error ? error.name : "NonError";
}
