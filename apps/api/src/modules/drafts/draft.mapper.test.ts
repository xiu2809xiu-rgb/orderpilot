import { describe, expect, it } from "vitest";
import { draftOf, peopleOf } from "./draft.mapper.js";
import type { DraftOrder } from "./domain/draft-order.js";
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
    expect(draftOf(everyone, names, null)).toMatchObject({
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
    expect(draftOf(gone, names, null)).toMatchObject({
      draftedById: "u-gone",
      draftedByName: null,
      editedByName: null,
      discardedByName: null,
      sentByName: null,
    });
    expect(peopleOf([gone])).toEqual(["u-gone"]);
  });
});

describe("whether a draft gives today's quantities", () => {
  const order: DraftOrder = {
    orderNo: "SO-1",
    customerNo: "C-0001",
    customerName: null,
    customerPoReference: "PO-1",
    orderDate: "2026-12-20",
    lines: [{ itemNo: "I-1", description: "Dock", quantity: "10" }],
    short: [
      { itemNo: "I-1", description: "Dock", ordered: "10", available: "6" },
    ],
  };
  const NOW = "Dock (I-1): you ordered 10, we can supply 6";
  const request = (body: string, status: StoredDraft["status"] = "DRAFT") =>
    row({ kind: "CUSTOMER_REVISE_PO", body, status });
  const said = (draft: StoredDraft) =>
    draftOf(draft, names, order).quantitiesNow;

  it("is said of an open request and of a sent one", () => {
    for (const status of ["DRAFT", "SENT"] as const) {
      expect(said(request(`- ${NOW}`, status)), status).toBeNull();
      expect(
        said(request(`- ${NOW.replace("6", "8")}`, status)),
        status,
      ).toEqual([NOW]);
    }
  });

  it("is not said of a discarded one, of another message, or of an SPR's", () => {
    const old = `- ${NOW.replace("6", "8")}`;
    expect(said(request(old, "DISCARDED"))).toBeNull();
    expect(said(row({ body: old }))).toBeNull();
    expect(draftOf(request(old), names, null).quantitiesNow).toBeNull();
  });
});
