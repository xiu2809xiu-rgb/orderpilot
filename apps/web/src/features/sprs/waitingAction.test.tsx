import { ROLES, type Role } from "@orderpilot/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CommandPalette } from "@/app/shell/CommandPalette";
import { allFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { actionsFor } from "@/lib/actions";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";

const READERS: readonly Role[] = [
  "PRODUCT_MANAGER",
  "APPROVER",
  "SUPPORT",
  "MANAGEMENT",
  "AUDITOR",
];
const WORDS = "SPRs waiting for approval";

beforeAll(async () => {
  // The registry imports every feature, and each registers what it offers.
  expect(allFeatures.length).toBeGreaterThan(0);
  await i18n.loadNamespaces(["common", "sprs"]);
});

afterEach(() => {
  useSessionStore.setState({ status: "booting", session: null });
});

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

describe("the way to the SPRs that wait, from Ctrl+K", () => {
  it.each(ROLES)("is offered to %s if they may read SPRs", (role) => {
    const ids = actionsFor(sessionFor(role)).map((action) => action.id);
    expect(ids.includes("sprs.waiting")).toBe(READERS.includes(role));
  });

  it.each(["requisition", "purchase", "approve"])(
    "is found by the word %s, and opens the list with those alone",
    async (word) => {
      useSessionStore.getState().setSession(sessionFor("MANAGEMENT"));
      render(
        <MemoryRouter>
          <CommandPalette open onOpenChange={() => undefined} />
          <Where />
        </MemoryRouter>,
      );
      await userEvent.type(await screen.findByRole("combobox"), word);
      await userEvent.click(await screen.findByText(WORDS));
      expect(screen.getByTestId("where")).toHaveTextContent(
        /^\/sprs\?state=with-approvers$/,
      );
    },
  );
});
