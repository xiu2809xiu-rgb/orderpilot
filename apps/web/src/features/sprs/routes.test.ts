import { SPR_STATES } from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { buildRoutes } from "@/app/router";
import { currentAddress, resolveRecord } from "@/lib/resolveRecord";
import { sprPageOf, sprPath } from "./addresses";

const NUMBER = "SPR-20261220-9001";

beforeAll(() => {
  // As the app does at its start, so a link knows every page.
  buildRoutes();
});

describe("the address of an SPR", () => {
  it("is a record of the SPR list, so it opens as a tab named by its number", () => {
    expect(resolveRecord(sprPath(NUMBER))).toEqual({
      key: `/sprs/${NUMBER}`,
      kind: "spr",
      no: NUMBER,
      listPath: "/sprs",
    });
  });

  it("is there for every SPR but a draft and a void one, which have no page yet", () => {
    expect(
      SPR_STATES.filter(
        (state) => sprPageOf({ recordNo: NUMBER, state }) === undefined,
      ),
    ).toEqual(["draft", "void"]);
    expect(sprPageOf({ recordNo: NUMBER, state: "ordered" })).toBe(
      `/sprs/${NUMBER}`,
    );
  });

  it("was under My tasks before, and that address still leads to it", () => {
    expect(currentAddress(`/workflows/sprs/${NUMBER}`)).toBe(`/sprs/${NUMBER}`);
    // The other pages under My tasks stay where they are.
    for (const same of ["/workflows/reminders", "/workflows/orders/SO-0078"]) {
      expect(currentAddress(same)).toBe(same);
    }
  });
});
