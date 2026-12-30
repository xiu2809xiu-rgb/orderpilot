import {
  hashKey,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { broughtBy, isLive, whenChanged } from "@/lib/live/live-queries";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { useCountInStep } from "./useCountInStep";
import { listCountQuery, type ListCount } from "./useListCount";

const API = "/workflows/tasks?source=stored";
const COUNT = listCountQuery(API).queryKey;
const LIST = ["/api/v1/workflows/tasks", { source: "stored", pageSize: 50 }];
const EARLIER = 1_000;
const LATER = 2_000;

let client: QueryClient;
let requests: number;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  requests = 0;
  server.use(
    http.get("*/api/v1/workflows/tasks", () => {
      requests += 1;
      return HttpResponse.json({ data: [], meta: { total: 99, samples: 0 } });
    }),
  );
});

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const known = () => client.getQueryData(COUNT);
const menuSays = (count: ListCount, updatedAt: number) => {
  client.setQueryData(COUNT, count, { updatedAt });
};
const theCount = () =>
  must(client.getQueryCache().find({ queryKey: COUNT, exact: true }));

interface Page {
  count: ListCount | undefined;
  updatedAt?: number;
  isFetching?: boolean;
}

function openPage(page: Page) {
  return renderHook(
    ({ count, updatedAt = LATER, isFetching = false }: Page) => {
      useCountInStep(
        API,
        { queryKey: LIST, dataUpdatedAt: updatedAt, isFetching },
        count,
      );
    },
    { wrapper, initialProps: page },
  );
}

describe("a page and the count that leads to it", () => {
  it("writes the size of the page into the count, with the time of its answer", () => {
    menuSays({ total: 5, samples: 3 }, EARLIER);
    openPage({ count: { total: 4, samples: 3 } });
    expect(known()).toEqual({ total: 4, samples: 3 });
    expect(theCount().state.dataUpdatedAt).toBe(LATER);
  });

  it("writes it too when only the samples are others", () => {
    menuSays({ total: 4, samples: 3 }, EARLIER);
    openPage({ count: { total: 4, samples: 2 } });
    expect(known()).toEqual({ total: 4, samples: 2 });
  });

  it("does so again when the count has moved on and the page has not", async () => {
    openPage({ count: { total: 4, samples: 3 }, updatedAt: EARLIER });
    act(() => {
      menuSays({ total: 6, samples: 3 }, LATER);
    });
    // The page hears of it in a later task.
    await waitFor(() => {
      expect(known()).toEqual({ total: 4, samples: 3 });
    });
  });

  it("follows each answer of the page", () => {
    const { rerender } = openPage({ count: { total: 4, samples: 3 } });
    rerender({ count: { total: 7, samples: 3 }, updatedAt: LATER + 1 });
    expect(known()).toEqual({ total: 7, samples: 3 });
  });

  it("leaves a count that says the same as it is", () => {
    menuSays({ total: 4, samples: 3 }, EARLIER);
    openPage({ count: { total: 4, samples: 3 } });
    expect(theCount().state.dataUpdatedAt).toBe(EARLIER);
  });

  it("fills a count that nobody has asked for yet", () => {
    openPage({ count: { total: 4, samples: 3 } });
    expect(known()).toEqual({ total: 4, samples: 3 });
  });

  it("leaves the count alone until the page has an answer", () => {
    menuSays({ total: 5, samples: 3 }, EARLIER);
    openPage({ count: undefined });
    expect(known()).toEqual({ total: 5, samples: 3 });
  });

  it("waits for an answer that is on its way to the page", () => {
    menuSays({ total: 5, samples: 3 }, LATER);
    const shown = { total: 4, samples: 3 };
    // Opened again over the rows of before, while it asks for the ones of now.
    const { rerender } = openPage({
      count: shown,
      updatedAt: EARLIER,
      isFetching: true,
    });
    expect(known()).toEqual({ total: 5, samples: 3 });
    rerender({ count: { total: 5, samples: 3 }, updatedAt: LATER + 1 });
    expect(known()).toEqual({ total: 5, samples: 3 });
    rerender({ count: shown, updatedAt: LATER + 2 });
    expect(known()).toEqual(shown);
  });

  it("does so once that answer did not come", async () => {
    const shown = { total: 4, samples: 3 };
    menuSays(shown, EARLIER);
    const { result, rerender } = renderHook(
      ({ isFetching }: { isFetching: boolean }) => {
        useCountInStep(
          API,
          { queryKey: LIST, dataUpdatedAt: EARLIER, isFetching },
          shown,
        );
        // The number in the menu, beside the page.
        return useQuery({ ...listCountQuery(API), enabled: false }).data;
      },
      { wrapper, initialProps: { isFetching: true } },
    );
    act(() => {
      menuSays({ total: 5, samples: 3 }, LATER);
    });
    await waitFor(() => {
      expect(result.current).toEqual({ total: 5, samples: 3 });
    });
    rerender({ isFetching: false });
    expect(known()).toEqual(shown);
  });

  it("tells the live updates that the count comes with the page, while it does", () => {
    const { rerender, unmount } = openPage({
      count: { total: 4, samples: 3 },
    });
    // It is live as before, whichever of the two was drawn last.
    expect(isLive(theCount())).toBe(true);
    expect(whenChanged(theCount())).toBe("at once");
    expect(broughtBy(theCount())).toBe(hashKey(LIST));
    // Other filters, whose answer is not there yet.
    rerender({ count: undefined });
    expect(broughtBy(theCount())).toBeUndefined();
    rerender({ count: { total: 1, samples: 0 } });
    expect(broughtBy(theCount())).toBe(hashKey(LIST));
    unmount();
    expect(broughtBy(theCount())).toBeUndefined();
  });

  it("asks the server for nothing of its own", async () => {
    openPage({ count: undefined });
    openPage({ count: { total: 4, samples: 3 } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests).toBe(0);
  });
});
