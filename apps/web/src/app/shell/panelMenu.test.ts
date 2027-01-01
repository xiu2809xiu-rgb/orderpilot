import { ROLES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { menuFor } from "@/features/nav";
import { sessionFor } from "@/test/fixtures";
import {
  GROUP_IDS,
  currentGroup,
  currentRow,
  isRowCurrent,
  panelMenu,
} from "./panelMenu";

const ORDERS_ENTRY_ID = "orders.orders";

const at = (pathname: string, search = "") => ({ pathname, search });

describe.each(ROLES)("the panel menu of %s", (role) => {
  const session = sessionFor(role);
  const real = menuFor(session).map((entry) => entry.id);
  const groups = panelMenu(session);
  const rows = groups.flatMap((group) => group.rows);

  it("keeps every entry the role has, once", () => {
    const covered = rows.flatMap((row) => row.covers.map((entry) => entry.id));
    expect([...covered].sort()).toEqual([...real].sort());
    expect(new Set(covered).size).toBe(covered.length);
  });

  it("gives every row exactly the one entry it opens", () => {
    for (const row of rows) {
      expect(row.covers.map((entry) => entry.id)).toEqual([row.entry.id]);
    }
  });

  it("uses only the four groups, in order, and none of them empty", () => {
    const ids = groups.map((group) => group.id);
    expect(ids).toEqual(GROUP_IDS.filter((id) => ids.includes(id)));
    for (const group of groups) expect(group.rows.length).toBeGreaterThan(0);
  });

  it("puts Home first, and gives every row a real address", () => {
    expect(groups[0]?.id).toBe("work");
    expect(groups[0]?.rows[0]?.entry.id).toBe("home");
    for (const row of rows) expect(row.entry.to, row.entry.id).toMatch(/^\//);
  });
});

describe("the panel menu in detail", () => {
  it("groups Support's menu by what people are doing", () => {
    const groups = panelMenu(sessionFor("SUPPORT"));
    expect(
      groups.map((group) => [group.id, group.rows.map((row) => row.entry.id)]),
    ).toEqual([
      [
        "work",
        [
          "home",
          "workflows.myTasks",
          ORDERS_ENTRY_ID,
          "sprs.sprs",
          "documents.documents",
          "exceptions.exceptions",
        ],
      ],
      [
        "stock",
        ["master-data.customers", "master-data.vendors", "master-data.items"],
      ],
    ]);
  });

  it("puts the KPIs of the management approver under insights", () => {
    const insights = panelMenu(sessionFor("APPROVER")).find(
      (group) => group.id === "insights",
    );
    expect(insights?.rows.map((row) => row.entry.id)).toEqual([
      "insights.kpis",
    ]);
  });

  it("keeps Orders current on an order and a new order", () => {
    const groups = panelMenu(sessionFor("SUPPORT"));
    const orders = groups
      .flatMap((group) => group.rows)
      .find((row) => row.entry.id === ORDERS_ENTRY_ID);
    if (!orders) throw new Error("Support has no Orders row");
    for (const pathname of ["/orders", "/orders/new", "/orders/SO-0001"]) {
      expect(isRowCurrent(orders, at(pathname)), pathname).toBe(true);
    }
    expect(isRowCurrent(orders, at("/"))).toBe(false);
    expect(isRowCurrent(orders, at("/exceptions"))).toBe(false);
  });

  it("keeps SPRs current on the whole list and on one SPR, though the approver's entry opens those that wait", () => {
    const groups = panelMenu(sessionFor("APPROVER"));
    for (const [pathname, search] of [
      ["/sprs", "?state=with-approvers"],
      ["/sprs", ""],
      ["/sprs", "?state=ordered&page=2"],
      ["/sprs/SPR-20261220-9001", ""],
    ] as const) {
      expect(
        currentRow(groups, at(pathname, search))?.entry.id,
        pathname + search,
      ).toBe("sprs.sprs");
    }
  });

  it("names the group of the page a person is on, and none for a page outside the menu", () => {
    const groups = panelMenu(sessionFor("APPROVER"));
    expect(currentGroup(groups, at("/"))).toBe("work");
    expect(currentGroup(groups, at("/orders/SO-0001"))).toBe("work");
    expect(currentGroup(groups, at("/insights"))).toBe("insights");
    expect(currentGroup(groups, at("/settings"))).toBeUndefined();
    expect(currentGroup(groups, at("/nowhere"))).toBeUndefined();
  });

  it("keeps a tab with no entry of its own in its page's group, on the row of the default tab", () => {
    const groups = panelMenu(sessionFor("SYSTEM_ADMIN"));
    for (const tab of ["masking", "ai", "refusals"]) {
      const where = at("/governance", `?tab=${tab}`);
      expect(currentGroup(groups, where), tab).toBe("control");
      expect(currentRow(groups, where)?.entry.id, tab).toBe("governance.roles");
    }
    // A tab that has its own entry keeps its own row.
    expect(currentRow(groups, at("/governance", "?tab=users"))?.entry.id).toBe(
      "governance.users",
    );
  });
});
