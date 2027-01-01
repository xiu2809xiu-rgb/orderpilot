import type { CheckException, MaskedField } from "@orderpilot/shared";

/** A value as a file writes it: the value, or the word for hidden where the server masked it. */
function written(field: MaskedField, hidden: string): string {
  return field.masked || field.value === null ? hidden : field.value;
}

/**
 * What a file of the queue writes for the columns whose values the server may
 * mask (#291). A masked value is written as the word for hidden, as on the
 * Orders and Items pages, so a file never says "null" or leaves a blank that
 * reads as no difference. The server sends no figure for it, so there is none
 * to write.
 */
export function exceptionExports(hidden: string) {
  return {
    discrepancy: (row: CheckException) =>
      `${row.summary} (${written(row.difference, hidden)})`,
    expected: (row: CheckException) => written(row.expected, hidden),
    actual: (row: CheckException) => written(row.actual, hidden),
  };
}
