import { Inject, Injectable } from "@nestjs/common";
import { sprSourceOf, type RecordNumber } from "@orderpilot/shared";
import { ConflictError } from "../../common/domain-error.js";
import { RecordNumberService } from "../workflows/record-number.service.js";

/**
 * Hands out the numbers of stored SPRs (`SPR-20270101-0001`) from the record
 * number service. The counter joins the caller's transaction, so a draft that
 * is not saved leaves no gap.
 *
 * From 9001 on, a day's numbers are the samples' (ADR 0135). On a day that used
 * up the 9,000 before, a save is refused in words: the next number would name
 * two SPRs, and a person could then decide the wrong one. The refusal takes the
 * counter back with it, so the next day starts at 1 as always.
 */
@Injectable()
export class SprNumberAllocator {
  constructor(
    @Inject(RecordNumberService) private readonly numbers: RecordNumberService,
  ) {}

  async next(at: Date): Promise<RecordNumber> {
    const recordNo = await this.numbers.next("SPR", at);
    if (sprSourceOf(recordNo) === "sample")
      throw new ConflictError(
        "Every SPR number of today is taken. Save this draft tomorrow.",
      );
    return recordNo;
  }
}
