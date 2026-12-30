import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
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

afterEach(() => {
  vi.useRealTimers();
});

const SENT = /^Marked the PI for SO-0084 as sent at \d\d:\d\d$/;
const PI = makeTask({
  kind: "SEND_PI",
  assigneeRole: "SUPPORT",
  orderNo: "SO-0084",
});

describe("the home screen", () => {
  it.each([
    ["2026-12-27T00:30:00.000Z", "Good morning, Mei"],
    ["2026-12-27T03:59:00.000Z", "Good morning, Mei"],
    ["2026-12-27T04:00:00.000Z", "Good afternoon, Mei"],
    ["2026-12-27T09:59:00.000Z", "Good afternoon, Mei"],
    ["2026-12-27T10:00:00.000Z", "Good evening, Mei"],
  ])("greets the person by the time in Singapore (%s)", async (at, words) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(at));
    serveHome({ tasks: [PI] });
    renderHome("SUPPORT");
    expect(
      await screen.findByRole("heading", { level: 1, name: words }),
    ).toBeVisible();
    expect(screen.getByText("Sunday, 27 December 2026")).toBeVisible();
  });

  it("starts again for the next person: a role switch on Home leaves none of the last one's Done today", async () => {
    const user = userEvent.setup();
    serveHome({ tasks: [PI] });
    renderHome("SUPPORT");
    await user.click(
      await screen.findByRole("button", {
        name: "Mark PI as sent for SO-0084",
      }),
    );
    expect(await screen.findByText(SENT)).toBeVisible();
    // The role switcher signs the next person in and stays on this route.
    act(() => {
      useSessionStore.setState({
        status: "active",
        session: sessionFor("FINANCE"),
      });
    });
    await waitFor(() => {
      expect(screen.queryByText(SENT)).toBeNull();
    });
  });

  it("has no accessibility violation", async () => {
    serveHome({ tasks: [PI, makeTask({ assigneeRole: "SUPPORT" })] });
    const { container } = renderHome("SUPPORT");
    await screen.findByRole("button", { name: /^Mark/ });
    await screen.findByText("106 sample orders");
    expect(await axeViolations(container)).toEqual([]);
  }, 60_000);
});
