import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { servePages } from "../uploadHarness";
import {
  drawn,
  loadPageViewWords,
  mountView,
  outlines,
} from "./pageViewHarness";

loadPageViewWords();

const HIDDEN = { flag: "hidden" as const, reason: "white_text" };

describe("a layer over the drawn page", () => {
  it("does not draw the layer, nor the outlines it replaces, before the page is drawn", async () => {
    servePages([{ segments: [{ box: [0.1, 0.1, 0.3, 0.03] }] }]);
    mountView({ layer: () => <p>the layer</p> });
    expect(screen.queryByText("the layer")).toBeNull();
    await drawn();
    expect(screen.getByText("the layer")).toBeVisible();
  });

  it("is given the page that is on screen, and draws it", async () => {
    const user = userEvent.setup();
    servePages([
      { segments: [{ box: [0.1, 0.1, 0.3, 0.03] }] },
      { segments: [{ box: [0.1, 0.2, 0.3, 0.03] }] },
    ]);
    mountView({ layer: (page) => <p>layer of page {page}</p> });
    await drawn();
    expect(screen.getByText("layer of page 1")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("layer of page 2")).toBeVisible();
    expect(screen.queryByText("layer of page 1")).toBeNull();
  });

  it("leaves out the outlines of plain text, and keeps the outline of hidden text, when there is a layer", async () => {
    servePages([
      {
        segments: [
          { box: [0.1, 0.1, 0.3, 0.03] },
          { box: [0.1, 0.2, 0.3, 0.03], flags: [HIDDEN] },
        ],
      },
    ]);
    mountView({ layer: () => null });
    await drawn();
    expect(outlines()).toHaveLength(1);
    expect(outlines()[0]).toHaveAttribute("data-hidden", "true");
  });

  it("draws every outline when there is no layer, as before", async () => {
    servePages([
      {
        segments: [
          { box: [0.1, 0.1, 0.3, 0.03] },
          { box: [0.1, 0.2, 0.3, 0.03], flags: [HIDDEN] },
        ],
      },
    ]);
    mountView();
    await drawn();
    expect(outlines()).toHaveLength(2);
  });

  it("follows a page given by its parent, and tells the parent when the person turns it", async () => {
    const user = userEvent.setup();
    const turned: number[] = [];
    servePages([{ segments: [] }, { segments: [] }]);
    const view = mountView({
      page: 2,
      onPage: (page) => {
        turned.push(page);
      },
    });
    await waitFor(() => {
      expect(screen.getByText("Page 2 of 2")).toBeVisible();
    });
    await user.click(screen.getByRole("button", { name: "Previous page" }));
    expect(turned).toEqual([1]);
    view.unmount();
  });

  it("says nothing of plain outlines in its legend under a layer, only of hidden text", async () => {
    servePages([
      {
        segments: [
          { box: [0.1, 0.1, 0.3, 0.03] },
          { box: [0.1, 0.2, 0.3, 0.03], flags: [HIDDEN] },
        ],
      },
    ]);
    mountView({ layer: () => null });
    await drawn();
    expect(screen.queryByText("Text the server's checks found")).toBeNull();
    expect(
      screen.getByText(/Text that may not be visible: it is drawn in white/),
    ).toBeVisible();
    expect(
      screen.getByText("Text that may not be visible keeps a dashed outline."),
    ).toBeVisible();
  });

  it("shows no legend under a layer when no text may be hidden", async () => {
    servePages([{ segments: [{ box: [0.1, 0.1, 0.3, 0.03] }] }]);
    mountView({ layer: () => null });
    await drawn();
    expect(
      screen.queryByRole("region", { name: "What the outlines mean" }),
    ).toBeNull();
  });
});
