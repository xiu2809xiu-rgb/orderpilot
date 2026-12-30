import {
  QueryClient,
  QueryClientProvider,
  focusManager,
  useQuery,
} from "@tanstack/react-query";
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

/** The count on the page: a screen is watched for changes, so no real interval is needed to see one. */
function Shown() {
  return <output>{useListCount(API).data ?? "not yet"}</output>;
}

/**
 * Shows the count, and tells whether it is being asked for. A request reaches
 * the test's server a moment after it is sent, so a request that should not
 * have been sent is looked for here, where it shows at once.
 */
function renderShown() {
  const client = newClient();
  render(
    <QueryClientProvider client={client}>
      <Shown />
    </QueryClientProvider>,
  );
  return { asking: () => client.isFetching() > 0 };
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

  it("knows of no samples where the list says nothing about them", async () => {
    serve();
    const { result } = renderHook(() => useQuery(listCountQuery(API)), {
      wrapper,
    });
    await waitFor(() => {
      expect(result.current.data).toMatchObject({ total: 1, samples: 0 });
    });
  });

  it("asks again by itself every half minute, without a reload", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    serve();
    const { asking } = renderShown();
    expect(await screen.findByText("1")).toBeVisible();
    act(() => {
      vi.advanceTimersByTime(29_000);
    });
    expect(asking()).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(asking()).toBe(true);
    expect(await screen.findByText("2")).toBeVisible();
  });

  it("rests while the window is hidden, and asks as soon as the person is back", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    serve();
    const { asking } = renderShown();
    expect(await screen.findByText("1")).toBeVisible();
    act(() => {
      focusManager.setFocused(false);
      vi.advanceTimersByTime(300_000);
    });
    expect(asking()).toBe(false);
    act(() => {
      focusManager.setFocused(true);
    });
    expect(await screen.findByText("2")).toBeVisible();
  });
});
