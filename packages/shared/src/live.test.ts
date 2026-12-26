import { describe, expect, it } from "vitest";
import {
  LIVE_LISTS,
  LIVE_LIST_NAMES,
  isLiveList,
  liveChangeSchema,
} from "./live.js";
import { PERMISSIONS } from "./permissions.js";

describe("the lists a live update can name", () => {
  it("each ask for a permission that exists, or for none", () => {
    for (const permission of Object.values(LIVE_LISTS)) {
      if (permission !== null) expect(PERMISSIONS).toContain(permission);
    }
  });

  it("are routes under /api/v1, with no slash at either end", () => {
    for (const name of LIVE_LIST_NAMES) {
      expect(name).toMatch(/^[a-z-]+(\/[a-z-]+)*$/);
    }
  });

  it("are not what every object inherits", () => {
    expect(isLiveList("orders")).toBe(true);
    expect(isLiveList("toString")).toBe(false);
    expect(isLiveList("Orders")).toBe(false);
  });
});

describe("liveChangeSchema", () => {
  it("reads the lists that changed", () => {
    expect(
      liveChangeSchema.parse({ lists: ["orders", "governance/notices"] }),
    ).toEqual({ lists: ["orders", "governance/notices"] });
  });

  it("leaves out a list this version does not know, and keeps the others", () => {
    expect(
      liveChangeSchema.parse({ lists: ["invoices", "orders", "constructor"] }),
    ).toEqual({ lists: ["orders"] });
  });

  it("carries nothing but the lists, even when it is given more", () => {
    expect(
      liveChangeSchema.parse({ lists: ["orders"], orderNo: "SO-0001" }),
    ).toEqual({ lists: ["orders"] });
  });

  it.each([{}, { lists: "orders" }, { lists: [1] }, null])(
    "refuses %j",
    (value) => {
      expect(liveChangeSchema.safeParse(value).success).toBe(false);
    },
  );
});
