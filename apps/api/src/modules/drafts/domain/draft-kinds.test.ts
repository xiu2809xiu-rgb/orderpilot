import { DRAFT_KINDS } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { DraftKinds } from "./draft-kinds.js";
import type { RevisionSource } from "./revision-request.js";

const kinds = new DraftKinds();

const order: RevisionSource = {
  orderNo: "SO-20261225-0001",
  customerPoReference: "PO-1234",
  lines: [{ itemNo: "I-0001" }],
  short: [],
};

describe("DraftKinds", () => {
  it("has order kinds and no SPR kind yet", () => {
    expect(kinds.hasKindsFor("ORDER")).toBe(true);
    expect(kinds.hasKindsFor("SPR")).toBe(false);
  });

  it("fits every kind to an order and to nothing else", () => {
    for (const kind of DRAFT_KINDS) {
      expect(kinds.fits(kind, "ORDER")).toBe(true);
      expect(kinds.fits(kind, "SPR")).toBe(false);
    }
  });

  it("starts a blank draft with a subject and a few lines that fit the limits and hold no amount", () => {
    for (const kind of DRAFT_KINDS) {
      const { subject, body } = kinds.starterOf(kind, order);
      expect(subject).toContain("PO-1234");
      expect(subject.length).toBeLessThanOrEqual(150);
      expect(body.length).toBeLessThanOrEqual(4000);
      expect(body).toContain("PO-1234");
      expect(body).not.toMatch(/\$|usd|http/i);
    }
  });

  it("starts a request for a revised PO with the quantities we have", () => {
    const { subject, body } = kinds.starterOf("CUSTOMER_REVISE_PO", {
      ...order,
      short: [
        {
          itemNo: "I-0001",
          description: "27 inch monitor",
          ordered: "10.00",
          available: "6.00",
        },
      ],
    });
    expect(subject).toBe("Please revise your order PO-1234");
    expect(body).toContain(
      "\n- 27 inch monitor (I-0001): you ordered 10, we can supply 6\n",
    );
  });

  it("folds a PO number of several lines into the one line a subject has", () => {
    for (const kind of DRAFT_KINDS) {
      const { subject } = kinds.starterOf(kind, {
        ...order,
        customerPoReference: ` PO-1\r\nBcc: ${"x".repeat(200)}`,
      });
      expect(subject).toMatch(/ PO-1 Bcc: x+$/);
      expect(subject.length).toBeLessThanOrEqual(150);
    }
  });
});
