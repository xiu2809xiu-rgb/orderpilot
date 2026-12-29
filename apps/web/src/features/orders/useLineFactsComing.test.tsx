import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { useLineFactsComing } from "./lineFacts";
import { fakeServer, holdBack } from "./orderTestKit";

const STOCK = "*/api/v1/master-data/available-stock";
const LAST_PRICES = "*/api/v1/master-data/customers/:no/last-prices";

const ALL = { itemNos: "I-0001", customerNo: "C-0001", priceMasked: false };

function ask(facts: Parameters<typeof useLineFactsComing>[0]) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useLineFactsComing(facts), { wrapper });
  return { client, coming: () => result.current };
}

describe("whether what the server knows of an order's items is on its way", () => {
  it.each([
    ["nothing without an item", { ...ALL, itemNos: "" }, [0, 0]],
    ["the stock alone without a customer", { ...ALL, customerNo: "" }, [1, 0]],
    [
      "the stock alone for somebody who may see no price",
      { ...ALL, priceMasked: true },
      [1, 0],
    ],
    ["the stock and the last prices", ALL, [1, 1]],
  ])("asks for %s", async (_, facts, reads) => {
    const { requests } = fakeServer();
    const { client, coming } = ask(facts);
    expect(coming()).toBe(reads[0] === 1);
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
      expect(coming()).toBe(false);
    });
    expect([requests.stockReads, requests.lastPriceReads]).toEqual(reads);
  });

  it.each([
    ["the stock", STOCK],
    ["the last prices", LAST_PRICES],
  ])("lasts until %s has come", async (_, path) => {
    fakeServer();
    const letGo = holdBack(path);
    const { client, coming } = ask(ALL);
    await waitFor(() => {
      expect(client.isFetching()).toBe(1);
    });
    expect(coming()).toBe(true);
    letGo();
    await waitFor(() => {
      expect(coming()).toBe(false);
    });
  });
});
