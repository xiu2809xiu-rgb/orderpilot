import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cuesFor } from "@/features/nav";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import {
  loadNamespaces,
  renderAt,
  SPECS,
  stubApi,
} from "../orders/ordersTestKit";
import { CountTile } from "./CountTile";

beforeAll(async () => {
  await loadNamespaces();
});

beforeEach(() => {
  vi.unstubAllGlobals();
  const session = sessionFor("SUPPORT");
  useSessionStore.setState({ status: "active", session });
});

function cue() {
  const found = cuesFor(sessionFor("SUPPORT")).find(
    ({ cue: one }) => one.id === "openOrders",
  );
  if (!found) throw new Error("SUPPORT has no openOrders tile");
  return found.cue;
}

describe("a home count tile and its press", () => {
  it("is one link inside a card that answers a press and keeps the ring out", async () => {
    stubApi({ specs: SPECS });
    renderAt(<CountTile cue={cue()} />, "/");
    const link = await screen.findByRole("link", {
      name: /^Open orders\s*\d+$/,
    });
    const face = link.parentElement;
    expect(face).toHaveClass("kit-press-face");
    expect(face?.parentElement).toHaveAttribute("data-pulse", "off");
    // The link is the whole face, so the card is one target.
    expect(face?.querySelectorAll("a, button")).toHaveLength(1);
  });
});
