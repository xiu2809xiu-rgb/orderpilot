/**
 * JSON with its keys sorted and no whitespace, so the same value is the same
 * text whatever order its keys were written in. A key whose value is
 * `undefined` is left out, as `JSON.stringify` leaves it out.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
    return `{${entries.join(",")}}`;
  }
  // JSON has no undefined: it is a null in a list, as JSON.stringify writes it there.
  return value === undefined ? "null" : JSON.stringify(value);
}
