import { DRAFT_KINDS } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { DraftKinds } from "./draft-kinds.js";

const kinds = new DraftKinds();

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

  it("starts a blank draft with a subject and a few lines that fit the limits and hold no figure", () => {
    for (const kind of DRAFT_KINDS) {
      const { subject, body } = kinds.starterOf(kind, "PO-1234");
      expect(subject).toContain("PO-1234");
      expect(subject.length).toBeLessThanOrEqual(150);
      expect(body.length).toBeLessThanOrEqual(4000);
      expect(body).toContain("PO-1234");
      expect(body).not.toMatch(/\$|usd|http/i);
    }
  });
});
