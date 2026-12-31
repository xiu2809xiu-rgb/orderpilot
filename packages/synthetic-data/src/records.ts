import {
  SAMPLE_SPR_SEQUENCE_FROM,
  formatRecordNumber,
  type RecordNumber,
  type RecordType,
} from "@orderpilot/shared";

/** Where a type's running numbers start, when that is not at 1. */
const FIRST: Partial<Record<RecordType, number>> = {
  SPR: SAMPLE_SPR_SEQUENCE_FROM,
};

/**
 * OrderPilot's own numbers in the shared format (`PI-20261102-0001`): a
 * prefix, the day, and a running number that starts again each day for each
 * type. One counter serves the whole dataset, so no number is used twice. The
 * SPRs start at 9001, out of reach of the numbers that stored SPRs get.
 */
export class RecordNumberer {
  private readonly counts = new Map<string, number>();

  next(type: RecordType, date: string): RecordNumber {
    const key = `${type}-${date}`;
    const last = this.counts.get(key);
    const sequence = last === undefined ? (FIRST[type] ?? 1) : last + 1;
    this.counts.set(key, sequence);
    // Ten in the morning in Singapore, so the day cannot slip across midnight.
    return formatRecordNumber(
      type,
      new Date(`${date}T02:00:00.000Z`),
      sequence,
    );
  }
}

/** A stable UUID for a row, so rows keep their id between runs. `space` keeps kinds of row apart. */
export function syntheticId(space: number, n: number): string {
  return `5a7d${space.toString(16).padStart(4, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}
