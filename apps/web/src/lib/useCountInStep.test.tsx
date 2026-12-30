import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "@/test/server";
import { useCountInStep } from "./useCountInStep";
import { listCountQuery, type ListCount } from "./useListCount";

const API = "/workflows/tasks?source=stored";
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

const known = () => client.getQueryData(listCountQuery(API).queryKey);
const menuSays = (count: ListCount, updatedAt: number) => {
  client.setQueryData(listCountQuery(API).queryKey, count, { updatedAt });
};

function openPage(count: ListCount | undefined, updatedAt: number) {
  const refetch = vi.fn();
  renderHook(
    () => {
      useCountInStep(API, { count, updatedAt, refetch });
    },
    { wrapper },
  );
  return refetch;
}

describe("a page and the count that leads to it", () => {
  it("writes the size of a newer page into the count", () => {
    menuSays({ total: 5, samples: 3 }, EARLIER);
    const refetch = openPage({ total: 4, samples: 3 }, LATER);
    expect(known()).toEqual({ total: 4, samples: 3 });
    expect(refetch).not.toHaveBeenCalled();
  });

  it("makes an older page ask again when the count has moved on", () => {
    menuSays({ total: 6, samples: 3 }, LATER);
    const refetch = openPage({ total: 4, samples: 3 }, EARLIER);
    expect(refetch).toHaveBeenCalledExactlyOnceWith({ cancelRefetch: false });
    // The older page never overwrites the newer number.
    expect(known()).toEqual({ total: 6, samples: 3 });
  });

  it("asks nothing while the two agree, whichever is newer", () => {
    menuSays({ total: 4, samples: 3 }, LATER);
    expect(openPage({ total: 4, samples: 3 }, EARLIER)).not.toHaveBeenCalled();
    expect(known()).toEqual({ total: 4, samples: 3 });
  });

  it("fills a count that nobody has asked for yet", () => {
    openPage({ total: 4, samples: 3 }, LATER);
    expect(known()).toEqual({ total: 4, samples: 3 });
  });

  it("leaves the count alone until the page has an answer", () => {
    menuSays({ total: 5, samples: 3 }, EARLIER);
    const refetch = openPage(undefined, 0);
    expect(known()).toEqual({ total: 5, samples: 3 });
    expect(refetch).not.toHaveBeenCalled();
  });

  it("asks the server for nothing of its own", async () => {
    openPage(undefined, 0);
    openPage({ total: 4, samples: 3 }, LATER);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests).toBe(0);
  });
});
