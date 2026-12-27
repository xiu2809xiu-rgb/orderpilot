/** The calls of a Prisma model that change rows. Every other one only reads. */
const WRITES: ReadonlySet<string> = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);

/**
 * True when a call changed at least one row. The calls for many rows succeed
 * with none, and a sweep that finds nothing to do makes one every minute.
 */
export function changesRows(operation: string, answer: unknown): boolean {
  if (!WRITES.has(operation)) return false;
  if (Array.isArray(answer)) return answer.length > 0;
  if (!operation.includes("Many")) return true;
  return !(
    typeof answer === "object" &&
    answer !== null &&
    "count" in answer &&
    answer.count === 0
  );
}
