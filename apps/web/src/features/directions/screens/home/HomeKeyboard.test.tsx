import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useSessionStore } from "@/stores/session";
import {
  loadHomeNamespaces,
  makeTask,
  renderHome,
  serveHome,
} from "./homeTestKit";

beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
});

describe("the keyboard on Home", () => {
  it("goes through the page in the order it is read, one stop for each thing", async () => {
    const user = userEvent.setup();
    serveHome({
      tasks: [
        makeTask({
          kind: "SEND_PI",
          assigneeRole: "SUPPORT",
          orderNo: "SO-0084",
        }),
        makeTask({
          kind: "REVIEW_FIELDS",
          assigneeRole: "SUPPORT",
          orderNo: "SO-0085",
          customerName: "Vellamar Network Stores",
          dueAt: new Date(Date.now() + 3_600_000).toISOString(),
        }),
      ],
    });
    renderHome("SUPPORT");
    const steps = await screen.findByRole("region", {
      name: "Orders in each step",
    });
    await waitFor(() => {
      expect(within(steps).getAllByRole("link")).toHaveLength(9);
    });
    await screen.findByRole("button", { name: /^Mark PI as sent/ });

    const stops: string[] = [];
    for (let step = 0; step < 7; step++) {
      await user.tab();
      const at = document.activeElement;
      stops.push(at?.getAttribute("aria-label") ?? at?.textContent ?? "");
    }
    expect(stops).toEqual([
      "SO-0084",
      "Mark PI as sent for SO-0084",
      "Confirm the PO from Vellamar Network Stores",
      "Upload a PO",
      "New order",
      "6PO received 6 orders",
      "22Stock check 22 orders, busiest step",
    ]);
  });
});
