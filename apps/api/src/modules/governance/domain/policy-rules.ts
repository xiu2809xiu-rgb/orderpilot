import {
  NEVER_FOR_SYSTEM_ADMIN,
  isNeverInADemoSession,
} from "@orderpilot/shared";
import type { PolicyContext, PolicyRule } from "./authorisation-policy.js";

/**
 * The system admin configures the platform and never approves, posts or pays.
 * The matrix edit path refuses those cells, but a row put in the table by any
 * other route (a reseed, a script) must change nothing, so it is checked here
 * too, at decision time.
 */
export class SystemAdminRule implements PolicyRule {
  readonly name = "system-admin";

  refusal({ actor, permission }: PolicyContext): string | null {
    const never: readonly string[] = NEVER_FOR_SYSTEM_ADMIN;
    return actor.role === "SYSTEM_ADMIN" && never.includes(permission)
      ? "the system admin never holds this permission"
      : null;
  }
}

/** The role must hold the permission in the role-permission matrix. */
export class PermissionRule implements PolicyRule {
  readonly name = "permission";

  refusal({ roleHoldsPermission }: PolicyContext): string | null {
    return roleHoldsPermission ? null : "the role does not hold the permission";
  }
}

/**
 * Anybody may take a demo sign-in, so it never changes what the roles may do,
 * whatever its role holds (#730, ADR 0125). A request that does not say how
 * its person came in is refused as well.
 */
export class DemoSessionRule implements PolicyRule {
  readonly name = "demo-session";

  refusal({ permission, demoSession }: PolicyContext): string | null {
    return isNeverInADemoSession(permission) && demoSession !== false
      ? "a demo sign-in never holds this permission"
      : null;
  }
}
