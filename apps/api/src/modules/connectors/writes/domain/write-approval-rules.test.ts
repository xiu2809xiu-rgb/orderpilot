import { describe, expect, it } from "vitest";
import {
  claimRefusal,
  REFUSAL_REASONS,
  selfApproval,
  type ClaimableRow,
} from "./write-approval-rules.js";

const now = new Date("2026-12-25T10:00:00.000Z");
const good: ClaimableRow = {
  connectorKey: "business-central",
  decision: "approved",
  consumedAt: null,
  expiresAt: new Date("2026-12-25T11:00:00.000Z"),
  previewHash: "h1",
};
const claim = (
  row: ClaimableRow | null,
  hash = "h1",
  connector = "business-central",
) => claimRefusal(row, hash, now, connector);

describe("what refuses a claim", () => {
  it("lets a good approval through", () => {
    expect(claim(good)).toBeNull();
  });

  it("puts the refusals in order and returns the first", () => {
    const table: readonly [
      string,
      ClaimableRow | null,
      string,
      string,
      string | null,
    ][] = [
      ["no row", null, "h1", "business-central", "unknown-approval"],
      ["other connector", good, "h1", "another", "wrong-connector"],
      [
        "pending",
        { ...good, decision: "pending" },
        "h1",
        "business-central",
        "not-approved",
      ],
      [
        "rejected",
        { ...good, decision: "rejected" },
        "h1",
        "business-central",
        "not-approved",
      ],
      [
        "used",
        { ...good, consumedAt: now },
        "h1",
        "business-central",
        "already-used",
      ],
      [
        "expired",
        { ...good, expiresAt: now },
        "h1",
        "business-central",
        "expired",
      ],
      ["hash", good, "h2", "business-central", "hash-differs"],
      // Everything wrong at once: the first reason wins, at each step down.
      [
        "used and expired and changed",
        { ...good, consumedAt: now, expiresAt: now },
        "h2",
        "business-central",
        "already-used",
      ],
      [
        "rejected and used",
        { ...good, decision: "rejected", consumedAt: now },
        "h1",
        "business-central",
        "not-approved",
      ],
      [
        "other connector and pending",
        { ...good, decision: "pending" },
        "h1",
        "another",
        "wrong-connector",
      ],
      [
        "expired and changed",
        { ...good, expiresAt: now },
        "h2",
        "business-central",
        "expired",
      ],
    ];
    for (const [name, row, hash, connector, expected] of table) {
      expect(claim(row, hash, connector), name).toBe(expected);
    }
    expect(REFUSAL_REASONS).toEqual([
      "unknown-approval",
      "wrong-connector",
      "not-approved",
      "already-used",
      "expired",
      "hash-differs",
    ]);
  });
});

describe("self-approval", () => {
  it("treats the same user id as a self-approval whatever the roles", () => {
    expect(selfApproval("u1", "u1")).toBe(true);
    expect(selfApproval("u1", "u2")).toBe(false);
    // Two people with one role are two people.
    expect(selfApproval("approver-a", "approver-b")).toBe(false);
  });
});
