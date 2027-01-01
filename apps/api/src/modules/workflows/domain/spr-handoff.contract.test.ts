import { describe, expect, it } from "vitest";
import { ConflictError, DomainError } from "../../../common/domain-error.js";
import type {
  HandoffAnswer,
  HandoffPerson,
} from "../../orders/domain/order-handoff.js";
import {
  checkAnyRole,
  checkCorrection,
  checkCorrectionOutOfTurn,
  checkFirstSubmission,
  checkRefusals,
  checkRepeat,
  checkRollback,
  describeSprHandoffContract,
  type SprHandoffUnderTest,
} from "./spr-handoff.contract.js";
import { SprHandoff, type SprSubmitted } from "./spr-handoff.js";
import { stockSprOf } from "./stock-spr.js";

const NONE: HandoffAnswer = { effect: "none" };
const APPLIED: HandoffAnswer = { effect: "applied" };
const PERSON: HandoffPerson = {
  userId: "00000000-0000-4000-8000-0000000000a1",
  name: "Synthetic product manager",
  role: "PRODUCT_MANAGER",
};

interface Kept {
  readonly submissionNo: number;
  readonly rejected: boolean;
}

/** A small implementation that does what the port says, over a map. */
class InMemoryHandoff extends SprHandoff {
  readonly sprs = new Map<string, Kept>();

  submitted(fact: SprSubmitted): Promise<HandoffAnswer> {
    return Promise.resolve().then(() => this.take(fact));
  }

  protected take(fact: SprSubmitted): HandoffAnswer {
    const kept = this.sprs.get(fact.recordNo);
    if (kept && fact.submissionNo <= kept.submissionNo) return NONE;
    if (fact.submissionNo !== (kept?.submissionNo ?? 0) + 1) {
      throw new ConflictError("An earlier submission is missing.");
    }
    if (kept && !kept.rejected) throw new ConflictError("Not rejected.");
    stockSprOf(fact);
    return this.keep(fact);
  }

  protected keep(fact: SprSubmitted): HandoffAnswer {
    this.sprs.set(fact.recordNo, {
      submissionNo: fact.submissionNo,
      rejected: false,
    });
    return APPLIED;
  }
}

let serial = 0;

function under(handoff = new InMemoryHandoff(), rollsBack = true) {
  const marks = new Set<string>();
  const caller: NonNullable<SprHandoffUnderTest["caller"]> = {
    transaction: async (work) => {
      const before = { sprs: new Map(handoff.sprs), marks: new Set(marks) };
      try {
        return await work();
      } catch (error) {
        if (rollsBack) {
          handoff.sprs.clear();
          for (const [no, kept] of before.sprs) handoff.sprs.set(no, kept);
          marks.clear();
          for (const mark of before.marks) marks.add(mark);
        }
        throw error;
      }
    },
    write: (marker) => {
      marks.add(marker);
      return Promise.resolve();
    },
    isWritten: (marker) => Promise.resolve(marks.has(marker)),
  };
  return {
    handoff,
    productManager: PERSON,
    freshRecordNo: () => {
      serial += 1;
      return `SPR-20270104-${String(serial).padStart(4, "0")}`;
    },
    submissionKept: (no) =>
      Promise.resolve(handoff.sprs.get(no)?.submissionNo ?? null),
    reject: (no) => {
      const kept = handoff.sprs.get(no);
      if (!kept) throw new Error(`${no} is not kept`);
      handoff.sprs.set(no, { ...kept, rejected: true });
      return Promise.resolve();
    },
    caller,
  } satisfies SprHandoffUnderTest;
}

describeSprHandoffContract("a correct in-memory class", () => under());

describe("the SprHandoff contract's checks bite", () => {
  it("fails a class that takes every call for a new submission", async () => {
    class TakesAll extends InMemoryHandoff {
      protected override take(fact: SprSubmitted): HandoffAnswer {
        return this.keep(fact);
      }
    }
    await expect(checkRepeat(under(new TakesAll()))).rejects.toThrow();
    await expect(
      checkCorrectionOutOfTurn(under(new TakesAll())),
    ).rejects.toThrow(/before a rejection is refused/);
    await expect(checkRefusals(under(new TakesAll()))).rejects.toThrow(
      /a blank reason is refused/,
    );
  });

  it("fails a class that asks for a role, which is the route's to do", async () => {
    class ProductManagersOnly extends InMemoryHandoff {
      protected override take(fact: SprSubmitted): HandoffAnswer {
        if (fact.submittedBy.role !== "PRODUCT_MANAGER") {
          throw new DomainError("FORBIDDEN", "Only a product manager may.");
        }
        return super.take(fact);
      }
    }
    await expect(
      checkAnyRole(under(new ProductManagersOnly())),
    ).rejects.toThrow(/Only a product manager may/);
  });

  it("fails a class that takes a late repeat for the correction", async () => {
    class ByStatusAlone extends InMemoryHandoff {
      protected override take(fact: SprSubmitted): HandoffAnswer {
        const kept = this.sprs.get(fact.recordNo);
        return kept && !kept.rejected ? NONE : this.keep(fact);
      }
    }
    await expect(checkCorrection(under(new ByStatusAlone()))).rejects.toThrow(
      /a late repeat is not the correction/,
    );
  });

  it("fails a class that says it applied and keeps nothing", async () => {
    class KeepsNothing extends InMemoryHandoff {
      protected override keep(): HandoffAnswer {
        return APPLIED;
      }
    }
    await expect(
      checkFirstSubmission(under(new KeepsNothing())),
    ).rejects.toThrow();
  });

  it("fails a class that edits the fact it was given", async () => {
    class Edits extends InMemoryHandoff {
      protected override take(fact: SprSubmitted): HandoffAnswer {
        Object.assign(fact.item, { description: "Changed" });
        return super.take(fact);
      }
    }
    await expect(checkFirstSubmission(under(new Edits()))).rejects.toThrow(
      /read only|read-only/i,
    );
  });

  it("fails a refusal that is a plain Error, and one that names the cost", async () => {
    class Crashes extends InMemoryHandoff {
      protected override take(): HandoffAnswer {
        throw new Error("the database said no");
      }
    }
    class NamesTheCost extends InMemoryHandoff {
      protected override take(fact: SprSubmitted): HandoffAnswer {
        throw new ConflictError(`Refused at ${fact.unitCost}.`);
      }
    }
    await expect(checkRefusals(under(new Crashes()))).rejects.toThrow(
      /refused with a DomainError/,
    );
    await expect(checkRefusals(under(new NamesTheCost()))).rejects.toThrow(
      /the words name no cost/,
    );
  });

  it("fails a caller whose transaction does not roll back", async () => {
    const loose = under(new InMemoryHandoff(), false);
    await expect(checkRollback(loose, loose.caller)).rejects.toThrow(
      /the write before a refusal/,
    );
  });
});
