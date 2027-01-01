import { recordNumberSchema, type RecordType } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { ConflictError } from "../../common/domain-error.js";
import type { RecordNumberService } from "../workflows/record-number.service.js";
import { SprNumberAllocator } from "./spr-number.allocator.js";

const at = new Date("2026-11-08T02:00:00Z");

/** The allocator over a counter of the day that hands out `sequence` next. */
function counterAt(sequence: string) {
  const asked: { type: RecordType; at: Date }[] = [];
  const numbers = {
    next: (type: RecordType, moment: Date) => {
      asked.push({ type, at: moment });
      return Promise.resolve(`${type}-20261108-${sequence}`);
    },
  };
  return {
    asked,
    allocator: new SprNumberAllocator(
      numbers as unknown as RecordNumberService,
    ),
  };
}

describe("the numbers of stored SPRs", () => {
  it("are of the SPR type, for the moment it is asked at", async () => {
    const { allocator, asked } = counterAt("0001");
    const first = await allocator.next(at);
    expect(first).toBe("SPR-20261108-0001");
    expect(recordNumberSchema.safeParse(first).success).toBe(true);
    expect(asked).toEqual([{ type: "SPR", at }]);
  });

  it("end before the samples' begin: the last is 9000, and after it a save is refused in words", async () => {
    await expect(counterAt("9000").allocator.next(at)).resolves.toBe(
      "SPR-20261108-9000",
    );
    for (const sequence of ["9001", "9999", "10000"])
      await expect(
        counterAt(sequence).allocator.next(at),
        sequence,
      ).rejects.toThrow(
        new ConflictError(
          "Every SPR number of today is taken. Save this draft tomorrow.",
        ),
      );
  });
});
