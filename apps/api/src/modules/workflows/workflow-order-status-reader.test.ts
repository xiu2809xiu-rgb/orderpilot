import { ORDER_STATUSES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { toldStatusReader } from "./testing/told-status-reader.contract.js";

const ORDER = "SO-20261108-0001";

describe("where an order stands, for the pages of area 1", () => {
  it("names the state, the team that holds it, what is left to do with its goods and whether it takes another PO version", async () => {
    const { reader } = toldStatusReader({
      [ORDER]: { status: "AwaitingPayment", ownerRole: "FINANCE" },
      "SO-20261108-0002": { status: "Packing", ownerRole: "SUPPORT" },
    });
    expect(
      Object.fromEntries(
        await reader.standingOf([ORDER, "SO-20261108-0002", "SO-0001"]),
      ),
    ).toEqual({
      [ORDER]: {
        label: "Waiting for payment",
        heldBy: "FINANCE",
        goodsLeft: "to-pack",
        poRevision: "pi-sent",
      },
      "SO-20261108-0002": {
        label: "Packing",
        heldBy: "SUPPORT",
        goodsLeft: "to-ship",
        poRevision: "pi-sent",
      },
    });
  });

  it.each(["Cancelled", "Closed"] as const)(
    "says no team holds a %s order, though the report names one to ask",
    async (status) => {
      const { reader } = toldStatusReader({ [ORDER]: { status } });
      expect((await reader.standingOf([ORDER])).get(ORDER)).toEqual({
        label: status,
        heldBy: null,
        goodsLeft: "none",
        poRevision: "finished",
      });
      const report = (await reader.statusOfMany([ORDER])).get(ORDER);
      expect(report).toMatchObject({ ownerRole: "SUPPORT", open: false });
    },
  );

  it("has the same words for every state as the report", async () => {
    const orders = Object.fromEntries(
      ORDER_STATUSES.map((status) => [`SO-${status}`, { status }]),
    );
    const { reader } = toldStatusReader(orders);
    const nos = Object.keys(orders);
    const standings = await reader.standingOf(nos);
    const reports = await reader.statusOfMany(nos);
    expect(standings.size).toBe(ORDER_STATUSES.length);
    for (const no of nos)
      expect(standings.get(no)?.label).toBe(reports.get(no)?.status.label);
  });

  it("asks the workflow once for all of them, and not at all for none", async () => {
    const { reader, asked } = toldStatusReader({});
    expect(await reader.standingOf([])).toEqual(new Map());
    expect(asked).toEqual([]);
    await reader.standingOf([ORDER, "SO-20261108-0002"]);
    expect(asked).toEqual([[ORDER, "SO-20261108-0002"]]);
  });
});
