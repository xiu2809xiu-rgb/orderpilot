import { DEFAULT_ROLE_PERMISSIONS, ROLES, type Role } from "@orderpilot/shared";
import { act, screen } from "@testing-library/react";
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
import { sessionFor } from "@/test/fixtures";
import {
  OVERDUE_ORDER,
  REFUSED_EVENT,
  RULES,
  leadSays,
  loadHomeNamespaces,
  makeTask,
  renderHome,
  serveHome,
} from "./homeTestKit";

/**
 * Home has one filled button for each role, and it is the one that role comes
 * for. In a demo session Support's is Upload a PO, because the AI reading the
 * PO is the product's pitch; New order stands beside it, smaller and lighter.
 * Outside one there is no upload button (ADR 0054, decision 6) and Support's
 * New order is the filled one. For every other role it is the button of what
 * stands first and large on the page.
 */
beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The filled buttons on the page: a filled one carries the primary background. */
const filled = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="button"]')]
    .filter((button) => button.classList.contains("bg-primary"))
    .map((button) => button.textContent);

async function open(role: Role, demo = true) {
  // A development build shows the demo parts too, so it is switched off here.
  if (!demo) vi.stubEnv("DEV", false);
  serveHome({
    tasks: [makeTask({ assigneeRole: role, orderNo: "SO-0100" })],
    overdue: [OVERDUE_ORDER],
    refused: [REFUSED_EVENT],
    rules: RULES,
  });
  renderHome(role);
  if (!demo) {
    act(() => {
      useSessionStore.setState({
        session: { ...sessionFor(role), demo: false },
      });
    });
  }
  // The large thing of the page is there, with its button.
  await screen.findByText(
    leadSays(
      /^(Pack the order for|SO-0045 is|Hafiz Rahman was refused|Every service)/,
    ),
  );
}

/** What stands first and large for each role, and the words of its button. */
const FIRST: Record<Role, string | null> = {
  SUPPORT: "Upload a PO",
  PRODUCT_MANAGER: "Mark as packed",
  APPROVER: "Mark as packed",
  WAREHOUSE: "Mark as packed",
  FINANCE: "Mark as packed",
  LOGISTICS: "Mark as packed",
  MANAGEMENT: "Open order",
  AUDITOR: "Open",
  // Its large thing is an answer, and checking again is not what the role came for.
  SYSTEM_ADMIN: null,
};

describe("the buttons of Home", () => {
  it.each(ROLES)("fills one button, the one %s comes for", async (role) => {
    await open(role);
    const want = FIRST[role];
    const found = filled();
    expect(found).toHaveLength(want === null ? 0 : 1);
    if (want !== null) expect(found[0]).toContain(want);
  });

  it("gives Support a large Upload a PO with a smaller, lighter New order beside it, and no words to explain them", async () => {
    await open("SUPPORT");
    const upload = screen.getByRole("link", { name: "Upload a PO" });
    const create = screen.getByRole("link", { name: "New order" });
    expect(upload).toHaveAttribute("href", "/upload");
    expect(create).toHaveAttribute("href", "/orders/new");
    expect(upload).toHaveAttribute("data-size", "lg");
    expect(create).toHaveAttribute("data-size", "default");
    expect(create).toHaveAttribute("data-variant", "outline");
    expect(upload.nextElementSibling).toBe(create);
    expect(upload.parentElement?.textContent).toBe("Upload a PONew order");
  });

  it("outside a demo session gives Support a filled New order and no upload button", async () => {
    await open("SUPPORT", false);
    expect(screen.queryByRole("link", { name: "Upload a PO" })).toBeNull();
    expect(filled()).toEqual(["New order"]);
  });

  // Area 4 may give a role any set of permissions (the matrix is its own page).
  it("leaves Upload a PO to a role that may upload and may not create an order by hand", async () => {
    serveHome({ tasks: [] });
    renderHome("SUPPORT", {
      permissions: ["documents.upload", "orders.read", "tasks.complete"],
    });
    expect(
      await screen.findByRole("link", { name: "Upload a PO" }),
    ).toHaveAttribute("href", "/upload");
    expect(screen.queryByRole("link", { name: "New order" })).toBeNull();
  });

  it.each([true, false])(
    "gives the Product manager a lighter New order (demo session: %s)",
    async (demo) => {
      await open("PRODUCT_MANAGER", demo);
      expect(screen.getByRole("link", { name: "New order" })).toHaveAttribute(
        "data-variant",
        "outline",
      );
      expect(screen.queryByRole("link", { name: "Upload a PO" })).toBeNull();
    },
  );

  it.each(ROLES)(
    "offers New order to %s only when the role may create orders",
    async (role) => {
      await open(role);
      expect(screen.queryAllByRole("link", { name: "New order" })).toHaveLength(
        DEFAULT_ROLE_PERMISSIONS[role].includes("orders.create") ? 1 : 0,
      );
    },
  );
});
