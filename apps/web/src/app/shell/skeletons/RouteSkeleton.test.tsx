import { render, screen, waitFor } from "@testing-library/react";
import { useEffect, type ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { whenThePageIsThere } from "@/lib/pageWait";
import { RouteSkeleton } from "./RouteSkeleton";

/** Waits for the page in an effect of its own, as the shell's menus do. */
function Menu({ fetch }: { fetch: () => void }) {
  useEffect(() => whenThePageIsThere(fetch), [fetch]);
  return <button type="button">Menu</button>;
}

it("says for as long as it is on the screen that a page is on its way", async () => {
  const fetch = vi.fn();
  // The menus stand before the page region, so their effects run before its own.
  const shell = (page: ReactNode) => (
    <MemoryRouter>
      <Menu fetch={fetch} />
      {page}
    </MemoryRouter>
  );
  const { rerender } = render(shell(<RouteSkeleton />));
  expect(screen.getByRole("status")).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();

  rerender(shell(<h1>The page</h1>));
  await waitFor(() => {
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
