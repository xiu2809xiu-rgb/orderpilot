import {
  DEFAULT_DATA_SCOPES,
  LOCKED_CELLS,
  PERMISSIONS,
  ROLES,
  type Permission,
  type Role,
} from "@orderpilot/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { HttpResponse, http } from "msw";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createQueryClient } from "@/lib/query";
import { choose } from "@/test/choose";
import { errorBody, passwordSessionFor } from "@/test/fixtures";
import { held } from "@/test/held";
import { pressTwice } from "@/test/pressTwice";
import { server } from "@/test/server";
import { watchProgress } from "@/test/watchProgress";
import { useSessionStore } from "@/stores/session";
import { CopyRoleDialog } from "./CopyRoleDialog";
import GovernancePage from "./GovernancePage";

// A small matrix with sets known by heart, so each count below is written out:
// Finance holds four, Logistics two, and they share one.
const HOLDS: Partial<Record<Role, Permission[]>> = {
  SYSTEM_ADMIN: ["users.read", "users.manage", "roles.read", "roles.manage"],
  FINANCE: ["orders.read", "tracker.read", "audit.read", "exceptions.read"],
  LOGISTICS: ["orders.read", "documents.read"],
};
const matrix = {
  permissions: [...PERMISSIONS],
  roles: ROLES.map((role) => ({
    role,
    permissions: HOLDS[role] ?? [],
    dataScope: DEFAULT_DATA_SCOPES[role],
  })),
  locked: [...LOCKED_CELLS],
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/governance"]}>
      <QueryClientProvider client={createQueryClient()}>
        <GovernancePage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

async function openCopy() {
  await userEvent.click(
    await screen.findByRole("button", { name: "Copy a role" }),
  );
  return screen.findByRole("dialog");
}

/** Finance's rights for Logistics, as far as the last question. */
async function askToCopy() {
  const dialog = within(await openCopy());
  await choose(userEvent, dialog.getByLabelText("Copy from"), "Finance");
  await choose(userEvent, dialog.getByLabelText("Copy to"), "Logistics");
  await userEvent.click(dialog.getByRole("button", { name: "Copy" }));
  return screen.findByRole("button", { name: "Hold to copy and replace" });
}

describe("copying a role (#276)", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces("governance");
  });
  beforeEach(() => {
    useSessionStore.getState().setSession(passwordSessionFor("SYSTEM_ADMIN"));
    server.use(
      http.get("*/api/v1/governance/matrix", () =>
        HttpResponse.json({ data: matrix }),
      ),
    );
  });

  it("opens with no roles chosen, so one click cannot overwrite a role", async () => {
    renderPage();
    const dialog = await openCopy();
    for (const field of ["Copy from", "Copy to"]) {
      expect(within(dialog).getByLabelText(field)).toHaveTextContent(
        /^Choose a role$/,
      );
    }
    expect(within(dialog).getByRole("button", { name: "Copy" })).toBeDisabled();

    // One role chosen is still not enough.
    await choose(
      userEvent,
      within(dialog).getByLabelText("Copy from"),
      "Finance",
    );
    expect(within(dialog).getByRole("button", { name: "Copy" })).toBeDisabled();
  });

  it("says how many permissions the target gains and loses, before and at the confirmation", async () => {
    renderPage();
    const dialog = await openCopy();
    await choose(
      userEvent,
      within(dialog).getByLabelText("Copy from"),
      "Finance",
    );
    await choose(
      userEvent,
      within(dialog).getByLabelText("Copy to"),
      "Logistics",
    );
    const change = "Logistics gains 3 permissions and loses 1 permission.";
    expect(dialog).toHaveTextContent(change);
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy" }));
    await waitFor(() => {
      expect(screen.getByRole("dialog")).toHaveTextContent(change);
    });
  });

  it("shows the ring while the copy is sent, sends it once, and closes when it is done", async () => {
    const answer = held();
    const sent: unknown[] = [];
    server.use(
      http.post("*/api/v1/governance/matrix/copy", async ({ request }) => {
        sent.push(await request.json());
        await answer.promise;
        return HttpResponse.json({ data: matrix });
      }),
    );
    renderPage();
    const confirm = await askToCopy();
    const states = watchProgress(confirm);
    pressTwice(confirm);
    await waitFor(() => {
      expect(confirm).toHaveAttribute("data-progress", "working");
    });
    pressTwice(confirm);
    answer.release();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(states).toEqual(["at rest", "working", "gone"]);
    expect(sent).toEqual([{ fromRole: "FINANCE", toRole: "LOGISTICS" }]);
  });

  it("shows nothing of a copy that failed when it is opened again", async () => {
    server.use(
      http.post("*/api/v1/governance/matrix/copy", () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-copy-1"), {
          status: 500,
        }),
      ),
    );
    renderPage();
    pressTwice(await askToCopy());
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    const again = await askToCopy();
    expect(again).toBeEnabled();
    expect(again).not.toHaveAttribute("data-progress");
  });

  it("waits while a switch of the matrix is being stored, with no ring of its own", async () => {
    const dialog = (busy: boolean) => (
      <CopyRoleDialog
        roles={matrix.roles}
        busy={busy}
        onCopy={() => Promise.resolve()}
      />
    );
    const view = render(dialog(false));
    const confirm = await askToCopy();
    view.rerender(dialog(true));
    expect(confirm).toBeDisabled();
    expect(confirm).not.toHaveAttribute("data-progress");
    view.rerender(dialog(false));
    expect(confirm).toBeEnabled();
  });

  it("says when a copy would widen a role by only what it gains", async () => {
    renderPage();
    const dialog = await openCopy();
    await choose(
      userEvent,
      within(dialog).getByLabelText("Copy from"),
      "System admin",
    );
    await choose(
      userEvent,
      within(dialog).getByLabelText("Copy to"),
      "Warehouse",
    );
    expect(dialog).toHaveTextContent("Warehouse gains 4 permissions.");
  });
});
