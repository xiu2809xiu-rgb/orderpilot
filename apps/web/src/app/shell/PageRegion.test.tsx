import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, lazy, useEffect, useRef, useState } from "react";
import { Link, RouterProvider, createMemoryRouter } from "react-router";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { PageRegion } from "./PageRegion";
import { usePageArrival } from "./usePageArrival";

// What a page does on its own: it counts how many times it was mounted, so the
// tests can tell a page that stood still from one that was drawn again.
const mounts = { home: 0, orders: 0, order: 0 };
function Page({
  name,
  heading,
}: {
  name: keyof typeof mounts;
  heading: string;
}) {
  useEffect(() => {
    mounts[name] += 1;
  }, [name]);
  return (
    <>
      <h1>{heading}</h1>
      <Link to="/orders?view=held">Held</Link>
      <Link to="/orders/SO-1">Open SO-1</Link>
      <Link to="/orders">Orders</Link>
    </>
  );
}

function Frame() {
  const main = useRef<HTMLElement>(null);
  const announcement = usePageArrival(main);
  const [drawing, setDrawing] = useState(0);
  return (
    <>
      <button type="button">Panel control</button>
      <button
        type="button"
        onClick={() => {
          setDrawing(drawing + 1);
        }}
      >
        Draw it anew
      </button>
      {/* Spark's panel, which is portalled out of main and carries this mark. */}
      <aside data-spark-panel="">
        <Link to="/orders/SO-1">Spark link to SO-1</Link>
      </aside>
      <main ref={main} id="main" tabIndex={-1}>
        <PageRegion drawing={drawing} />
      </main>
      <p data-testid="said">{announcement}</p>
    </>
  );
}

// A page whose code is still loading when the route opens.
let release: () => void = () => undefined;
const Slow = lazy(
  () =>
    new Promise<{ default: () => React.JSX.Element }>((resolve) => {
      release = () => {
        resolve({ default: () => <h1>Slow page</h1> });
      };
    }),
);

function open(path: string, strict = false) {
  const router = createMemoryRouter(
    [
      {
        element: <Frame />,
        children: [
          { path: "/", element: <Page name="home" heading="Good morning" /> },
          {
            path: "/orders",
            element: <Page name="orders" heading="Orders" />,
          },
          {
            path: "/orders/:no",
            element: <Page name="order" heading="SO-1" />,
          },
          {
            path: "/slow",
            element: <Slow />,
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const app = <RouterProvider router={router} />;
  render(strict ? <StrictMode>{app}</StrictMode> : app);
  return router;
}

describe("the page region", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces(["common"]);
  });

  it("keeps a page where it is when only the query string changes", async () => {
    mounts.orders = 0;
    const router = open("/orders");
    await screen.findByRole("heading", { name: "Orders" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "Held" }));
    await waitFor(() => {
      expect(router.state.location.search).toBe("?view=held");
    });
    expect(mounts.orders).toBe(1);
  });

  it("draws the same page anew when it is asked to, at the same address", async () => {
    mounts.orders = 0;
    const router = open("/orders?view=held");
    await screen.findByRole("heading", { name: "Orders" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Draw it anew" }));
    expect(mounts.orders).toBe(2);
    expect(router.state.location.search).toBe("?view=held");
    expect(screen.getByTestId("said")).toBeEmptyDOMElement();
  });

  it("draws a new page when the path changes", async () => {
    mounts.order = 0;
    open("/orders");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "Open SO-1" }));
    await screen.findByRole("heading", { name: "SO-1" });
    expect(mounts.order).toBe(1);
  });

  it("puts the keyboard at the page, not on a control that is gone", async () => {
    open("/orders");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "Open SO-1" }));
    await screen.findByRole("heading", { name: "SO-1" });
    await waitFor(() => {
      expect(document.getElementById("main")).toHaveFocus();
    });
  });

  it("leaves the focus in Spark's panel when a link there moves the page, and still says the page", async () => {
    open("/orders");
    const user = userEvent.setup();
    const link = await screen.findByRole("link", {
      name: "Spark link to SO-1",
    });
    await user.click(link);
    await screen.findByRole("heading", { name: "SO-1" });
    await waitFor(() => {
      expect(screen.getByTestId("said")).toHaveTextContent("SO-1");
    });
    expect(link).toHaveFocus();
    expect(document.getElementById("main")).not.toHaveFocus();
  });

  it("leaves the focus on a link in Spark's panel that is followed with Enter", async () => {
    open("/orders");
    const user = userEvent.setup();
    const link = await screen.findByRole("link", {
      name: "Spark link to SO-1",
    });
    link.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("heading", { name: "SO-1" });
    await waitFor(() => {
      expect(screen.getByTestId("said")).toHaveTextContent("SO-1");
    });
    expect(link).toHaveFocus();
  });

  it("does not take the focus the first page already has", async () => {
    open("/orders");
    await screen.findByRole("heading", { name: "Orders" });
    expect(document.getElementById("main")).not.toHaveFocus();
  });

  it("does not take the focus on the first load in development either, where effects run twice", async () => {
    open("/orders", true);
    await screen.findByRole("heading", { name: "Orders" });
    expect(document.getElementById("main")).not.toHaveFocus();
  });

  it("names the new page in the title and says it aloud", async () => {
    open("/orders");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "Open SO-1" }));
    await waitFor(() => {
      expect(screen.getByTestId("said")).toHaveTextContent("SO-1");
    });
    expect(document.title).toBe("SO-1 - OrderPilot");
  });

  it("names the home page Home, not its greeting", async () => {
    open("/");
    await waitFor(() => {
      expect(document.title).toBe("Home - OrderPilot");
    });
  });

  it("shows the shape of the page, and not the page, while its code loads", async () => {
    const router = open("/");
    await screen.findByRole("heading", { name: "Good morning" });
    await act(async () => {
      await router.navigate("/slow");
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Loading");
    expect(screen.queryByRole("heading", { name: "Slow page" })).toBeNull();
    act(() => {
      release();
    });
    await screen.findByRole("heading", { name: "Slow page" });
  });
});
