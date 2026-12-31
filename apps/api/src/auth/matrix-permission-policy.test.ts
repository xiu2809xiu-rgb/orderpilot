import type { Permission, Role } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { AuthUser } from "./auth-context.js";
import { MatrixPermissionPolicy } from "./matrix-permission-policy.js";
import type { RolePermissionRepository } from "./role-permission.repository.js";

/** A table that holds every pair, as if a row came in by another route. */
const everything = {
  has: () => Promise.resolve(true),
} as unknown as RolePermissionRepository;

/** A table that holds no pair at all. */
const nothing = {
  has: () => Promise.resolve(false),
} as unknown as RolePermissionRepository;

/** By a person who signed in with their password, unless it says otherwise. */
const ask = (
  role: Role,
  permission: Permission,
  how: { demo?: boolean } = { demo: false },
  table = everything,
) =>
  new MatrixPermissionPolicy(table).decide({
    user: { role } as AuthUser,
    permission,
    method: "POST",
    path: "/",
    params: {},
    ...how,
  });

describe("matrix permission policy", () => {
  it("denies the system admin the three money cells even if the table holds them", async () => {
    for (const permission of [
      "approvals.decide",
      "payments.confirm",
      "payments.post",
    ] as const) {
      const decision = await ask("SYSTEM_ADMIN", permission);
      expect(decision.allowed, permission).toBe(false);
      expect(decision.reason).toBeTruthy();
    }
  });

  it("denies a demo sign-in the change of the roles, and whoever does not say", async () => {
    for (const how of [{ demo: true }, {}]) {
      expect(await ask("SYSTEM_ADMIN", "roles.manage", how)).toEqual({
        allowed: false,
        reason: "a demo sign-in never holds this permission",
      });
    }
    const other = await ask("SYSTEM_ADMIN", "users.manage", { demo: true });
    expect(other.allowed).toBe(true);
  });

  it("says that the role does not hold it before it looks at the way of signing in", async () => {
    for (const how of [{ demo: true }, { demo: false }]) {
      expect(await ask("APPROVER", "roles.manage", how, nothing)).toEqual({
        allowed: false,
        reason: "the role does not hold the permission",
      });
    }
  });

  it("follows the table for every other pair", async () => {
    expect((await ask("SYSTEM_ADMIN", "roles.manage")).allowed).toBe(true);
    expect((await ask("FINANCE", "payments.post")).allowed).toBe(true);
  });
});
