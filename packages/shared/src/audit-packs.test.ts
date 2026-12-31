import { describe, expect, it } from "vitest";
import { auditPackFileName, auditPackScopeSchema } from "./audit-packs.js";
import { LOCKED_CELLS, NEVER_FOR_SYSTEM_ADMIN } from "./governance/matrix.js";
import { DEFAULT_ROLE_PERMISSIONS } from "./permissions.js";
import { ROLES } from "./roles.js";

const issuesOf = (scope: unknown) =>
  auditPackScopeSchema
    .safeParse(scope)
    .error?.issues.map(({ path, message }) => [path.join("."), message]) ?? [];

describe("what an audit pack is about", () => {
  it.each([
    ["order", "SO-0001"],
    ["order", "SO-20261231-0001"],
    ["customer", "C-0006"],
    ["vendor", "V-0003"],
    ["month", "2026-01"],
    ["month", "2026-12"],
  ])("takes %s %s", (kind, value) => {
    expect(auditPackScopeSchema.parse({ kind, value: ` ${value} ` })).toEqual({
      kind,
      value,
    });
  });

  it.each([
    ["order", "SO 0001", "An order number, such as SO-0001"],
    ["customer", "Kandora Systems", "A customer number, such as C-0001"],
    ["vendor", "V_0003", "A vendor number, such as V-0001"],
    ["month", "2026-13", "A month, such as 2026-12"],
    ["month", "2026-00", "A month, such as 2026-12"],
    ["month", "2026-1", "A month, such as 2026-12"],
    ["month", "1926-12", "A month, such as 2026-12"],
    ["month", "2026-12-01", "A month, such as 2026-12"],
  ])("refuses %s %s, and says the form", (kind, value, message) => {
    expect(issuesOf({ kind, value })).toEqual([["value", message]]);
  });

  it("refuses a scope it does not know, and an empty one", () => {
    expect(issuesOf({ kind: "year", value: "2026" })[0]?.[0]).toBe("kind");
    expect(issuesOf({ kind: "order", value: "  " })[0]?.[0]).toBe("value");
    expect(issuesOf({ value: "SO-0001" })[0]?.[0]).toBe("kind");
    expect(issuesOf({ kind: "order" })[0]?.[0]).toBe("value");
  });
});

it.each([
  ["month", "2026-12", "audit-pack-2026-12.zip"],
  ["order", "SO-20261231-0001", "audit-pack-SO-20261231-0001.zip"],
] as const)(
  "the pack of a %s is saved under its value",
  (kind, value, name) => {
    expect(auditPackFileName({ kind, value })).toBe(name);
  },
);

describe("who may build an audit pack", () => {
  it("is Support and Finance in a fresh database, and nobody else", () => {
    const holders = ROLES.filter((role) =>
      DEFAULT_ROLE_PERMISSIONS[role].includes("auditPacks.build"),
    );
    expect(holders).toEqual(["SUPPORT", "FINANCE"]);
  });

  it("is never the system admin, whatever the matrix is changed to", () => {
    expect(NEVER_FOR_SYSTEM_ADMIN).toContain("auditPacks.build");
    expect(LOCKED_CELLS).toContainEqual(
      expect.objectContaining({
        role: "SYSTEM_ADMIN",
        permission: "auditPacks.build",
        kind: "never",
      }),
    );
  });
});
