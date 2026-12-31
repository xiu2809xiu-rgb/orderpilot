import type { Permission, Role } from "@orderpilot/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { beforeAll, describe, expect, it } from "vitest";
import { errorBody } from "@/test/fixtures";
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  HOLDING,
  holdBack,
  loadHomeNamespaces,
  makeTask,
  renderHome,
  serveHome,
} from "./homeTestKit";

// Home while its first list is on its way. How high that list will be depends
// on what comes, so nothing that stands under it is seen before it is there.

beforeAll(loadHomeNamespaces);

const timeline = () => screen.getByRole("region", { name: "My timeline" });
const inHours = (hours: number) =>
  new Date(Date.now() + hours * 3_600_000).toISOString();

/** What stands on the page from the greeting down, and whether each part waits for its place. */
const parts = () =>
  [...must(document.querySelector(".home-page")).children].map((part) => [
    part.querySelector("h1, h2, a, button")?.textContent ?? "",
    part.classList.contains("dx-late"),
  ]);

describe("Home while its first list is on its way", () => {
  const TIMELINE = ["My timeline", false];
  const STEPS = ["Orders in each step", true];
  type Parts = (string | boolean)[][];
  it.each<[string, Parts, Role, (readonly Permission[])?]>([
    ["Support", [TIMELINE, ["Upload a PO", true], STEPS], "SUPPORT"],
    ["approver", [TIMELINE, ["Overdue orders", true], STEPS], "APPROVER"],
    ["Warehouse", [TIMELINE, STEPS], "WAREHOUSE"],
    // The system admin has no inbox. With fewer permissions than theirs, one
    // of two other lists comes first.
    [
      "no inbox, and reads the tracker",
      [["Overdue orders", false], STEPS],
      "SYSTEM_ADMIN",
      HOLDING.tracker,
    ],
    [
      "no inbox, and reads the audit trail",
      [["Refused actions", false], STEPS],
      "SYSTEM_ADMIN",
      HOLDING.auditOnly,
    ],
    // The health of the services has one height, so the rules under it wait for
    // nothing. How many lines they need themselves is not known.
    [
      "system admin",
      [
        ["System health", false],
        ["Business rules", false],
        ["Refused actions", true],
      ],
      "SYSTEM_ADMIN",
    ],
  ])(
    "keeps back what stands under it: %s",
    async (_, expected, role, permissions) => {
      server.use(
        http.get("*/api/v1/*", async () => {
          await delay("infinite");
          return HttpResponse.json({});
        }),
      );
      renderHome(role, permissions && { permissions });
      await screen.findByRole("heading", { level: 1 });
      expect(parts().slice(1)).toEqual(expected);
    },
  );

  it("says that there is nothing in the box of a line, so that the part's name stays where it was", async () => {
    serveHome({ refused: [] });
    renderHome("SYSTEM_ADMIN");
    expect(await screen.findByText("No refused actions")).toHaveClass(
      "home-line",
    );
  });
});

describe("the timeline once it is there", () => {
  it("stays while the samples, which could not be read, are asked for again", async () => {
    const user = userEvent.setup();
    const first = makeTask({ dueAt: inHours(-30) });
    const second = makeTask({ dueAt: inHours(-20) });
    serveHome({ tasks: [first, second] });
    let asked = 0;
    server.use(
      http.get("*/api/v1/workflows/tasks", ({ request }) => {
        if (new URL(request.url).searchParams.get("source") !== "sample") {
          // Nothing returned: the handler before this one answers.
          return;
        }
        asked += 1;
        return HttpResponse.json(errorBody("INTERNAL_ERROR"), { status: 500 });
      }),
    );
    renderHome("WAREHOUSE");
    const button = (task: typeof first) => ({
      name: `Mark as packed for ${must(task.orderNo)}`,
    });
    await within(timeline()).findByRole("button", button(first));
    expect(asked).toBe(1);

    const letGo = holdBack("sample");
    await user.click(within(timeline()).getByRole("button", button(first)));
    // The samples are on their way again, and the work stays in sight.
    await within(timeline()).findByRole("button", button(second));
    expect(asked).toBe(1);
    expect(within(timeline()).queryByRole("status")).toBeNull();
    letGo();
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    expect(
      within(timeline()).getByRole("button", button(second)),
    ).toBeVisible();
  });
});
