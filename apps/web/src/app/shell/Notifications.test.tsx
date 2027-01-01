import type { Role, WorkflowNotice } from "@orderpilot/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderWorkflowPage } from "@/features/workflows/render";
import i18n from "@/i18n";
import { server } from "@/test/server";
import { Notifications } from "./Notifications";
import { adminNoticesModule } from "./overlays/admin-notices";
import { loadShellOverlays } from "./overlays/preload";
import { RouteSkeleton } from "./skeletons/RouteSkeleton";

// The bell as it is once the browser has prefetched the popover. A click before
// that moment is covered in overlays/deferred.test.tsx; here it would only add
// a cold import to the wait, which a full parallel run can push past 5 s.
beforeAll(async () => {
  // The app's frame loads both before it draws the bar.
  await i18n.loadNamespaces(["common", "workflows"]);
  await loadShellOverlays();
});

/** The one address the bell asks for reminders at. */
const SENT = "*/api/v1/workflows/reminders/for-me";

function sent(
  index: number,
  more: Partial<WorkflowNotice> = {},
): WorkflowNotice {
  return {
    id: `00000000-0000-4000-8000-0000000002${String(index).padStart(2, "0")}`,
    kind: "REMINDER",
    taskKind: "CONFIRM_PAYMENT",
    orderNo: `SO-20261102-00${String(10 + index)}`,
    dueAt: "2026-11-03T09:00:00Z",
    sentAt: "2026-11-02T09:00:00Z",
    ...more,
  };
}

/** The route's answer: the newest five at most, and how many there are. */
const answer = (data: WorkflowNotice[], total = data.length) =>
  HttpResponse.json({
    data,
    meta: { page: 1, pageSize: 5, total, samples: 3, mock: false },
  });

function open(role: Role) {
  return renderWorkflowPage(<Notifications />, { role, route: "/", path: "/" });
}

describe("the bell", () => {
  it("counts what was sent to the person and lists the newest five, each opening its order", async () => {
    server.use(
      http.get(SENT, () =>
        answer(
          [1, 2, 3, 4, 5].map((index) => sent(index)),
          7,
        ),
      ),
    );
    open("FINANCE");
    const bell = await screen.findByRole("button", {
      name: "Notifications: 7 reminders",
    });
    fireEvent.click(bell);
    expect(
      await screen.findByRole("link", {
        name: /^Confirm payment for SO-20261102-0011\s*Due 3 Nov/,
      }),
    ).toHaveAttribute("href", "/orders/SO-20261102-0011");
    expect(
      screen.getAllByRole("link", { name: /^Confirm payment/ }),
    ).toHaveLength(5);
    expect(screen.getByRole("link", { name: "See all (7)" })).toHaveAttribute(
      "href",
      "/workflows/reminders",
    );
  });

  it("tells Management of an approval that is late, though it has no inbox of its own", async () => {
    server.use(
      http.get(SENT, () =>
        answer([sent(1, { kind: "ESCALATION", taskKind: "APPROVE_SPR" })]),
      ),
    );
    open("MANAGEMENT");
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Notifications: 1 reminder",
      }),
    );
    expect(
      await screen.findByRole("link", {
        name: /^Approve SPR for SO-20261102-0011 is overdue/,
      }),
    ).toHaveAttribute("href", "/orders/SO-20261102-0011");
  });

  it("never counts a sample: it asks for what was sent about stored orders, and leads to the page that names the rest (#703)", async () => {
    const asked: string[] = [];
    server.use(
      http.get("*/api/v1/workflows/*", ({ request }) => {
        const { pathname, search } = new URL(request.url);
        asked.push(`${pathname}${search}`);
        return answer([]);
      }),
    );
    open("SUPPORT");
    fireEvent.click(
      await screen.findByRole("button", { name: "Notifications" }),
    );
    expect(await screen.findByText("No reminders right now.")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Open Reminders" }),
    ).toHaveAttribute("href", "/workflows/reminders");
    expect(
      screen.getByRole("button", { name: "Notifications", hidden: true }),
    ).toHaveTextContent("");
    expect(asked).toEqual([
      "/api/v1/workflows/reminders/for-me?source=stored&pageSize=5",
    ]);
  });

  it("says so when they cannot be loaded, because one may be waiting", async () => {
    server.use(http.get(SENT, () => HttpResponse.json({}, { status: 500 })));
    open("FINANCE");
    fireEvent.click(
      await screen.findByRole("button", { name: "Notifications" }),
    );
    expect(
      await screen.findByText("Could not load your reminders."),
    ).toBeVisible();
    expect(
      screen.queryByText("No reminders right now."),
    ).not.toBeInTheDocument();
  });

  it("says plainly that a role with no part in the workflows has nothing to be reminded of", async () => {
    let asked = false;
    server.use(
      http.get(SENT, () => {
        asked = true;
        return HttpResponse.json({});
      }),
    );
    open("SYSTEM_ADMIN");
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    expect(
      await screen.findByText(
        "Your role has no task inbox, so there is nothing to remind you about.",
      ),
    ).toBeInTheDocument();
    expect(asked).toBe(false);
  });

  it("adds the approver's unread governance notices to the count, and lists them (#383)", async () => {
    server.use(
      http.get(SENT, () => answer([sent(1), sent(2)])),
      http.get("*/api/v1/governance/notices", () =>
        HttpResponse.json({
          data: [
            {
              id: "00000000-0000-7000-8000-000000000383",
              kind: "admin-role-widened",
              actorName: "Daniel Koh",
              permissions: ["orders.read"],
              fromRole: null,
              createdAt: "2026-11-24T10:42:00.000Z",
              read: false,
            },
          ],
          meta: { page: 1, pageSize: 5, total: 1, unread: 1 },
        }),
      ),
    );
    open("APPROVER");
    // The name holds the number the badge shows, so a person who says what
    // they see can still reach the button (WCAG 2.5.3, label in name).
    const bell = await screen.findByRole("button", {
      name: "Notifications: 3 (2 reminders, 1 notice)",
    });
    expect(bell).toHaveTextContent("3");
    fireEvent.click(bell);
    expect(
      await screen.findByText(
        "Daniel Koh gave the System admin role Read orders.",
      ),
    ).toBeInTheDocument();
  });

  it("fetches the part that draws them ahead of time, and at the opening again", async () => {
    const load = vi.spyOn(adminNoticesModule, "load");
    server.use(
      http.get(SENT, () => answer([])),
      http.get("*/api/v1/governance/notices", () =>
        HttpResponse.json({
          data: [],
          meta: { page: 1, pageSize: 5, total: 0, unread: 0 },
        }),
      ),
    );
    open("APPROVER");
    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    // One that did not arrive the first time would be asked for here.
    expect(load).toHaveBeenCalledTimes(2);
    load.mockRestore();
  });

  it("fetches nothing ahead of time while the page is on its way, and the part at the opening", async () => {
    const load = vi.spyOn(adminNoticesModule, "load");
    server.use(
      http.get(SENT, () => answer([])),
      http.get("*/api/v1/governance/notices", () =>
        HttpResponse.json({
          data: [],
          meta: { page: 1, pageSize: 5, total: 0, unread: 0 },
        }),
      ),
    );
    // No busy moment holds anything back here, so only the page can.
    vi.stubGlobal("requestIdleCallback", (task: () => void) => {
      task();
      return 1;
    });
    renderWorkflowPage(
      <>
        <Notifications />
        <RouteSkeleton />
      </>,
      { role: "APPROVER", route: "/", path: "/" },
    );
    const bell = await screen.findByRole("button", { name: "Notifications" });
    expect(load).not.toHaveBeenCalled();
    fireEvent.click(bell);
    expect(load).toHaveBeenCalledTimes(1);
    load.mockRestore();
  });

  it("asks nothing about governance for a role that does not decide approvals (#383)", async () => {
    const load = vi.spyOn(adminNoticesModule, "load");
    let asked = false;
    server.use(
      http.get(SENT, () => answer([])),
      http.get("*/api/v1/governance/notices", () => {
        asked = true;
        return HttpResponse.json({});
      }),
    );
    open("FINANCE");
    fireEvent.click(
      await screen.findByRole("button", { name: "Notifications" }),
    );
    expect(await screen.findByText("No reminders right now.")).toBeVisible();
    expect(asked).toBe(false);
    expect(load).not.toHaveBeenCalled();
    load.mockRestore();
  });
});
