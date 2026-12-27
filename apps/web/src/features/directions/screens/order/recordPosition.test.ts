import type { OrderStep } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { ALL_DONE } from "../orders/orderRow";
import { positionInRecord } from "./recordPosition";

const at = (
  key: string,
  state: OrderStep["state"],
  ownerRole: OrderStep["ownerRole"] = "SUPPORT",
) => ({ key, state, ownerRole });

describe("where the workflow's record puts an order in the nine steps", () => {
  it.each([
    ["po-received", 1],
    ["fields-confirmed", 1],
    ["stock-checked", 2],
    ["spr-approval", 2],
    ["pi-sent", 3],
    ["payment-confirmed", 4],
    ["packed", 5],
    ["invoiced", 6],
  ])("reads %s as step %i", (key, position) => {
    expect(
      positionInRecord([
        at("po-received", "done"),
        at(key, "current"),
        at("shipping-documents", "upcoming"),
      ]),
    ).toBe(position);
  });

  it.each([
    ["WAREHOUSE", 7],
    ["SUPPORT", 8],
    ["LOGISTICS", 9],
  ] as const)(
    "tells the shipping papers apart by the team that has them: %s is at step %i",
    (ownerRole, position) => {
      expect(
        positionInRecord([
          at("invoiced", "done"),
          at("shipping-documents", "current", ownerRole),
        ]),
      ).toBe(position);
    },
  );

  it("says every step is done when none is left, one that was skipped among them", () => {
    expect(
      positionInRecord([
        at("po-received", "done"),
        at("spr-approval", "skipped", "APPROVER"),
        at("shipping-documents", "done", "LOGISTICS"),
      ]),
    ).toBe(ALL_DONE);
  });

  it("says nothing rather than guess", () => {
    // A record with nothing in it.
    expect(positionInRecord([])).toBeNull();
    // An order that stopped where it was, as a cancelled one does.
    expect(
      positionInRecord([
        at("po-received", "done"),
        at("stock-checked", "upcoming"),
      ]),
    ).toBeNull();
    // A step this page does not know, and a team that never has the papers.
    expect(positionInRecord([at("customs", "current")])).toBeNull();
    expect(
      positionInRecord([at("shipping-documents", "current", "FINANCE")]),
    ).toBeNull();
  });
});
