import type { Role } from "@orderpilot/shared";

/** A page the smoke test opens: its path, and the name the test reports. */
export interface SmokePage {
  readonly path: string;
  readonly name: string;
}

const home: SmokePage = { path: "/", name: "Home" };
const workflows: SmokePage = { path: "/workflows", name: "Workflows" };
const orders: SmokePage = { path: "/orders", name: "Orders" };
const newOrder: SmokePage = { path: "/orders/new", name: "New order" };
const sprs: SmokePage = { path: "/sprs", name: "SPRs" };
const reminders: SmokePage = {
  path: "/workflows/reminders",
  name: "Reminders",
};

/**
 * Each role's home page and its main pages, in the order the smoke test
 * opens them with the full page check. This is the one list: a story that
 * makes a page real adds it here. `menu.spec.ts` follows every menu entry and
 * every Ctrl+K place of each role on top, with a lighter check.
 *
 * Pages that are not built (Documents, Mapping, Connectors and the 3D view)
 * have no address: the web app answers them with the not-found page until
 * their story removes their planned flag.
 */
export const SMOKE_PAGES: Readonly<Record<Role, readonly SmokePage[]>> = {
  SYSTEM_ADMIN: [
    home,
    { path: "/governance", name: "Governance" },
    { path: "/settings", name: "Settings" },
  ],
  PRODUCT_MANAGER: [home, workflows, orders, newOrder, sprs],
  APPROVER: [home, workflows, orders, sprs],
  SUPPORT: [home, workflows, orders, newOrder, sprs],
  WAREHOUSE: [home, workflows, orders],
  FINANCE: [
    home,
    workflows,
    { path: "/exceptions", name: "Exceptions" },
    orders,
  ],
  LOGISTICS: [home, workflows, orders],
  // Reminders is opened as Management, which may choose an inbox: its page has every part.
  MANAGEMENT: [
    home,
    { path: "/insights", name: "Insights" },
    orders,
    sprs,
    reminders,
  ],
  AUDITOR: [home, { path: "/audit", name: "Audit" }, orders, sprs],
};
