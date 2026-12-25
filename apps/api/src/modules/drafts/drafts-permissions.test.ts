import {
  DEFAULT_ROLE_PERMISSIONS,
  LOCKED_CELLS,
  ROLES,
  type Permission,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { OrderMasking } from "../orders/domain/order-masking.js";

const holders = (permission: Permission) =>
  ROLES.filter((role) => DEFAULT_ROLE_PERMISSIONS[role].includes(permission));

// A person's text can hold a price, and a body cannot be masked field by field.
// So a role may read a draft only if it may see prices. The check runs on the
// default matrix, so a later change that breaks it fails here (ADR 0104).
describe("who holds the draft permissions by default", () => {
  it("lets only roles that may see prices read a draft", () => {
    const masking = new OrderMasking();
    const readers = holders("drafts.read");
    expect(readers.length).toBeGreaterThan(0);
    for (const role of readers) {
      expect(masking.canSeeAmount(role), role).toBe(true);
    }
  });

  it("gives drafts.edit only to roles that also read, and never to the system admin", () => {
    for (const role of holders("drafts.edit")) {
      expect(DEFAULT_ROLE_PERMISSIONS[role], role).toContain("drafts.read");
    }
    expect(holders("drafts.edit")).not.toContain("SYSTEM_ADMIN");
    expect(LOCKED_CELLS).toContainEqual(
      expect.objectContaining({
        role: "SYSTEM_ADMIN",
        permission: "drafts.edit",
        kind: "never",
      }),
    );
  });

  it("is Support's alone for now", () => {
    expect(holders("drafts.read")).toEqual(["SUPPORT"]);
    expect(holders("drafts.edit")).toEqual(["SUPPORT"]);
    expect(holders("drafts.send")).toEqual(["SUPPORT"]);
  });

  it("gives drafts.send only to roles that also read and edit, and never to the system admin", () => {
    for (const role of holders("drafts.send")) {
      expect(DEFAULT_ROLE_PERMISSIONS[role], role).toContain("drafts.read");
      expect(DEFAULT_ROLE_PERMISSIONS[role], role).toContain("drafts.edit");
    }
    expect(holders("drafts.send")).not.toContain("SYSTEM_ADMIN");
    expect(LOCKED_CELLS).toContainEqual(
      expect.objectContaining({
        role: "SYSTEM_ADMIN",
        permission: "drafts.send",
        kind: "never",
      }),
    );
  });
});
