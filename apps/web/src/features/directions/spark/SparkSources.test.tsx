import type { SparkSource } from "@orderpilot/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { SparkSources } from "./SparkSources";

beforeAll(() => i18n.loadNamespaces(["directions", "directions-spark"]));
beforeEach(() => {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});

const GUIDE: SparkSource = { kind: "help", id: "undo", label: "Undo a step" };
const ORDER: SparkSource = {
  kind: "order",
  id: "SO-0006",
  label: "Order SO-0006",
};
const pageOfDocument = (page: number): SparkSource => ({
  kind: "document",
  id: "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c",
  label: `Document po.pdf, page ${String(page)}`,
  page,
});

function show(...sources: readonly SparkSource[]) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>
        <SparkSources sources={sources} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const descriptionOf = (chip: HTMLElement): HTMLElement =>
  must(document.getElementById(must(chip.getAttribute("aria-describedby"))));

describe("what an answer is based on", () => {
  it("has a heading only for a group that holds something", () => {
    const headings = () =>
      ["From the help guide", "Sources Spark looked at"].filter(
        (heading) => screen.queryByText(heading) !== null,
      );
    const guide = show(GUIDE);
    expect(headings()).toEqual(["From the help guide"]);
    guide.unmount();
    const records = show(ORDER);
    expect(headings()).toEqual(["Sources Spark looked at"]);
    records.unmount();
    show(ORDER, GUIDE);
    // The guide stands first, whatever the tools looked at first.
    expect(headings()).toEqual([
      "From the help guide",
      "Sources Spark looked at",
    ]);
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(["/settings?section=help&topic=undo", "/orders/SO-0006"]);
  });

  it("says where each chip leads to a screen reader, and not on the screen", () => {
    show(GUIDE, pageOfDocument(1), pageOfDocument(2));
    const chips = screen.getAllByRole("link");
    expect(chips.map((chip) => descriptionOf(chip).textContent)).toEqual([
      "Open this page of the help guide",
      "Open its review page",
      "Open its review page",
    ]);
    for (const chip of chips) expect(descriptionOf(chip)).not.toBeVisible();
    // Two pages of one document: each chip has a description of its own.
    expect(new Set(chips.map(descriptionOf)).size).toBe(3);
  });
});
