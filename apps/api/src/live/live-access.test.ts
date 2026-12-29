import { LIVE_LISTS, type Permission } from "@orderpilot/shared";
import { describe, expect, it, vi } from "vitest";
import type { AuthContext, AuthUser } from "../auth/auth-context.js";
import {
  PermissionPolicy,
  type AccessDecision,
  type AccessRequest,
} from "../auth/permission-policy.js";
import type { RefreshTokenRepository } from "../sessions/refresh-token.repository.js";
import type { UserRepository } from "../users/user.repository.js";
import { LiveAccess } from "./live-access.js";

const PERSON: AuthUser = {
  id: "person-1",
  email: "support@example.test",
  displayName: "Sample Support",
  role: "SUPPORT",
};

/** Allows the permissions it is given, and keeps every question. */
class FakePolicy extends PermissionPolicy {
  readonly asked: AccessRequest[] = [];

  constructor(private readonly holds: readonly Permission[]) {
    super();
  }

  decide(request: AccessRequest): Promise<AccessDecision> {
    this.asked.push(request);
    return Promise.resolve({
      allowed: this.holds.includes(request.permission),
    });
  }
}

function setup(options: {
  holds?: readonly Permission[];
  sessions?: readonly string[];
  roles?: ReadonlyMap<string, AuthUser["role"]>;
}) {
  const policy = new FakePolicy(options.holds ?? []);
  const tokens = {
    liveAmong: vi.fn((ids: readonly string[]) =>
      Promise.resolve(
        new Set(ids.filter((id) => options.sessions?.includes(id))),
      ),
    ),
  };
  const users = {
    rolesOfOpenAccounts: vi.fn(() =>
      Promise.resolve(options.roles ?? new Map()),
    ),
  };
  const access = new LiveAccess(
    policy,
    tokens as unknown as RefreshTokenRepository,
    users as unknown as UserRepository,
  );
  return { access, asked: policy.asked };
}

function signedIn(sessionId: string, user: Partial<AuthUser> = {}) {
  return {
    user: { ...PERSON, ...user },
    demo: true,
    sessionId,
    expiresAt: new Date("2026-12-27T02:15:00.000Z"),
  } satisfies AuthContext;
}

describe("LiveAccess.listsFor", () => {
  it("allows a list to a role that may read its route, and what every signed-in person may read", async () => {
    const { access } = setup({ holds: ["orders.read"] });
    expect([...(await access.listsFor(PERSON))].sort()).toEqual([
      "availability",
      "master-data",
      "orders",
      "profile-pictures",
    ]);
  });

  it("asks the policy what the guard of each list's own route asks", async () => {
    const { access, asked } = setup({});
    await access.listsFor(PERSON);
    expect(asked).toHaveLength(
      Object.values(LIVE_LISTS).filter((permission) => permission !== null)
        .length,
    );
    expect(asked).toContainEqual({
      user: PERSON,
      permission: "approvals.decide",
      method: "GET",
      path: "/api/v1/governance/notices",
      params: {},
    });
  });
});

describe("LiveAccess.stillSignedIn", () => {
  it("keeps a person whose sign-in, account and role are what they were", async () => {
    const person = signedIn("session-1");
    const { access } = setup({
      sessions: ["session-1"],
      roles: new Map([["person-1", "SUPPORT"]]),
    });
    expect([...(await access.stillSignedIn([person]))]).toEqual([person]);
  });

  it("leaves out a sign-in that was ended, an account that was closed and a role that changed", async () => {
    const ended = signedIn("session-ended");
    const closed = signedIn("session-2", { id: "person-2" });
    const changed = signedIn("session-3", { id: "person-3" });
    const kept = signedIn("session-4");
    const { access } = setup({
      sessions: ["session-2", "session-3", "session-4"],
      roles: new Map([
        ["person-1", "SUPPORT"],
        ["person-3", "WAREHOUSE"],
      ]),
    });
    const still = await access.stillSignedIn([ended, closed, changed, kept]);
    expect([...still]).toEqual([kept]);
  });
});
