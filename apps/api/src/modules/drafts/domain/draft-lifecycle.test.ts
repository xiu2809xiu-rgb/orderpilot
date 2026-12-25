import { describe, expect, it } from "vitest";
import { ConflictError } from "../../../common/domain-error.js";
import { DraftLifecycle, DraftMoveRefusedError } from "./draft-lifecycle.js";

const lifecycle = new DraftLifecycle();

describe("DraftLifecycle", () => {
  it("lets a DRAFT be edited, staying a DRAFT, and be discarded", () => {
    expect(lifecycle.next("DRAFT", "edit")).toBe("DRAFT");
    expect(lifecycle.next("DRAFT", "discard")).toBe("DISCARDED");
  });

  it("lets a DRAFT be sent, and that is the only move that reaches SENT", () => {
    expect(lifecycle.next("DRAFT", "send")).toBe("SENT");
  });

  it("refuses every move of a SENT or a DISCARDED draft, with a reason that names which", () => {
    for (const status of ["SENT", "DISCARDED"] as const) {
      for (const action of ["edit", "discard", "send"] as const) {
        expect(
          () => lifecycle.next(status, action),
          `${status} ${action}`,
        ).toThrow(DraftMoveRefusedError);
      }
    }
    expect(() => lifecycle.next("SENT", "edit")).toThrow(/was sent/);
    expect(() => lifecycle.next("SENT", "send")).toThrow(/was sent/);
    expect(() => lifecycle.next("DISCARDED", "send")).toThrow(/discarded/);
    expect(() => lifecycle.next("DISCARDED", "discard")).toThrow(/discarded/);
  });

  it("has no edit or discard that reaches SENT", () => {
    for (const status of ["DRAFT", "SENT", "DISCARDED"] as const) {
      for (const action of ["edit", "discard"] as const) {
        let reached: string;
        try {
          reached = lifecycle.next(status, action);
        } catch {
          continue;
        }
        expect(reached).not.toBe("SENT");
      }
    }
  });

  it("is a conflict (409) when the version is not the one the person saw", () => {
    expect(() => {
      lifecycle.assertSeen(3, 3);
    }).not.toThrow();
    expect(() => {
      lifecycle.assertSeen(4, 3);
    }).toThrow(DraftMoveRefusedError);
    expect(() => {
      lifecycle.assertSeen(2, 3);
    }).toThrow(ConflictError);
  });

  it("holds at most five open drafts for one order", () => {
    expect(DraftLifecycle.OPEN_LIMIT).toBe(5);
    expect(lifecycle.hasRoom(0)).toBe(true);
    expect(lifecycle.hasRoom(4)).toBe(true);
    expect(lifecycle.hasRoom(5)).toBe(false);
    expect(lifecycle.hasRoom(6)).toBe(false);
    expect(() => {
      lifecycle.assertRoom(4);
    }).not.toThrow();
    expect(() => {
      lifecycle.assertRoom(5);
    }).toThrow(/5 open drafts/);
  });
});
