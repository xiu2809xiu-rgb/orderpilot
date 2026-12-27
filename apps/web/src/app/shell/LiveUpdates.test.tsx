import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useState } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "@/lib/api/instance";
import { registerDirtyForm } from "@/lib/dirty-forms";
import { FIRST_MS } from "@/lib/live/live-refresher";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import { lineAnswer, openLine, type Line } from "@/test/liveLine";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { LiveUpdates } from "./LiveUpdates";
import { PageRegion } from "./PageRegion";

const ORDER = ["/api/v1/orders/SO-1"];
const LIST = ["/api/v1/orders"];
const SHOW = { name: "Show the latest" };
const CLOSE = { name: "Close this notice" };
const NOTICE = "Something on this page has changed.";

let quantity = 10;
let rows = 1;
/** Under whose name the page has asked for the order. */
const askedAs: (string | undefined)[] = [];
const lines: Line[] = [];
const line = () => must(lines.at(-1));

/** A form copies its record when it opens, and never from a later one. */
function Form({ record }: { record: { quantity: number } }) {
  const [typed] = useState(record.quantity);
  return <p>The form holds {typed}</p>;
}

/** A page that shows one order and a list, as a page asks for them. */
function Page() {
  const order = useQuery({
    queryKey: ORDER,
    queryFn: () => {
      askedAs.push(useSessionStore.getState().session?.user.role);
      return Promise.resolve({ quantity });
    },
  });
  const list = useQuery({
    queryKey: LIST,
    queryFn: () => Promise.resolve(rows),
  });
  return (
    <>
      <p>Quantity {order.data?.quantity}</p>
      <p>Rows {list.data}</p>
      {order.data ? <Form record={order.data} /> : null}
    </>
  );
}

/** The notice and the page as the shell holds them. */
function Shell() {
  const [drawing, setDrawing] = useState(0);
  return (
    <>
      <LiveUpdates
        onShown={() => {
          setDrawing((number) => number + 1);
        }}
      />
      <main id="main" tabIndex={-1}>
        <PageRegion drawing={drawing} />
      </main>
    </>
  );
}

async function renderPage() {
  const client = createQueryClient();
  // Read a minute ago, and asked for again a moment ago: nothing asks by itself.
  client.setQueryData(ORDER, { quantity }, { updatedAt: Date.now() - 20_000 });
  client.setQueryData(LIST, rows, { updatedAt: Date.now() - 20_000 });
  const router = createMemoryRouter([
    { element: <Shell />, children: [{ path: "/", element: <Page /> }] },
  ]);
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await waitFor(() => {
    expect(lines).toHaveLength(1);
  });
  return { client, ...view };
}

/** Somebody else changes the order, and the server says so. */
async function change(to: number) {
  quantity = to;
  line().tell("orders");
  await screen.findByText(NOTICE, { selector: "p:not(.sr-only)" });
}

beforeEach(() => {
  quantity = 10;
  rows = 1;
  askedAs.length = 0;
  lines.length = 0;
  vi.spyOn(Math, "random").mockReturnValue(0);
  useSessionStore.getState().setSession(sessionFor("SUPPORT"));
  apiClient.markSessionStarted();
  server.use(
    http.get("*/api/v1/live", () => {
      const next = openLine();
      lines.push(next);
      return lineAnswer(next);
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  useSessionStore.setState({ status: "booting", session: null });
  apiClient.reset();
});

describe("a page that has changed while somebody reads it", () => {
  it("stays as it is and says so, and shows the latest when asked", async () => {
    const user = userEvent.setup();
    const { container } = await renderPage();
    expect(screen.queryByRole("button", SHOW)).toBeNull();

    await change(12);
    expect(screen.getByText("Quantity 10")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", SHOW));
    expect(screen.getByText("Quantity 12")).toBeInTheDocument();
    expect(screen.getByText("The form holds 12")).toBeInTheDocument();
    expect(screen.queryByTestId("page-changed")).toBeNull();
    // The button is gone, so the focus is on the page and not lost.
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("tells a screen reader that it has changed, where the buttons are, and that it now shows the latest", async () => {
    const user = userEvent.setup();
    const { container } = await renderPage();
    const spoken = must(container.querySelector('[aria-live="polite"]'));
    expect(spoken).toBeEmptyDOMElement();

    await change(12);
    expect(spoken).toHaveTextContent(
      `${NOTICE} The buttons for it are just before the page.`,
    );
    await user.click(screen.getByRole("button", SHOW));
    expect(spoken).toHaveTextContent("The page now shows the latest.");

    // A page whose next change was not wanted does not show the latest.
    await change(14);
    await user.click(screen.getByRole("button", CLOSE));
    expect(spoken).toBeEmptyDOMElement();
  });

  it("can be closed, and comes back for the next change", async () => {
    const user = userEvent.setup();
    await renderPage();
    await change(12);
    await user.click(screen.getByRole("button", CLOSE));
    expect(screen.queryByTestId("page-changed")).toBeNull();
    expect(screen.getByText("Quantity 10")).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveFocus();

    await change(14);
    await user.click(screen.getByRole("button", SHOW));
    expect(screen.getByText("Quantity 14")).toBeInTheDocument();
  });

  it("stays closed when the change is taken back", async () => {
    const user = userEvent.setup();
    await renderPage();
    await change(12);
    await user.click(screen.getByRole("button", CLOSE));

    quantity = 10;
    // The list is asked for in the same round, and shows that it is over.
    rows = 2;
    line().tell("orders");
    expect(
      await screen.findByText("Rows 2", {}, { timeout: 4_000 }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("page-changed")).toBeNull();
  });

  it("asks first when something is not saved", async () => {
    const user = userEvent.setup();
    const discard = vi.fn();
    const forget = registerDirtyForm(() => true, discard);
    try {
      await renderPage();
      await change(12);
      await user.click(screen.getByRole("button", SHOW));
      expect(screen.getByText("Quantity 10")).toBeInTheDocument();
      expect(screen.getByTestId("page-changed")).toHaveTextContent(
        "What you typed here and did not save may be lost.",
      );

      await user.click(screen.getByRole("button", { name: "Keep working" }));
      expect(screen.getByText("Quantity 10")).toBeInTheDocument();
      await user.click(screen.getByRole("button", SHOW));
      expect(discard).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Show it anyway" }));
      expect(screen.getByText("Quantity 12")).toBeInTheDocument();
      expect(discard).toHaveBeenCalledOnce();
    } finally {
      forget();
    }
  });
});

describe("the question about what is not saved", () => {
  it("goes with its notice, and the next one starts without it", async () => {
    const user = userEvent.setup();
    const { client } = await renderPage();
    const forget = registerDirtyForm(() => true);
    try {
      await change(12);
      await user.click(screen.getByRole("button", SHOW));
      expect(
        screen.getByRole("button", { name: "Keep working" }),
      ).toBeInTheDocument();
    } finally {
      forget();
    }
    // In place of an answer the person saves, and their page moves on by itself.
    act(() => {
      client.setQueryData(ORDER, { quantity });
    });
    expect(screen.queryByTestId("page-changed")).toBeNull();

    await change(14);
    expect(screen.getByRole("button", CLOSE)).toBeInTheDocument();
  });
});

describe("a list that has changed", () => {
  it("waits with its new rows while a menu is open, so that none moves under a press", async () => {
    await renderPage();
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.append(menu);
    try {
      rows = 2;
      line().tell("orders");
      await new Promise((resolve) => setTimeout(resolve, 2 * FIRST_MS));
      expect(screen.getByText("Rows 1")).toBeInTheDocument();
    } finally {
      menu.remove();
    }
    expect(
      await screen.findByText("Rows 2", {}, { timeout: 4_000 }),
    ).toBeInTheDocument();
  });

  it("shows its new rows by itself, and says nothing", async () => {
    await renderPage();
    rows = 2;
    line().tell("orders");
    expect(await screen.findByText("Rows 2")).toBeInTheDocument();
    expect(screen.queryByTestId("page-changed")).toBeNull();
  });
});

describe("the line to the server", () => {
  it("ends with the session, and a new one opens after the next sign-in", async () => {
    await renderPage();
    const first = line();
    act(() => {
      useSessionStore.getState().setExpired();
    });
    await waitFor(() => {
      expect(first.cancelled).toHaveBeenCalled();
    });
    expect(lines).toHaveLength(1);

    act(() => {
      useSessionStore.getState().setSession(sessionFor("SUPPORT"));
    });
    await waitFor(() => {
      expect(lines).toHaveLength(2);
    });
  });

  it("is a new one for the next person at the tab, who is not told of what waited for the first", async () => {
    await renderPage();
    await change(12);
    act(() => {
      useSessionStore.getState().setSession(sessionFor("FINANCE"));
    });
    expect(screen.queryByTestId("page-changed")).toBeNull();
    await waitFor(() => {
      expect(lines).toHaveLength(2);
    });
  });

  it("asks for nothing under the name of somebody who is no longer signed in", async () => {
    document.cookie = "op_csrf=first";
    apiClient.markSessionStarted();
    try {
      await renderPage();
      await waitFor(() => {
        expect(askedAs).toEqual(["SUPPORT"]);
      });
      // Somebody else signs in at another tab, and the cookies are theirs from now on.
      document.cookie = "op_csrf=second";
      server.use(
        http.get("*/api/v1/auth/me", () =>
          HttpResponse.json({ data: sessionFor("FINANCE") }),
        ),
      );
      line().tell("orders");
      await waitFor(
        () => {
          expect(askedAs.length).toBeGreaterThan(1);
        },
        { timeout: 4_000 },
      );
      expect(askedAs).toEqual(["SUPPORT", "FINANCE"]);
    } finally {
      document.cookie = "op_csrf=; max-age=0";
    }
  });

  it("stays the same when the session is only refreshed", async () => {
    await renderPage();
    act(() => {
      useSessionStore.getState().setSession(sessionFor("SUPPORT", 30 * 60_000));
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(lines).toHaveLength(1);
  });

  it("ends with the shell", async () => {
    const { unmount } = await renderPage();
    unmount();
    await waitFor(() => {
      expect(line().cancelled).toHaveBeenCalled();
    });
  });
});
