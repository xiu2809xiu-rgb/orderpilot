import { expect, it, vi } from "vitest";
import { searchOrders } from "./orderSearch";

const asked = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/generated/endpoints/orders/orders", () => ({
  ordersList: asked,
}));

const row = (orderNo: string, more: Record<string, unknown> = {}) => ({
  orderNo,
  customerNo: "C-0001",
  customerName: "Quillon Harbour Traders",
  externalDocumentNo: "PO-LK-4100",
  captureState: null,
  ...more,
});

it("offers the orders that have a pack: a sample and a submitted one, no draft and no void one", async () => {
  asked.mockResolvedValue({
    data: [
      row("SO-0001"),
      row("SO-20261231-0001", {
        captureState: "submitted",
        customerName: null,
      }),
      row("SO-20261231-0002", { captureState: "draft" }),
      row("SO-20261231-0003", { captureState: "void" }),
    ],
  });
  const { signal } = new AbortController();
  expect(await searchOrders("4100", signal)).toEqual([
    {
      number: "SO-0001",
      name: "Quillon Harbour Traders",
      detail: "PO-LK-4100",
    },
    // A customer that the master data does not name is said by its number.
    { number: "SO-20261231-0001", name: "C-0001", detail: "PO-LK-4100" },
  ]);
  expect(asked).toHaveBeenCalledWith({ search: "4100", pageSize: 10 }, signal);
});
