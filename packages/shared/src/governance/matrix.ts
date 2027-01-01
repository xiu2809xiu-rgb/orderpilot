import { z } from "zod";
import { permissionSchema, type Permission } from "../permissions.js";
import { roleSchema, type Role } from "../roles.js";

/**
 * Which records a role may see, besides which actions it may take. Enforcing
 * it (filtering a list to a Product Manager's brands) is area 4's job; the
 * base stores it and shows it on the matrix.
 *  - all: every record.
 *  - brands: only the brands assigned to the user (if Spectra confirms brand
 *    ownership, Q-17).
 *  - own: only records the user raised.
 */
export const DATA_SCOPES = ["all", "brands", "own"] as const;
export const dataScopeSchema = z.enum(DATA_SCOPES);
export type DataScope = z.infer<typeof dataScopeSchema>;

/** Where a fresh database starts. A role with no stored scope reads as this. */
export const DEFAULT_DATA_SCOPES: Record<Role, DataScope> = {
  SYSTEM_ADMIN: "all",
  PRODUCT_MANAGER: "brands",
  APPROVER: "all",
  SUPPORT: "all",
  WAREHOUSE: "all",
  FINANCE: "all",
  LOGISTICS: "all",
  MANAGEMENT: "all",
  AUDITOR: "all",
};

/**
 * The system admin configures the platform and never does the work itself.
 * Routing an SPR and taking in a document joined the list in #383: an
 * administrator could otherwise give them to its own role alone. Deciding
 * what the AI read from a document joined them in P-18 step 6: confirming a
 * field is work the system admin never does. Writing a customer message
 * joined them in P-87: it is the work of Support, and an administrator could
 * otherwise draft messages to customers under its own role. Sending one
 * joined them in P-87 step 2, for the same reason. Building an audit pack
 * joined them in P-94: it would hand an administrator every paper at once.
 * Raising an SPR joined them in P-60: what Spectra buys is for a product
 * manager to ask.
 */
export const NEVER_FOR_SYSTEM_ADMIN = [
  "approvals.decide",
  "payments.confirm",
  "payments.post",
  "tasks.complete",
  "orders.create",
  "orders.edit",
  "spr.raise",
  "spr.route",
  "documents.upload",
  "documents.review",
  "documents.delete",
  "drafts.edit",
  "drafts.send",
  "auditPacks.build",
] as const satisfies readonly Permission[];

/** Kept on the system admin role, so the matrix can always be edited. */
export const ALWAYS_FOR_SYSTEM_ADMIN = [
  "roles.manage",
] as const satisfies readonly Permission[];

/**
 * What a demo sign-in never does, whatever its role holds (#730, ADR 0125).
 * Anybody may take that sign-in, so what the roles may do is for a person who
 * has proved who they are, and whoever comes next finds the demo as it was.
 */
export const NEVER_IN_A_DEMO_SESSION = [
  "roles.manage",
] as const satisfies readonly Permission[];

export function isNeverInADemoSession(permission: Permission): boolean {
  return (NEVER_IN_A_DEMO_SESSION as readonly Permission[]).includes(
    permission,
  );
}

/** A cell of the matrix that cannot be changed, and why. */
export const lockedCellSchema = z.object({
  role: roleSchema,
  permission: permissionSchema,
  /** never: cannot be granted. always: cannot be revoked. */
  kind: z.enum(["never", "always"]),
  reason: z.string().min(1),
});
export type LockedCell = z.infer<typeof lockedCellSchema>;

export const LOCKED_CELLS: readonly LockedCell[] = [
  ...NEVER_FOR_SYSTEM_ADMIN.map((permission): LockedCell => ({
    role: "SYSTEM_ADMIN",
    permission,
    kind: "never",
    reason:
      "The system admin configures the platform and never does the work itself: approving, paying, raising or routing an SPR, taking in a document, entering an order, writing a customer message or building an audit pack.",
  })),
  ...ALWAYS_FOR_SYSTEM_ADMIN.map((permission): LockedCell => ({
    role: "SYSTEM_ADMIN",
    permission,
    kind: "always",
    reason: "Without it nobody could edit the matrix again.",
  })),
  // #383: a management approver decides approvals, and reads the notices of
  // what the administrator gives its own role. Taking it away would stop every
  // approval and silence the people who are told.
  {
    role: "APPROVER",
    permission: "approvals.decide",
    kind: "always",
    reason:
      "A management approver decides approvals, and is told what the administrator gives its own role.",
  },
];

export const roleAccessSchema = z.object({
  role: roleSchema,
  permissions: z.array(permissionSchema),
  dataScope: dataScopeSchema,
});
export type RoleAccess = z.infer<typeof roleAccessSchema>;

export const matrixSchema = z.object({
  /** Every permission the platform checks, in display order. */
  permissions: z.array(permissionSchema),
  roles: z.array(roleAccessSchema),
  locked: z.array(lockedCellSchema),
});
export type Matrix = z.infer<typeof matrixSchema>;

/** How many roles the matrix holds: the total a home tile shows. */
export const matrixMetaSchema = z.object({ total: z.int().min(0) });

export const matrixPermissionParamsSchema = z.object({
  role: roleSchema,
  permission: permissionSchema,
});
export const matrixRoleParamsSchema = z.object({ role: roleSchema });

export const setPermissionBodySchema = z.object({ granted: z.boolean() });
export const setDataScopeBodySchema = z.object({ dataScope: dataScopeSchema });
export const copyRoleBodySchema = z.object({
  fromRole: roleSchema,
  toRole: roleSchema,
});
export type CopyRoleBody = z.infer<typeof copyRoleBodySchema>;
