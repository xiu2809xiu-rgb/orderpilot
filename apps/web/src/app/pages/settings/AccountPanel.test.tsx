import { act, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Session } from "@orderpilot/shared";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { AccountPanel } from "./AccountPanel";
import { loadSettingsWords, renderSettings } from "./settingsTestKit";
import { OFF, serveStatus } from "./twoStepTestKit";

beforeAll(loadSettingsWords);
// The Sign-in card of this section asks for the state of two-step.
beforeEach(() => {
  serveStatus(OFF);
});

/** The session changes while the section is on screen. */
function become(session: Session) {
  act(() => {
    useSessionStore.getState().setSession(session);
  });
}

describe("the account section", () => {
  it("is three cards: who you are, how you sign in, what you can do", () => {
    renderSettings(<AccountPanel />, { role: "FINANCE" });
    expect(
      screen
        .getAllByRole("region")
        .map(
          (card) =>
            card.getAttribute("aria-label") ??
            card.querySelector("h2")?.textContent,
        ),
    ).toEqual(["Profile", "Sign-in", "What you can do"]);
  });

  it("has no filled button: nothing here is the one thing to do", async () => {
    renderSettings(<AccountPanel />, { role: "SUPPORT" });
    await screen.findByRole("button", { name: "Turn on" });
    const filled = screen
      .getAllByRole("button")
      .filter((button) => button.className.includes("bg-primary"));
    expect(filled).toEqual([]);
  });

  it("says what the role is for, in words, under the person's name and email", () => {
    renderSettings(<AccountPanel />, { role: "FINANCE" });
    const session = sessionFor("FINANCE");
    expect(screen.getByText(session.user.displayName)).toBeInTheDocument();
    expect(screen.getByText(session.user.email)).toBeInTheDocument();
    expect(
      screen.getByText(
        "Confirms payments, pays vendors, and clears payment holds with a second approver.",
      ),
    ).toBeInTheDocument();
  });

  it("links to what every role can do only for a role that may read the matrix", () => {
    const support = renderSettings(<AccountPanel />, { role: "SUPPORT" });
    expect(
      screen.queryByRole("link", { name: "See what every role can do" }),
    ).toBeNull();
    support.unmount();
    renderSettings(<AccountPanel />, { role: "SYSTEM_ADMIN" });
    expect(
      screen.getByRole("link", { name: "See what every role can do" }),
    ).toHaveAttribute("href", "/governance?tab=matrix");
  });

  it("says so when the role holds nothing yet", () => {
    renderSettings(<AccountPanel />, { role: "SUPPORT" });
    become({
      ...sessionFor("SUPPORT"),
      permissions: [],
    });
    expect(
      screen.getByText(
        "Your role has no access yet. Ask a system admin to give you one.",
      ),
    ).toBeInTheDocument();
  });

  it("offers Sign out", () => {
    renderSettings(<AccountPanel />, { role: "SUPPORT" });
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });
});
