import type { TwoStepResetNotice, TwoStepStatus } from "@orderpilot/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import {
  json,
  loadTwoStepWords,
  networkFailure,
  OFF,
  ON,
  record,
  renderCard,
  serveStatus,
} from "@/app/pages/settings/twoStepTestKit";
import { useToastStore } from "@/components/common/toast";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { held } from "@/test/held";

const NOTICE: TwoStepResetNotice = {
  id: "00000000-0000-7000-8000-000000000390",
  // 11 am in Singapore, so the day is the same in every time zone the test runs in.
  at: "2026-12-15T03:00:00.000Z",
  byOperator: false,
  byRole: "SYSTEM_ADMIN",
};
const RESET: TwoStepStatus = { ...OFF, resetNotice: NOTICE };
const WORDS =
  "A System admin turned off your two-step verification on 15 Dec 2026.";
const SEEN_WORDS = "Marked as seen. It will not show again.";

beforeAll(async () => {
  await loadTwoStepWords();
  await i18n.loadNamespaces(["governance"]);
});

/** A person who signs in with a password, so setup asks for it first and calls nothing. */
const renderForPerson = () => renderCard({ role: "LOGISTICS", demo: false });

describe("the notice of a two-step reset, on the Sign-in card (#390)", () => {
  it("draws nothing when there is nothing to tell", async () => {
    serveStatus(OFF);
    renderForPerson();
    await screen.findByRole("button", { name: "Turn on" });
    expect(screen.queryByText(/turned off your two-step/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Got it" })).toBeNull();
  });

  it("says when and which role turned it off, and Turn it on again opens the setup", async () => {
    const user = userEvent.setup();
    serveStatus(RESET);
    renderForPerson();

    expect(await screen.findByText(WORDS)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Turn it on again" }));

    // The setup dialog is lazy, and its first import can take longer than the
    // default second when the whole suite runs at once.
    const dialog = await screen.findByRole("dialog", {}, { timeout: 5_000 });
    expect(dialog).toHaveTextContent("Turn on two-step verification");
  });

  it("names a role that needs 'An' in words that read right", async () => {
    serveStatus({ ...OFF, resetNotice: { ...NOTICE, byRole: "AUDITOR" } });
    renderForPerson();
    expect(
      await screen.findByText(
        "An Auditor turned off your two-step verification on 15 Dec 2026.",
      ),
    ).toBeInTheDocument();
  });

  it("says an operator did it when the operator script reset it (#649)", async () => {
    serveStatus({
      ...OFF,
      resetNotice: { ...NOTICE, byOperator: true, byRole: null },
    });
    renderForPerson();
    expect(
      await screen.findByText(
        "An operator turned off your two-step verification on 15 Dec 2026.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Got it" })).toBeEnabled();
  });

  it("offers no Turn it on again once two-step is on again", async () => {
    serveStatus({ ...ON, resetNotice: NOTICE });
    renderForPerson();
    await screen.findByText(WORDS);
    expect(
      screen.queryByRole("button", { name: "Turn it on again" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Got it" })).toBeEnabled();
  });

  it("sends one request however fast Got it is pressed, then says it is seen and takes focus", async () => {
    const user = userEvent.setup();
    serveStatus(RESET);
    const bodies = record("/reset-notice/seen", () => json({ data: OFF }));
    renderForPerson();

    await user.dblClick(await screen.findByRole("button", { name: "Got it" }));

    const seen = await screen.findByText(SEEN_WORDS);
    expect(seen).toHaveFocus();
    expect(bodies).toEqual([{ id: NOTICE.id }]);
    expect(screen.queryByText(WORDS)).toBeNull();
    expect(screen.queryByRole("button", { name: "Got it" })).toBeNull();
  });

  it("shows the ring on Got it while the mark is on its way", async () => {
    const user = userEvent.setup();
    serveStatus(RESET);
    const reply = held();
    record("/reset-notice/seen", async () => {
      await reply.promise;
      return json({ data: OFF });
    });
    renderForPerson();
    const gotIt = await screen.findByRole("button", { name: "Got it" });
    await user.click(gotIt);
    expect(gotIt).toHaveAttribute("data-progress", "working");
    reply.release();
    expect(await screen.findByText(SEEN_WORDS)).toBeInTheDocument();
  });

  it("says why it could not be marked seen, with the trace ID, and keeps the notice", async () => {
    const user = userEvent.setup();
    serveStatus(RESET);
    record("/reset-notice/seen", () =>
      json(
        {
          error: {
            code: "NOT_FOUND",
            message: "Notice was not found.",
            details: null,
            traceId: "trace-reset-notice-1",
          },
        },
        404,
      ),
    );
    renderForPerson();

    await user.click(await screen.findByRole("button", { name: "Got it" }));

    await waitFor(() => {
      expect(useToastStore.getState().items.at(-1)).toMatchObject({
        kind: "error",
        message: "The notice was not marked seen",
        description: "Notice was not found. Trace ID: trace-reset-notice-1",
      });
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Got it" })).toBeEnabled();
    });
    expect(screen.getByText(WORDS)).toBeInTheDocument();
  });

  it("lets the person press Got it again after a mark that failed", async () => {
    const user = userEvent.setup();
    serveStatus(RESET);
    let answers = 0;
    const bodies = record("/reset-notice/seen", () =>
      ++answers === 1 ? networkFailure() : json({ data: OFF }),
    );
    renderForPerson();

    const gotIt = await screen.findByRole("button", { name: "Got it" });
    await user.click(gotIt);
    await waitFor(() => {
      expect(useToastStore.getState().items.at(-1)).toMatchObject({
        kind: "error",
        message: "The notice was not marked seen",
      });
    });
    await waitFor(() => {
      expect(gotIt).toBeEnabled();
    });
    await user.click(gotIt);

    expect(await screen.findByText(SEEN_WORDS)).toBeInTheDocument();
    expect(bodies).toEqual([{ id: NOTICE.id }, { id: NOTICE.id }]);
  });

  it("has no axe violations, with the notice and once it is seen", async () => {
    const user = userEvent.setup();
    serveStatus(RESET);
    record("/reset-notice/seen", () => json({ data: OFF }));
    const { container } = renderForPerson();
    const card = await screen.findByRole("region", { name: "Sign-in" });
    await within(card).findByText(WORDS);
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(card).getByRole("button", { name: "Got it" }));
    await within(card).findByText(SEEN_WORDS);
    expect(await axeViolations(container)).toEqual([]);
  });
});
