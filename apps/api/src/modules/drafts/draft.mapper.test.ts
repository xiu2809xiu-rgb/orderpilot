import { describe, expect, it } from "vitest";
import { draftOf, peopleOf } from "./draft.mapper.js";
import type { StoredDraft } from "./draft.repository.js";

const row = (people: Partial<StoredDraft>): StoredDraft =>
  ({
    id: "d-1",
    kind: "CUSTOMER_ORDER_UPDATE",
    subjectType: "ORDER",
    subjectNo: "SO-1",
    customerNo: "C-0001",
    recipient: "c-0001@customers.example.test",
    subject: "Update",
    body: "Hello",
    origin: "PERSON",
    status: "DRAFT",
    version: 1,
    draftedById: "u-drafted",
    draftedAt: new Date("2026-12-20T00:00:00Z"),
    editedById: null,
    editedAt: null,
    discardedById: null,
    discardedAt: null,
    discardReason: null,
    sentById: null,
    sentAt: null,
    sentMessageId: null,
    createdAt: new Date("2026-12-20T00:00:00Z"),
    updatedAt: new Date("2026-12-20T00:00:00Z"),
    ...people,
  }) as unknown as StoredDraft;

const names = new Map([
  ["u-drafted", "Drafting Person"],
  ["u-edited", "Editing Person"],
  ["u-discarded", "Discarding Person"],
  ["u-sent", "Sending Person"],
]);

describe("a draft's people", () => {
  it("gives each name from its own id", () => {
    const everyone = row({
      editedById: "u-edited",
      discardedById: "u-discarded",
      sentById: "u-sent",
    });
    expect(draftOf(everyone, names)).toMatchObject({
      draftedByName: "Drafting Person",
      editedByName: "Editing Person",
      discardedByName: "Discarding Person",
      sentByName: "Sending Person",
    });
    expect(peopleOf([everyone])).toEqual([
      "u-drafted",
      "u-edited",
      "u-discarded",
      "u-sent",
    ]);
  });

  it("says null for a step nobody did and for a person who is gone, and keeps the id", () => {
    const gone = row({ draftedById: "u-gone" });
    expect(draftOf(gone, names)).toMatchObject({
      draftedById: "u-gone",
      draftedByName: null,
      editedByName: null,
      discardedByName: null,
      sentByName: null,
    });
    expect(peopleOf([gone])).toEqual(["u-gone"]);
  });
});
