import type {
  ClassifiedDocumentType,
  ReadableDocumentType,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  servesFields,
  servesStoredOrNone,
  TypeDecision,
  type TypeDecisionFacts,
  type TypeOutcome,
} from "./type-decision.js";

const USER = "0198f2c8-0000-7000-8000-000000000001";
const OTHER_USER = "0198f2c8-0000-7000-8000-000000000002";

function facts(
  over: {
    status?: TypeDecisionFacts["status"];
    version?: number;
    readAs?: ReadableDocumentType | null;
    type?: ClassifiedDocumentType;
    reasons?: readonly ("hidden_text" | "instruction_text")[];
    unknownReasons?: boolean;
    decidedType?: ClassifiedDocumentType | null;
    decidedById?: string | null;
    none?: boolean;
    userId?: string;
  } = {},
): TypeDecisionFacts {
  return {
    status: over.status ?? "NEEDS_REVIEW",
    version: over.version ?? 3,
    readAs: over.readAs ?? null,
    userId: over.userId ?? USER,
    classification: over.none
      ? null
      : {
          type: over.type ?? "PACKING_LIST",
          confidence: 0.95,
          reasons: over.reasons ?? [],
          unknownReasons: over.unknownReasons ?? false,
          decidedType: over.decidedType ?? null,
          decidedById:
            over.decidedById ??
            (over.decidedType === undefined || over.decidedType === null
              ? null
              : USER),
        },
  };
}

const decision = new TypeDecision();
const confirm = { action: "confirm" } as const;
const change = (type: ClassifiedDocumentType) =>
  ({ action: "change", type }) as const;
const refused = (code: string): TypeOutcome =>
  ({ kind: "refuse", code }) as TypeOutcome;

describe("TypeDecision: confirm", () => {
  it("takes the reader's type when nothing is decided", () => {
    expect(decision.decide(facts(), confirm, 3)).toEqual({
      kind: "write",
      how: "confirmed",
      type: "PACKING_LIST",
      fromType: "PACKING_LIST",
      // A packing list is read once a person decides it (ADR 0096).
      startsFields: true,
    });
  });

  it("is refused with not_in_review, not_classified and stale, in that order", () => {
    expect(decision.decide(facts({ status: "CONFIRMED" }), confirm, 3)).toEqual(
      refused("not_in_review"),
    );
    expect(decision.decide(facts({ none: true }), confirm, 3)).toEqual(
      refused("not_classified"),
    );
    expect(decision.decide(facts(), confirm, 2)).toEqual(refused("stale"));
  });

  it("is refused with must_be_chosen for hidden text, instruction-like text and an unknown reason (S8)", () => {
    for (const over of [
      { reasons: ["hidden_text"] as const },
      { reasons: ["instruction_text"] as const },
      { unknownReasons: true },
    ]) {
      expect(decision.decide(facts(over), confirm, 3)).toEqual(
        refused("must_be_chosen"),
      );
    }
  });

  it("is never a repeat for a type that must be chosen, even after a decision at the next version", () => {
    const decided = facts({
      reasons: ["hidden_text"],
      decidedType: "PACKING_LIST",
      version: 4,
    });
    expect(decision.decide(decided, confirm, 3)).toEqual(
      refused("must_be_chosen"),
    );
  });

  it("answers a repeat of the same confirm by the same person at the next version, and writes nothing", () => {
    const decided = facts({ decidedType: "PACKING_LIST", version: 4 });
    expect(decision.decide(decided, confirm, 3)).toEqual({ kind: "repeat" });
  });

  it("is not a repeat for another person", () => {
    const decided = facts({
      decidedType: "PACKING_LIST",
      decidedById: OTHER_USER,
      version: 4,
    });
    expect(decision.decide(decided, confirm, 3)).toEqual(refused("stale"));
  });

  it("answers a repeat even when the first press moved the document on", () => {
    const moved = facts({
      status: "EXTRACTING",
      type: "CUSTOMER_PO",
      decidedType: "CUSTOMER_PO",
      version: 4,
    });
    expect(decision.decide(moved, confirm, 3)).toEqual({ kind: "repeat" });
  });

  it("after a change, never puts the AI's draft back: stale, and the same decision when it is the draft", () => {
    const changed = facts({ decidedType: "OTHER" });
    expect(decision.decide(changed, confirm, 3)).toEqual(refused("stale"));
    const same = facts({ decidedType: "PACKING_LIST" });
    expect(decision.decide(same, confirm, 3)).toEqual({ kind: "same" });
  });
});

describe("TypeDecision: change", () => {
  it("chooses a type, the reader's own included, as a change", () => {
    expect(decision.decide(facts(), change("PACKING_LIST"), 3)).toEqual({
      kind: "write",
      how: "changed",
      type: "PACKING_LIST",
      fromType: "PACKING_LIST",
      // A packing list is read once a person decides it (ADR 0096).
      startsFields: true,
    });
  });

  it("is accepted for a type that must be chosen (S8)", () => {
    const hidden = facts({ reasons: ["hidden_text"] });
    expect(decision.decide(hidden, change("PACKING_LIST"), 3)).toMatchObject({
      kind: "write",
      how: "changed",
    });
  });

  it("names the decision it replaces as fromType, and the reader's type when none was stored", () => {
    expect(decision.decide(facts(), change("AWB"), 3)).toMatchObject({
      fromType: "PACKING_LIST",
    });
    const decided = facts({ decidedType: "AWB" });
    expect(decision.decide(decided, change("OTHER"), 3)).toMatchObject({
      fromType: "AWB",
    });
  });

  it("is the same decision, written once, when it is already stored", () => {
    expect(
      decision.decide(facts({ decidedType: "AWB" }), change("AWB"), 3),
    ).toEqual({ kind: "same" });
  });

  it("answers a repeat of the same change at the next version", () => {
    expect(
      decision.decide(
        facts({ decidedType: "AWB", version: 4 }),
        change("AWB"),
        3,
      ),
    ).toEqual({ kind: "repeat" });
  });

  it("is refused for a stale version, a document not in review and one with no type", () => {
    expect(decision.decide(facts(), change("AWB"), 1)).toEqual(
      refused("stale"),
    );
    expect(
      decision.decide(facts({ status: "UNSUPPORTED" }), change("AWB"), 3),
    ).toEqual(refused("not_in_review"));
    expect(decision.decide(facts({ none: true }), change("AWB"), 3)).toEqual(
      refused("not_classified"),
    );
  });
});

describe("TypeDecision: when a decision starts the PO reader (S15)", () => {
  it("starts it for a customer PO decision when no extraction is stored, by a change or by a confirm of a PO draft", () => {
    expect(decision.decide(facts(), change("CUSTOMER_PO"), 3)).toMatchObject({
      startsFields: true,
    });
    expect(
      decision.decide(facts({ type: "CUSTOMER_PO" }), confirm, 3),
    ).toMatchObject({ startsFields: true });
  });

  it("does not start it when an extraction is stored, nor for any other type", () => {
    expect(
      decision.decide(
        facts({ readAs: "CUSTOMER_PO" }),
        change("CUSTOMER_PO"),
        3,
      ),
    ).toMatchObject({ startsFields: false });
    expect(decision.decide(facts(), change("OTHER"), 3)).toMatchObject({
      startsFields: false,
    });
  });

  it("keeps the extraction when a decision moves away from a customer PO", () => {
    const read = facts({ type: "CUSTOMER_PO", readAs: "CUSTOMER_PO" });
    expect(decision.decide(read, change("OTHER"), 3)).toMatchObject({
      kind: "write",
      startsFields: false,
    });
  });
});

describe("TypeDecision: when a decision starts a reader, by the types read now (S6, the unit half)", () => {
  const all = new TypeDecision([
    "CUSTOMER_PO",
    "PROFORMA_INVOICE",
    "SALES_INVOICE",
    "PACKING_LIST",
  ]);
  const some = new TypeDecision(["CUSTOMER_PO", "PACKING_LIST"]);

  it("starts the reader of each type read now, when no fields are stored", () => {
    for (const type of [
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
    ] as const) {
      expect(
        all.decide(facts({ type: "OTHER" }), change(type), 3),
        type,
      ).toMatchObject({ startsFields: true });
    }
  });

  it("never starts one when fields of any type are stored", () => {
    for (const readAs of [
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
    ] as const) {
      expect(
        all.decide(facts({ type: "OTHER", readAs }), change("PACKING_LIST"), 3),
        readAs,
      ).toMatchObject({ startsFields: false });
    }
  });

  it("never starts one for a type outside the list", () => {
    for (const type of ["PROFORMA_INVOICE", "SALES_INVOICE"] as const) {
      expect(
        some.decide(facts({ type: "OTHER" }), change(type), 3),
        type,
      ).toMatchObject({ startsFields: false });
    }
    for (const type of ["AWB", "BILL_OF_LADING", "OTHER"] as const) {
      expect(
        all.decide(facts({ type: "PACKING_LIST" }), change(type), 3),
        type,
      ).toMatchObject({ startsFields: false });
    }
  });

  it("starts the packing list reader when the reader's own packing list is confirmed", () => {
    expect(
      some.decide(facts({ type: "PACKING_LIST" }), confirm, 3),
    ).toMatchObject({ startsFields: true });
  });
});

describe("servesFields (S18)", () => {
  const row = (
    type: ClassifiedDocumentType,
    decidedType: ClassifiedDocumentType | null,
    readAs: ReadableDocumentType | null = "CUSTOMER_PO",
  ) => ({
    readAs,
    classification: { type, decidedType },
  });

  it("serves the fields of a document read before A-1, and of a customer PO, decided or not", () => {
    expect(servesFields({ readAs: "CUSTOMER_PO", classification: null })).toBe(
      true,
    );
    expect(servesFields(row("CUSTOMER_PO", null))).toBe(true);
    expect(servesFields(row("OTHER", "CUSTOMER_PO"))).toBe(true);
  });

  it("serves none while the type to act on is another type, whatever the reader said", () => {
    expect(servesFields(row("CUSTOMER_PO", "PACKING_LIST"))).toBe(false);
    expect(servesFields(row("PROFORMA_INVOICE", null))).toBe(false);
  });

  it("answers a document with no extraction as before A-2: a PO's type goes on to field_not_found", () => {
    expect(servesStoredOrNone(row("CUSTOMER_PO", null, null))).toBe(true);
    expect(servesStoredOrNone(row("OTHER", "CUSTOMER_PO", null))).toBe(true);
    expect(servesStoredOrNone(row("CUSTOMER_PO", "PACKING_LIST", null))).toBe(
      false,
    );
    expect(servesStoredOrNone(row("PACKING_LIST", null, null))).toBe(false);
  });

  it("serves none when no fields are stored", () => {
    expect(servesFields({ readAs: null, classification: null })).toBe(false);
    expect(servesFields(row("CUSTOMER_PO", null, null))).toBe(false);
  });

  it("serves the fields of the type they were read as, and only while that type is the one to act on (S4, the unit half)", () => {
    expect(servesFields(row("PACKING_LIST", null, "PACKING_LIST"))).toBe(true);
    expect(
      servesFields(row("OTHER", "PROFORMA_INVOICE", "PROFORMA_INVOICE")),
    ).toBe(true);
    expect(
      servesFields(
        row("PROFORMA_INVOICE", "SALES_INVOICE", "PROFORMA_INVOICE"),
      ),
    ).toBe(false);
    expect(servesFields(row("PACKING_LIST", null, "CUSTOMER_PO"))).toBe(false);
  });
});
