import {
  QueryClient,
  QueryClientProvider,
  focusManager,
  useQuery,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isAbout, whenChanged } from "@/lib/live/live-queries";
import { createQueryClient } from "@/lib/query";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { listCountQuery, useListCount } from "./useListCount";

const API = "/exceptions?state=OPEN&source=stored";

/** Answers with one more each time it is asked, so a number tells which answer it is. */
function serve(meta: object = {}) {
  const asked: string[] = [];
  server.use(
    http.get("*/api/v1/exceptions", ({ request }) => {
      asked.push(new URL(request.url).search);
      return HttpResponse.json({
        data: [],
        meta: { page: 1, pageSize: 1, total: asked.length, ...meta },
      });
    }),
  );
  return asked;
}

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={newClient()}>{children}</QueryClientProvider>
  );
}

afterEach(() => {
  vi.useRealTimers();
  focusManager.setFocused(undefined);
});

describe("the count of a list", () => {
  it("asks for one row, and takes the total and the samples from one answer", async () => {
    const asked = serve({ total: 2, samples: 13 });
    const { result } = renderHook(
      () => ({
        stored: useListCount(API),
        both: useQuery(listCountQuery(API)),
      }),
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.stored.data).toBe(2);
    });
    expect(result.current.both.data).toMatchObject({ total: 2, samples: 13 });
    expect(asked).toEqual(["?state=OPEN&source=stored&pageSize=1"]);
  });

  it("is an answer of its own for each list", () => {
    const { queryKey } = listCountQuery("/workflows/tasks?source=stored");
    expect(queryKey).not.toEqual(listCountQuery(API).queryKey);
  });

  it("asks for nothing when the role may not read the list", () => {
    const { result } = renderHook(() => useListCount(API, false), { wrapper });
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("knows of no samples where the list says nothing about them", async () => {
    serve();
    const { result } = renderHook(() => useQuery(listCountQuery(API)), {
      wrapper,
    });
    await waitFor(() => {
      expect(result.current.data).toMatchObject({ total: 1, samples: 0 });
    });
  });

  it("is live, and asks for nothing by itself: the live updates bring it up to date", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const asked = serve();
    const client = createQueryClient();
    const { result } = renderHook(() => useListCount(API), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => {
      expect(result.current.data).toBe(1);
    });
    const count = must(client.getQueryCache().find(listCountQuery(API)));
    expect(isAbout(count, ["exceptions"])).toBe(true);
    expect(whenChanged(count)).toBe("at once");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300_000);
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    // A request reaches the test's server a moment after it is sent. Here it shows at once.
    expect(client.isFetching()).toBe(0);
    expect(asked).toHaveLength(1);
  });
});
