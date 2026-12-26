import type { StockLevelRecord } from "./records.js";

/** The numbers asked for, each once, in the order they first appear. */
export function distinctInOrder(itemNos: readonly string[]): string[] {
  return [...new Set(itemNos)];
}

/**
 * Keeps only the levels that were asked for, in the order the numbers first
 * appear. An item that does not exist is simply absent. The offline connector
 * and the adapter's whole-read fallback both answer through this, so a narrow
 * read and a whole read can never differ in what they return.
 */
export function onlyRequested(
  levels: readonly StockLevelRecord[],
  itemNos: readonly string[],
): StockLevelRecord[] {
  const byNo = new Map(levels.map((level) => [level.itemNo, level]));
  const answer: StockLevelRecord[] = [];
  for (const no of distinctInOrder(itemNos)) {
    const level = byNo.get(no);
    if (level !== undefined) answer.push(level);
  }
  return answer;
}
