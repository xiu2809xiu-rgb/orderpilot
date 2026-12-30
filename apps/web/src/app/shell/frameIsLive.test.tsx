import type { LiveList } from "@orderpilot/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ADMIN_NOTICES_KEY,
  useAdminNotices,
} from "@/features/governance/notices/useAdminNotices";
import i18n from "@/i18n";
import { isAbout, whenChanged } from "@/lib/live/live-queries";
import { createQueryClient } from "@/lib/query";
import { availabilityKey, useAvailability } from "@/lib/useAvailability";
import { useAvailabilityOf } from "@/lib/useAvailabilityOf";
import { myPictureKey, useMyPicture } from "@/lib/useMyPicture";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { Notifications } from "./Notifications";
import { loadShellOverlays } from "./overlays/preload";

const me = sessionFor("SUPPORT");
const client = createQueryClient();

/** The parts of the frame whose requests have a name of their own, not their address. */
function Frame() {
  useAdminNotices(true, false);
  useAvailability();
  useAvailabilityOf(["u-1"]);
  useMyPicture();
  return <Notifications />;
}

// The app's frame loads the words before it draws the bell, and the popover once the browser is idle.
beforeAll(async () => {
  await i18n.loadNamespaces(["common", "governance", "workflows"]);
  await loadShellOverlays();
});
beforeEach(() => {
  useSessionStore.getState().setSession(me);
});
afterEach(() => {
  client.clear();
  useSessionStore.setState({ status: "booting", session: null });
});

describe("the marks and figures around the page", () => {
  const cases: [string, readonly unknown[], LiveList][] = [
    ["the notices in the bell", ADMIN_NOTICES_KEY, "governance/notices"],
    ["the reminders in the bell", ["bell-reminders"], "workflows"],
    ["a person's own mark", availabilityKey(me.user.id), "availability"],
    ["a colleague's mark", ["availability", "of", "u-1"], "availability"],
    ["a person's own picture", myPictureKey(me.user.id), "profile-pictures"],
  ];

  it.each(cases)("%s follow a change at once", (_what, queryKey, list) => {
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Frame />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const query = must(client.getQueryCache().find({ queryKey }));
    expect(isAbout(query, [list])).toBe(true);
    expect(isAbout(query, ["orders"])).toBe(false);
    expect(whenChanged(query)).toBe("at once");
  });
});

describe("the bell", () => {
  it("keeps the rows of its two lists in place while it is open", async () => {
    useSessionStore.getState().setSession(sessionFor("APPROVER"));
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Notifications />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const says = () =>
      [["bell-reminders"], ADMIN_NOTICES_KEY].map((queryKey) =>
        whenChanged(must(client.getQueryCache().find({ queryKey }))),
      );
    const bell = screen.getByRole("button", { name: /^Notifications/ });
    expect(says()).toEqual(["at once", "at once"]);

    fireEvent.click(bell);
    await screen.findByRole("dialog");
    expect(says()).toEqual(["refresh", "refresh"]);

    fireEvent.click(bell);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(says()).toEqual(["at once", "at once"]);
  });
});
