import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { HttpResponse, http } from "msw";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Toaster } from "@/components/common";
import { useToastStore } from "@/components/common/toast";
import { createQueryClient } from "@/lib/query";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import { held } from "@/test/held";
import { pressOnce, pressTwice } from "@/test/pressTwice";
import { server } from "@/test/server";
import { watchProgress } from "@/test/watchProgress";
import { useSessionStore } from "@/stores/session";
import { UsersTab } from "./UsersTab";

const admin = sessionFor("SYSTEM_ADMIN");
const CREATED = "2026-11-01T00:00:00.000Z";
const NOTE =
  "Unavailable in production until every reset reliably tells the person (#615)";

/** One row of the list. Synthetic people on the reserved example.test domain. */
function person(id: string, name: string, twoStepOn: boolean | null) {
  return {
    id,
    displayName: name,
    email: `${name.toLowerCase().replaceAll(" ", ".")}@example.test`,
    role: "SUPPORT",
    disabled: false,
    disabledAt: null,
    createdAt: CREATED,
    twoStepOn,
  };
}
const ON_ID = "00000000-0000-4000-8000-000000000042";
const OFF_ID = "00000000-0000-4000-8000-000000000043";
// Your own row has two-step on, so only "it is you" can hide its button.
const me = {
  ...person(admin.user.id, admin.user.displayName, true),
  email: admin.user.email,
  role: "SYSTEM_ADMIN",
};

function serveUsers(
  resetAvailable: boolean,
  rows = [
    me,
    person(ON_ID, "Synthetic On", true),
    person(OFF_ID, "Synthetic Off", false),
  ],
) {
  server.use(
    http.get("*/api/v1/users", () =>
      HttpResponse.json({
        data: rows,
        meta: { page: 1, pageSize: 100, total: rows.length, resetAvailable },
      }),
    ),
  );
}

/** Answers the reset and counts the calls, per person. */
function serveReset(answer: () => Response | Promise<Response>) {
  const calls: string[] = [];
  server.use(
    http.post("*/api/v1/users/:id/two-step/reset", ({ params }) => {
      calls.push(String(params.id));
      return answer();
    }),
  );
  return calls;
}
const resetDone = (wasOn: boolean, sessionsEnded: number) => () =>
  HttpResponse.json({ data: { wasOn, sessionsEnded } });
const refused = (status: number, code: string, message: string) => () =>
  HttpResponse.json(
    { error: { code, message, details: null, traceId: "trace-reset-7" } },
    { status },
  );

function renderTab() {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={createQueryClient()}>
        <UsersTab />
        <Toaster />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

async function rowOf(name: string): Promise<HTMLElement> {
  const cell = await screen.findByText(name);
  const row = cell.closest("tr");
  if (!(row instanceof HTMLElement)) throw new Error(`No row for ${name}`);
  return row;
}
const resetButtonIn = (row: HTMLElement) =>
  within(row).queryByRole("button", { name: /^Reset two-step/ });

async function openReset(name: string) {
  await userEvent.click(
    await screen.findByRole("button", { name: `Reset two-step for ${name}` }),
  );
  return screen.findByRole("dialog");
}

describe("Reset two-step on the users tab (#388)", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces(["governance", "components"]);
  });
  beforeEach(() => {
    useToastStore.setState({ items: [] });
    useSessionStore.getState().setSession(admin);
  });

  it("offers Reset two-step on another person's row when they have it on and the server allows it", async () => {
    serveUsers(true);
    renderTab();
    expect(resetButtonIn(await rowOf("Synthetic On"))).toBeVisible();
  });

  it("offers nothing on a row whose person has two-step off", async () => {
    serveUsers(true);
    renderTab();
    expect(resetButtonIn(await rowOf("Synthetic Off"))).toBeNull();
  });

  it("offers nothing on your own row, although your two-step is on", async () => {
    serveUsers(true);
    renderTab();
    expect(resetButtonIn(await rowOf(admin.user.displayName))).toBeNull();
  });

  it("offers nothing, and no note, to a reader who cannot manage users", async () => {
    useSessionStore.getState().setSession({
      ...admin,
      permissions: admin.permissions.filter((p) => p !== "users.manage"),
    });
    // The server sends such a reader null, never who has two-step on.
    serveUsers(false, [me, person(ON_ID, "Synthetic On", null)]);
    renderTab();
    expect(resetButtonIn(await rowOf("Synthetic On"))).toBeNull();
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("hides every Reset two-step and says why once, when the server says reset is unavailable", async () => {
    serveUsers(false);
    renderTab();
    expect(resetButtonIn(await rowOf("Synthetic On"))).toBeNull();
    expect(screen.getAllByText(NOTE)).toHaveLength(1);
  });

  it("shows no note while reset is available", async () => {
    serveUsers(true);
    renderTab();
    await rowOf("Synthetic On");
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("says what a reset does before it, and Cancel sends nothing", async () => {
    serveUsers(true);
    const calls = serveReset(resetDone(true, 2));
    renderTab();
    const dialog = await openReset("Synthetic On");
    expect(dialog).toHaveTextContent(
      "Synthetic On will sign in with their password alone until they turn two-step on again.",
    );
    expect(dialog).toHaveTextContent("Every session of theirs ends now.");
    // Focus starts on Cancel, so Enter never resets by habit.
    expect(
      within(dialog).getByRole("button", { name: "Cancel" }),
    ).toHaveFocus();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel" }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(calls).toEqual([]);
  });

  it("resets that person once, says how many sessions ended, and reads the list again", async () => {
    serveUsers(true);
    const calls = serveReset(() => {
      // From the reset on, the server says two-step is off for that person.
      serveUsers(true, [me, person(ON_ID, "Synthetic On", false)]);
      return resetDone(true, 2)();
    });
    renderTab();
    const dialog = await openReset("Synthetic On");
    const confirm = within(dialog).getByRole("button", {
      name: "Hold to reset two-step",
    });
    // A double-click is one press, and one press resets nothing.
    await userEvent.dblClick(confirm);
    expect(calls).toEqual([]);
    pressOnce(confirm);
    await waitFor(() => {
      expect(useToastStore.getState().items.at(-1)).toMatchObject({
        kind: "done",
        message: "Two-step reset for Synthetic On. 2 sessions ended.",
      });
    });
    expect(calls).toEqual([ON_ID]);
    // The list is read again, and the row follows the server.
    await waitFor(async () => {
      expect(resetButtonIn(await rowOf("Synthetic On"))).toBeNull();
    });
  });

  it("shows the ring until it is done, and sends one reset however often it is pressed", async () => {
    serveUsers(true);
    const answer = held();
    const calls = serveReset(async () => {
      await answer.promise;
      return resetDone(true, 2)();
    });
    renderTab();
    const dialog = await openReset("Synthetic On");
    const confirm = within(dialog).getByRole("button", {
      name: "Hold to reset two-step",
    });
    const seen = watchProgress(confirm);
    // Every press comes before the page has drawn that the first two did it.
    act(() => {
      pressTwice(confirm);
      pressTwice(confirm);
    });
    await waitFor(() => {
      expect(seen).toEqual(["at rest", "working"]);
    });
    answer.release();
    await waitFor(() => {
      expect(seen).toEqual(["at rest", "working", "gone"]);
    });
    expect(calls).toEqual([ON_ID]);
  });

  it("says nothing changed when two-step was already off", async () => {
    serveUsers(true);
    serveReset(resetDone(false, 0));
    renderTab();
    const dialog = await openReset("Synthetic On");
    pressTwice(
      within(dialog).getByRole("button", { name: "Hold to reset two-step" }),
    );
    await waitFor(() => {
      expect(useToastStore.getState().items.at(-1)).toMatchObject({
        message: "Synthetic On had no two-step on, so nothing changed.",
      });
    });
  });

  it("says why the server refused, with its trace ID", async () => {
    serveUsers(true);
    serveReset(
      refused(
        409,
        "CONFLICT",
        "Resetting another person's two-step verification is switched off in production until that person is told about it.",
      ),
    );
    renderTab();
    const dialog = await openReset("Synthetic On");
    pressTwice(
      within(dialog).getByRole("button", { name: "Hold to reset two-step" }),
    );
    await waitFor(() => {
      expect(useToastStore.getState().items.at(-1)).toMatchObject({
        kind: "error",
        message: "Two-step was not reset",
        description:
          "Resetting another person's two-step verification is switched off in production until that person is told about it. Trace ID: trace-reset-7",
      });
    });
  });

  it("shows an access refusal above the table, with its trace ID", async () => {
    serveUsers(true);
    serveReset(refused(403, "FORBIDDEN", "You do not have access to this."));
    renderTab();
    const dialog = await openReset("Synthetic On");
    pressTwice(
      within(dialog).getByRole("button", { name: "Hold to reset two-step" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("trace-reset-7");
  });

  it("has no axe violations with the button, the note, or the dialog open", async () => {
    serveUsers(true);
    const first = renderTab();
    await rowOf("Synthetic On");
    expect(await axeViolations(first.container)).toEqual([]);
    await openReset("Synthetic On");
    expect(await axeViolations(document.body)).toEqual([]);
    first.unmount();

    serveUsers(false);
    const second = renderTab();
    await screen.findByText(NOTE);
    expect(await axeViolations(second.container)).toEqual([]);
  });
});
