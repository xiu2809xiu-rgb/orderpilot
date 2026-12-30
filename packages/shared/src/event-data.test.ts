import { describe, expect, it } from "vitest";
import {
  EVENT_DATA_SCHEMAS,
  EVENT_NAMES,
  PUBLISHED_EVENT_NAMES,
  publishedEventNameSchema,
  type EventData,
} from "./index.js";

const uuid = "3f1c2a54-8b1e-4c52-9f0a-6d2f0b7a1e11";

const reopened: EventData<"document.reopened"> = {
  documentId: uuid,
  documentType: "PACKING_LIST",
  documentVersion: 4,
  orderNo: "SO-20261217-0001",
  reopenedAt: "2026-12-17T04:00:00.000Z",
  reopenedById: uuid,
};

describe("the events that can be published", () => {
  it("are names of the list every area agreed, each with one schema", () => {
    for (const name of PUBLISHED_EVENT_NAMES) {
      expect(EVENT_NAMES).toContain(name);
    }
    expect(Object.keys(EVENT_DATA_SCHEMAS).toSorted()).toEqual(
      [...PUBLISHED_EVENT_NAMES].toSorted(),
    );
  });

  it("do not include a name whose data nobody has described yet", () => {
    expect(
      publishedEventNameSchema.safeParse("document.confirmed").success,
    ).toBe(true);
    expect(publishedEventNameSchema.safeParse("order.created").success).toBe(
      false,
    );
  });

  it("are read by the schema of their own name", () => {
    expect(EVENT_DATA_SCHEMAS["document.reopened"].parse(reopened)).toEqual(
      reopened,
    );
    expect(
      EVENT_DATA_SCHEMAS["document.confirmed"].safeParse(reopened).success,
    ).toBe(false);
    expect(
      EVENT_DATA_SCHEMAS["check.completed"].safeParse(reopened).success,
    ).toBe(false);
  });
});
