import { ROLES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { DomainError } from "../../../common/domain-error.js";
import type {
  HandoffAnswer,
  HandoffPerson,
} from "../../orders/domain/order-handoff.js";
import type { SprHandoff, SprSubmitted } from "./spr-handoff.js";

/** What an implementation of `SprHandoff` gives the contract to work on. */
export interface SprHandoffUnderTest {
  readonly handoff: SprHandoff;
  /** Who submits. A real database needs a user it knows. */
  readonly productManager: HandoffPerson;
  /** A new SPR number at each call, so that no check depends on another's. */
  readonly freshRecordNo: () => string;
  /** The submission number that is kept for an SPR; null when none is. */
  readonly submissionKept: (recordNo: string) => Promise<number | null>;
  /** Takes a submitted SPR to a rejection, as the coordinator and an approver would. */
  readonly reject: (recordNo: string) => Promise<void>;
  /**
   * The caller's transaction, and a write of the caller's own in it, which a
   * refusal must roll back. Without it that one check is skipped, and says so.
   */
  readonly caller?: {
    readonly transaction: <T>(work: () => Promise<T>) => Promise<T>;
    readonly write: (marker: string) => Promise<void>;
    readonly isWritten: (marker: string) => Promise<boolean>;
  };
}

const NONE: HandoffAnswer = { effect: "none" };
const APPLIED: HandoffAnswer = { effect: "applied" };

/** Easy to find in a refusal's words, and so is the amount: 7 of them cost 91.91. */
const UNIT_COST = "13.13";
const QUANTITY = "7";
const AMOUNT = "91.91";

/** Frozen all the way down, so an implementation that edits the fact it was given throws. */
function frozen<T extends object>(value: T): T {
  for (const part of Object.values(value) as unknown[]) {
    if (typeof part === "object" && part !== null && !(part instanceof Date)) {
      frozen(part);
    }
  }
  return Object.freeze(value);
}

export function sprSubmittedFact(
  recordNo: string,
  submittedBy: HandoffPerson,
  overrides: Partial<SprSubmitted> = {},
): SprSubmitted {
  return frozen({
    recordNo,
    submissionNo: 1,
    submittedBy: { ...submittedBy },
    submittedAt: new Date("2027-01-04T02:00:00.000Z"),
    item: { no: "I-0008", description: "Synthetic power bank" },
    vendor: { no: "V-0001", name: "Synthetic vendor" },
    quantity: QUANTITY,
    unitCost: UNIT_COST,
    currencyCode: "USD",
    reason: "Half a month of cover left",
    neededBy: "2027-01-25",
    stock: {
      inventory: "20",
      qtyOnSalesOrder: "20",
      qtyOnPurchOrder: "22",
      runRate3m: "41.7",
      monthsOfCover: "0.5",
      readAt: new Date("2027-01-04T01:30:00.000Z"),
    },
    origins: { vendor: "default", quantity: "suggested", neededBy: "person" },
    request: { ip: null, traceId: "spr-contract" },
    ...overrides,
  });
}

/** First submissions that every implementation refuses, so a test double is no kinder than the flow. */
const REFUSED: readonly (readonly [string, Partial<SprSubmitted>])[] = [
  ["a blank reason", { reason: "   " }],
  ["a quantity of zero", { quantity: "0" }],
  ["a negative cost", { unitCost: `-${UNIT_COST}` }],
  ["a cost in another currency", { currencyCode: "SGD" }],
  ["a correction of an SPR that was never submitted", { submissionNo: 2 }],
];

function call(
  under: SprHandoffUnderTest,
  fact: SprSubmitted,
): Promise<HandoffAnswer> {
  const submit = () => under.handoff.submitted(fact);
  return under.caller ? under.caller.transaction(submit) : submit();
}

/** The refusal of a call, held to the port's rules; fails when the call is taken. */
async function refusalOf(
  under: SprHandoffUnderTest,
  fact: SprSubmitted,
  what: string,
): Promise<void> {
  const answer: unknown = await call(under, fact).catch(
    (error: unknown) => error,
  );
  expect(answer, `${what} is refused with a DomainError`).toBeInstanceOf(
    DomainError,
  );
  const { message } = answer as DomainError;
  expect(message, `${what}: the words name no cost`).not.toContain(UNIT_COST);
  expect(message, `${what}: the words name no amount`).not.toContain(AMOUNT);
}

/** Catches an answer of the wrong shape, an SPR that is not kept, and an edit to the fact. */
export async function checkFirstSubmission(
  under: SprHandoffUnderTest,
): Promise<void> {
  const no = under.freshRecordNo();
  const fact = sprSubmittedFact(no, under.productManager);
  const before = structuredClone(fact);

  expect(await call(under, fact)).toEqual(APPLIED);
  expect(await under.submissionKept(no)).toBe(1);
  expect(fact).toEqual(before);
}

/** Catches a class that asks for a role. The permission, `spr.raise`, is the caller's route to check. */
export async function checkAnyRole(under: SprHandoffUnderTest): Promise<void> {
  for (const role of ROLES) {
    const no = under.freshRecordNo();
    const by = { ...under.productManager, role };
    expect(await call(under, sprSubmittedFact(no, by)), role).toEqual(APPLIED);
    expect(await under.submissionKept(no), role).toBe(1);
  }
}

/** Catches a repeat that has an effect, also when it was sent again a minute later. */
export async function checkRepeat(under: SprHandoffUnderTest): Promise<void> {
  const no = under.freshRecordNo();
  const by = under.productManager;
  await call(under, sprSubmittedFact(no, by));

  expect(await call(under, sprSubmittedFact(no, by))).toEqual(NONE);
  const later = { submittedAt: new Date("2027-01-04T02:01:00.000Z") };
  expect(await call(under, sprSubmittedFact(no, by, later))).toEqual(NONE);
  expect(await under.submissionKept(no)).toBe(1);
}

/** Catches a correction that is lost, and a first submission that arrives late and undoes it. */
export async function checkCorrection(
  under: SprHandoffUnderTest,
): Promise<void> {
  const no = under.freshRecordNo();
  const by = under.productManager;
  await call(under, sprSubmittedFact(no, by));
  await under.reject(no);

  // The first submission again, now that it was rejected: still a repeat.
  expect(
    await call(under, sprSubmittedFact(no, by)),
    "a late repeat is not the correction",
  ).toEqual(NONE);
  expect(await under.submissionKept(no)).toBe(1);

  const corrected = { submissionNo: 2, quantity: "5" };
  expect(await call(under, sprSubmittedFact(no, by, corrected))).toEqual(
    APPLIED,
  );
  expect(await under.submissionKept(no)).toBe(2);
  expect(
    await call(under, sprSubmittedFact(no, by)),
    "a late repeat does not undo the correction",
  ).toEqual(NONE);
  expect(await under.submissionKept(no)).toBe(2);
}

/** Catches a correction taken before anyone rejected the SPR, and one that skips a number. */
export async function checkCorrectionOutOfTurn(
  under: SprHandoffUnderTest,
): Promise<void> {
  const no = under.freshRecordNo();
  const submit = (submissionNo: number) =>
    sprSubmittedFact(no, under.productManager, { submissionNo });
  await call(under, submit(1));
  await refusalOf(under, submit(2), "a correction before a rejection");

  await under.reject(no);
  await refusalOf(under, submit(3), "a correction that skips a number");
  expect(await under.submissionKept(no)).toBe(1);
}

/** Catches an implementation kinder than the flow, a plain Error, and a cost in a refusal's words. */
export async function checkRefusals(under: SprHandoffUnderTest): Promise<void> {
  for (const [what, changes] of REFUSED) {
    const no = under.freshRecordNo();
    await refusalOf(
      under,
      sprSubmittedFact(no, under.productManager, changes),
      what,
    );
    expect(await under.submissionKept(no), `${what} keeps nothing`).toBeNull();
  }
}

/**
 * Needs `caller`. Catches a refusal that leaves the caller's write in place, and
 * an SPR that stays when the caller fails after it. A control first shows that
 * the caller's write does stay when nothing refuses.
 */
export async function checkRollback(
  under: SprHandoffUnderTest,
  caller: NonNullable<SprHandoffUnderTest["caller"]>,
): Promise<void> {
  const by = under.productManager;
  const taken = under.freshRecordNo();
  await caller.transaction(async () => {
    await caller.write(taken);
    await under.handoff.submitted(sprSubmittedFact(taken, by));
  });
  expect(await caller.isWritten(taken), "a write with no refusal").toBe(true);

  const refused = under.freshRecordNo();
  await expect(
    caller.transaction(async () => {
      await caller.write(refused);
      await under.handoff.submitted(
        sprSubmittedFact(refused, by, { reason: "" }),
      );
    }),
  ).rejects.toBeInstanceOf(DomainError);
  expect(await caller.isWritten(refused), "the write before a refusal").toBe(
    false,
  );

  const failed = under.freshRecordNo();
  await expect(
    caller.transaction(async () => {
      await under.handoff.submitted(sprSubmittedFact(failed, by));
      throw new Error("the caller failed");
    }),
  ).rejects.toThrow("the caller failed");
  expect(
    await under.submissionKept(failed),
    "an SPR whose caller failed",
  ).toBeNull();
}

/**
 * The checks any `SprHandoff` must pass (#251, point 1). Call it inside a test
 * file with a factory for the implementation: area 2 does for its own class on
 * the test database, and the SPR form's tests can for a double of theirs.
 */
export function describeSprHandoffContract(
  name: string,
  make: () => Promise<SprHandoffUnderTest> | SprHandoffUnderTest,
): void {
  describe(`the SprHandoff contract: ${name}`, () => {
    it("takes a first submission, and does not edit the fact", async () => {
      await checkFirstSubmission(await make());
    });
    it("takes one from whoever the caller lets raise it, whatever their role", async () => {
      await checkAnyRole(await make());
    });
    it("changes nothing when a submission is repeated", async () => {
      await checkRepeat(await make());
    });
    it("takes a correction after a rejection, and never a late repeat for it", async () => {
      await checkCorrection(await make());
    });
    it("refuses a correction before a rejection, and one that skips a number", async () => {
      await checkCorrectionOutOfTurn(await make());
    });
    it("refuses what the flow refuses, and names no cost", async () => {
      await checkRefusals(await make());
    });
    it("is stored with the caller's own write, or not at all", async ({
      skip,
    }) => {
      const under = await make();
      if (!under.caller) return skip("the factory gave no `caller`");
      return checkRollback(under, under.caller);
    });
  });
}
