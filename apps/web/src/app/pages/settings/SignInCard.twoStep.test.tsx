import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import {
  loadTwoStepWords,
  OFF,
  ON,
  renderCard,
  serveStatus,
  serveStatusError,
} from "./twoStepTestKit";

beforeAll(loadTwoStepWords);

const card = () => screen.getByRole("region", { name: "Sign-in" });

describe("two-step on the Sign-in card", () => {
  it("says it is checking while the state is on its way", () => {
    serveStatus(OFF);
    renderCard();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Checking two-step verification",
    );
    // Its line has a place already, of two lines on a phone.
    expect(
      card().querySelector('li:first-child [data-slot="skeleton"]'),
    ).toHaveClass("h-5", "max-sm:h-10");
  });

  it("shows two-step as off, with a quiet Turn on button", async () => {
    serveStatus(OFF);
    renderCard();
    const turnOn = await screen.findByRole("button", { name: "Turn on" });
    expect(turnOn).toBeEnabled();
    // Nothing on the Account section is the one thing to do, so nothing is filled.
    expect(turnOn).toHaveAttribute("data-variant", "outline");
    expect(turnOn).toHaveAccessibleDescription(
      "Ask for a code from your phone when you sign in with your password.",
    );
    expect(
      within(card()).getByText("Two-step verification"),
    ).toBeInTheDocument();
    const chip = within(card()).getByText("Off");
    expect(chip).not.toHaveClass("text-success");
    expect(chip.querySelector("svg")).toHaveClass("lucide-shield-off");
    expect(screen.queryByRole("button", { name: "Turn off" })).toBeNull();
  });

  it("offers Sign out in every state of two-step: while it loads, once it is read, and when it cannot be read", async () => {
    const signOut = () =>
      within(card()).getByRole("button", { name: "Sign out" });
    serveStatus(OFF);
    const read = renderCard();
    expect(
      screen.getByText("Checking two-step verification"),
    ).toBeInTheDocument();
    expect(signOut()).toBeEnabled();
    await screen.findByRole("button", { name: "Turn on" });
    expect(signOut()).toBeEnabled();
    read.unmount();
    serveStatusError("INTERNAL_ERROR");
    renderCard();
    await screen.findByRole("alert");
    expect(signOut()).toBeEnabled();
  });

  it("shows two-step as on, since when, and the buttons to turn off and to make new codes", async () => {
    serveStatus(ON);
    renderCard();
    expect(
      await screen.findByRole("button", { name: "Turn off" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Turn off" }),
    ).toHaveAccessibleDescription(
      "A code from your phone is asked for when you sign in with your password.",
    );
    const chip = within(card()).getByText("On");
    expect(chip).toHaveClass("text-success");
    expect(chip.querySelector("svg")).toHaveClass("lucide-shield-check");
    expect(screen.getByText("On since 20 Nov 2026")).toBeInTheDocument();
    expect(screen.getByText("10 codes left")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "New recovery codes" }),
    ).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });

  it("asks for new codes when two are left, in the codes' own row and once, and not at three", async () => {
    serveStatus({ ...ON, recoveryCodesLeft: 2 });
    const first = renderCard();
    const warning = await screen.findByText(
      "Only 2 left. Make new codes soon.",
    );
    const row = warning.closest("li");
    expect(row).toHaveTextContent(/^Recovery codes/);
    expect(warning).toHaveClass("text-warning");
    // The button that helps is described by it.
    expect(
      screen.getByRole("button", { name: "New recovery codes" }),
    ).toHaveAccessibleDescription("Only 2 left. Make new codes soon.");
    expect(screen.queryByText("2 codes left")).toBeNull();
    first.unmount();
    serveStatus({ ...ON, recoveryCodesLeft: 3 });
    renderCard();
    expect(await screen.findByText("3 codes left")).not.toHaveClass(
      "text-warning",
    );
    expect(screen.queryByText(/Make new codes/)).toBeNull();
  });

  it("says that none is left, and that new ones are needed now", async () => {
    serveStatus({ ...ON, recoveryCodesLeft: 0 });
    renderCard();
    expect(
      await screen.findByText("None left. Make new codes now."),
    ).toBeInTheDocument();
  });

  it("warns of a lock in the last 7 days with its date, whether the card reads on or off", async () => {
    serveStatus({ ...OFF, lastLockedAt: "2026-11-22T03:00:00.000Z" });
    const first = renderCard();
    expect(
      await screen.findByText(
        "Too many wrong codes were entered for your account on 22 Nov 2026. If that was not you, someone may know your password.",
      ),
    ).toBeInTheDocument();
    first.unmount();
    serveStatus({ ...ON, lastLockedAt: "2026-11-22T03:00:00.000Z" });
    renderCard();
    expect(await screen.findByText(/on 22 Nov 2026/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Turn off" }),
    ).toBeInTheDocument();
  });

  it("offers nothing for an account with no password, and says why", async () => {
    serveStatus({ ...OFF, hasPassword: false });
    renderCard();
    expect(
      await screen.findByText(
        "This account has no password, so there is no email and password sign-in for two-step to protect.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });

  it("shows a line and no button for a demo session on an account that could not be undone", async () => {
    serveStatus({ ...OFF, demoAdminBlocked: true });
    renderCard({ role: "SYSTEM_ADMIN" });
    expect(
      await screen.findByText(
        /A demo session cannot turn on two-step verification for this account/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });

  it("still offers Turn off to a demo session when two-step is on for that account", async () => {
    serveStatus({ ...ON, demoAdminBlocked: true });
    renderCard({ role: "SYSTEM_ADMIN" });
    expect(
      await screen.findByRole("button", { name: "Turn off" }),
    ).toBeEnabled();
  });

  it("shows the error with its trace id and tries again on request", async () => {
    serveStatusError("INTERNAL_ERROR");
    const user = userEvent.setup();
    renderCard();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("trace-status-1");
    serveStatus(OFF);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("button", { name: "Turn on" }),
    ).toBeInTheDocument();
  });
});
