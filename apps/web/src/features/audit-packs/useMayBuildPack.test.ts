import { ROLES, type Session } from "@orderpilot/shared";
import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useSessionStore } from "@/stores/session";
import { sessionFor, sessionWithout } from "@/test/fixtures";
import { useMayBuildPack } from "./useMayBuildPack";

function offeredTo(session: Session | null): boolean {
  useSessionStore.setState({
    status: session ? "active" : "anonymous",
    session,
  });
  return renderHook(useMayBuildPack).result.current;
}

it("offers a pack to Support and to Finance, and to no other role", () => {
  expect(ROLES.filter((role) => offeredTo(sessionFor(role)))).toEqual([
    "SUPPORT",
    "FINANCE",
  ]);
});

// The server asks for all four, so a button without one of them could only fail.
it.each([
  "auditPacks.build",
  "orders.read",
  "documents.read",
  "workflows.read",
] as const)("offers none to a person without %s", (permission) => {
  expect(offeredTo(sessionWithout("SUPPORT", permission))).toBe(false);
});

it("offers none to nobody", () => {
  expect(offeredTo(null)).toBe(false);
});
