import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { InShellContext } from "@/app/shell/inShell";
import { masterDataRoutes } from "./routes";

// The code of these two pages never comes, so that what stands in their place
// can be looked at.
vi.mock("./ItemsPage", () => new Promise(() => undefined));
vi.mock("./ItemDetailPage", () => new Promise(() => undefined));

const blocksAt = (address: string) => {
  const router = createMemoryRouter(
    [{ path: "/master-data", children: masterDataRoutes }],
    { initialEntries: [`/master-data/${address}`] },
  );
  const { container, unmount } = render(
    <InShellContext value>
      <RouterProvider router={router} />
    </InShellContext>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Loading");
  const { length } = container.querySelectorAll(".dx-bone");
  unmount();
  return length;
};

describe("a page of master data whose code is on its way", () => {
  it("has a shape in its place, a record's another than a list's", () => {
    const [list, record] = [blocksAt("items"), blocksAt("items/ITM-001")];
    expect(list).toBeGreaterThan(0);
    expect(record).toBeGreaterThan(0);
    expect(record).not.toBe(list);
  });
});
