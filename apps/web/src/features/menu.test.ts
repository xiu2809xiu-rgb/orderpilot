import { ROLES, type Role } from "@orderpilot/shared";
import { Inbox } from "lucide-react";
import { lazy } from "react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { defineFeature, MODULES, type MenuCount } from "./define";
import {
  featuresFor,
  groupedMenu,
  HOME_ENTRY,
  isEntryActive,
  menuFor,
} from "./nav";
import { allFeatures } from "./registry";

/** A label as a person reads it. */
const en = (key: string) => i18n.t(key);

beforeAll(async () => {
  await i18n.loadNamespaces([
    "common",
    ...allFeatures.map((feature) => feature.namespace),
  ]);
});

const MASTER_DATA = ["Customers", "Vendors", "Items"];
const INBOX = ["Home", "My tasks"];

// What the default matrix gives each role. Warehouse and Finance are empty on
// purpose: no screen exists in them yet, and an empty module is not shown.
// Warehouse has a short menu for that reason, not by mistake. Orders is the one
// Sales screen, and every role that may read orders gets it. The SPRs are the
// one Purchasing screen, for the five roles that may read an SPR.
const EXPECTED: Record<Role, Record<string, readonly string[]>> = {
  SYSTEM_ADMIN: {
    home: ["Home"],
    system: ["Users", "Roles", "Audit log", "Monitoring", "Connectors"],
  },
  PRODUCT_MANAGER: {
    home: INBOX,
    sales: ["Orders"],
    purchasing: ["SPRs"],
    masterData: MASTER_DATA,
    reports: ["KPIs"],
  },
  // ADR 0058 step 4: the approver reads what Management reads, so its menu
  // gains Exceptions, KPIs and Monitoring.
  APPROVER: {
    home: INBOX,
    sales: ["Orders"],
    purchasing: ["SPRs"],
    masterData: MASTER_DATA,
    reports: ["Exceptions", "KPIs"],
    system: ["Monitoring"],
  },
  SUPPORT: {
    home: INBOX,
    sales: ["Orders"],
    purchasing: ["SPRs"],
    documents: ["Documents"],
    masterData: MASTER_DATA,
    reports: ["Exceptions"],
  },
  WAREHOUSE: {
    home: INBOX,
    sales: ["Orders"],
    masterData: MASTER_DATA,
    reports: ["Exceptions"],
  },
  FINANCE: {
    home: INBOX,
    sales: ["Orders"],
    masterData: MASTER_DATA,
    reports: ["Exceptions"],
  },
  LOGISTICS: {
    home: INBOX,
    sales: ["Orders"],
    masterData: MASTER_DATA,
    reports: ["Exceptions"],
  },
  MANAGEMENT: {
    home: ["Home"],
    sales: ["Orders"],
    purchasing: ["SPRs"],
    masterData: MASTER_DATA,
    reports: ["Exceptions", "KPIs"],
    system: ["Monitoring"],
  },
  AUDITOR: {
    home: ["Home"],
    sales: ["Orders"],
    purchasing: ["SPRs"],
    masterData: MASTER_DATA,
    reports: ["Exceptions", "KPIs"],
    system: ["Roles", "Audit log", "Monitoring"],
  },
};

function labelsOf(role: Role) {
  return Object.fromEntries(
    groupedMenu(menuFor(sessionFor(role))).map((group) => [
      group.module,
      group.entries.map((entry) => en(entry.label)),
    ]),
  );
}

describe("menus by role", () => {
  it.each(ROLES)("%s gets its modules and entries, in order", (role) => {
    expect(labelsOf(role)).toEqual(EXPECTED[role]);
  });

  it("shows only the areas a role's permissions open", () => {
    const admin = featuresFor(sessionFor("SYSTEM_ADMIN")).map((f) => f.id);
    expect(admin).toContain("governance");
    expect(admin).toContain("audit");
    expect(admin).not.toContain("master-data");

    const warehouse = featuresFor(sessionFor("WAREHOUSE")).map((f) => f.id);
    expect(warehouse).toContain("exceptions");
    expect(warehouse).not.toContain("governance");
    expect(warehouse).not.toContain("audit");
  });

  it("shows nothing without a session", () => {
    expect(featuresFor(null)).toEqual([]);
    expect(menuFor(null)).toEqual([]);
  });

  it("drops a module with no entry for the role and keeps the order", () => {
    const modules = groupedMenu(menuFor(sessionFor("SYSTEM_ADMIN"))).map(
      (group) => group.module,
    );
    expect(modules).toEqual(["home", "system"]);
    expect(MODULES).toEqual([
      "home",
      "sales",
      "purchasing",
      "warehouse",
      "finance",
      "documents",
      "masterData",
      "reports",
      "system",
    ]);
  });

  it("gives only the roles with an inbox a My tasks entry", () => {
    const withInbox = ROLES.filter((role) =>
      menuFor(sessionFor(role)).some((e) => e.id === "workflows.myTasks"),
    );
    expect(withInbox).toEqual([
      "PRODUCT_MANAGER",
      "APPROVER",
      "SUPPORT",
      "WAREHOUSE",
      "FINANCE",
      "LOGISTICS",
    ]);
  });

  it("shows whoever may read an SPR all of them, and the approver those that wait", () => {
    const entries = ROLES.flatMap((role) => {
      const entry = menuFor(sessionFor(role)).find((e) => e.id === "sprs.sprs");
      return entry ? [[role, entry.to, entry.count !== undefined]] : [];
    });
    expect(entries).toEqual([
      ["PRODUCT_MANAGER", "/sprs", false],
      ["APPROVER", "/sprs?state=with-approvers", true],
      ["SUPPORT", "/sprs", false],
      ["MANAGEMENT", "/sprs", false],
      ["AUDITOR", "/sprs", false],
    ]);
  });

  it("needs the entry's own permission as well as the feature's", () => {
    const session = sessionFor("SYSTEM_ADMIN");
    const withoutUsers = {
      ...session,
      permissions: session.permissions.filter((p) => p !== "users.read"),
    };
    const labels = menuFor(withoutUsers).map((e) => en(e.label));
    expect(labels).toContain("Roles");
    expect(labels).not.toContain("Users");
  });
});

describe("the count of an entry", () => {
  /** A list that every role with orders may read, whose rows wait for somebody. */
  const entryOf = (role: Role, count: MenuCount) => {
    const feature = defineFeature({
      id: "a-list",
      namespace: "common",
      path: "a-list",
      permission: "orders.read",
      menu: [
        {
          id: "a-list.a-list",
          module: "sales",
          label: "common:nav.home",
          to: "/a-list",
          icon: Inbox,
          count,
        },
      ],
      Page: lazy(() => Promise.resolve({ default: () => null })),
    });
    return must(menuFor(sessionFor(role), [feature]).at(-1));
  };
  const waiting = { api: "/a-list?state=waiting", to: "/a-list?state=waiting" };

  it("is everybody's who sees the entry, unless it asks for more", () => {
    const { count, to } = entryOf("WAREHOUSE", { api: "/a-list" });
    expect(count).toEqual({ api: "/a-list" });
    expect(to).toBe("/a-list");
  });

  it("needs every permission it names, not one of them", () => {
    const deciders = {
      ...waiting,
      permissions: ["approvals.decide", "tasks.complete"],
    } as const;
    // Management may decide and has no inbox. Support has an inbox and may not decide.
    const counted = ROLES.filter(
      (role) =>
        sessionFor(role).permissions.includes("orders.read") &&
        entryOf(role, deciders).count !== undefined,
    );
    expect(counted).toEqual(["APPROVER"]);
  });

  it("leads to the rows it counts, and leaves everybody else the whole list", () => {
    const count = { ...waiting, permissions: ["approvals.decide"] } as const;
    expect(entryOf("APPROVER", count).to).toBe("/a-list?state=waiting");
    expect(entryOf("SUPPORT", count).to).toBe("/a-list");
  });
});

describe("menu entries", () => {
  const entries = allFeatures.flatMap((feature) => feature.menu);

  it("have a unique id, a real module and a label that reads", () => {
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    for (const entry of entries) {
      expect(MODULES).toContain(entry.module);
      expect(en(entry.label), entry.id).not.toBe(entry.label);
    }
  });

  it("carry a count only where work waits", () => {
    const counted = entries.filter((e) => e.count).map((e) => e.id);
    expect(counted.sort()).toEqual([
      "exceptions.exceptions",
      "sprs.sprs",
      "workflows.myTasks",
    ]);
  });

  it("count the list they open, with its filters and without the samples", () => {
    const counted = entries.flatMap((entry) =>
      entry.count ? [[entry.count.to ?? entry.to, entry.count.api]] : [],
    );
    expect(Object.fromEntries(counted)).toEqual({
      "/workflows": "/workflows/tasks?source=stored",
      "/exceptions?state=OPEN": "/exceptions?state=OPEN&source=stored",
      "/sprs?state=with-approvers": "/sprs?state=with-approvers&source=stored",
    });
  });

  it("tell two tabs of one page apart", () => {
    const users = entries.find((e) => e.id === "governance.users");
    const roles = entries.find((e) => e.id === "governance.roles");
    if (!users || !roles) throw new Error("governance entries are missing");
    const at = (search: string) => ({ pathname: "/governance", search });
    expect(isEntryActive(users, at("?tab=users"))).toBe(true);
    expect(isEntryActive(roles, at("?tab=users"))).toBe(false);
    // The page opens the roles tab when the address names none.
    expect(isEntryActive(roles, at(""))).toBe(true);
    expect(isEntryActive(users, at(""))).toBe(false);
    expect(
      isEntryActive(users, { pathname: "/audit", search: "?tab=users" }),
    ).toBe(false);
  });

  it("mark Home only on the home page", () => {
    expect(isEntryActive(HOME_ENTRY, { pathname: "/", search: "" })).toBe(true);
    expect(isEntryActive(HOME_ENTRY, { pathname: "/audit", search: "" })).toBe(
      false,
    );
  });
});
