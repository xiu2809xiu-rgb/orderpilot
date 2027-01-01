import type { Session } from "@orderpilot/shared";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useSessionStore } from "@/stores/session";
import { sessionFor, sessionWithout } from "@/test/fixtures";
import { useOrderLinks } from "./homeLinks";

const ORDER = "SO-20261109-0001";
const ASKED = `/orders/${ORDER}?tab=messages&ask=revised-po`;

const signIn = (session: Session) => {
  useSessionStore.setState({ status: "active", session });
};

describe("where an order leads from Home", () => {
  it("has the request for a revised PO for a role that may write it", () => {
    signIn(sessionFor("SUPPORT"));
    const { result } = renderHook(useOrderLinks);
    expect(result.current.revisedPo(ORDER)).toBe(ASKED);
  });

  // Each of the three is needed, whatever a role is given one day.
  it.each(["orders.read", "drafts.read", "drafts.edit"] as const)(
    "has no such link without %s",
    (permission) => {
      signIn(sessionWithout("SUPPORT", permission));
      const { result } = renderHook(useOrderLinks);
      expect(result.current.revisedPo(ORDER)).toBeNull();
    },
  );

  it("has the page for the revised PO for a role that may change orders, once it has come", () => {
    signIn(sessionFor("SUPPORT"));
    const { result } = renderHook(useOrderLinks);
    expect(result.current.enterRevisedPo(ORDER)).toBe(
      `/orders/${ORDER}/revised-po`,
    );
  });

  it.each(["orders.read", "orders.edit"] as const)(
    "has no way to that page without %s",
    (permission) => {
      signIn(sessionWithout("SUPPORT", permission));
      const { result } = renderHook(useOrderLinks);
      expect(result.current.enterRevisedPo(ORDER)).toBeNull();
    },
  );

  it("follows the rights of the person who is signed in", () => {
    signIn(sessionWithout("SUPPORT", "orders.read", "drafts.edit"));
    const { result } = renderHook(useOrderLinks);
    expect(result.current.order(ORDER)).toBe(`/workflows/orders/${ORDER}`);
    act(() => {
      signIn(sessionWithout("SUPPORT", "drafts.edit"));
    });
    expect(result.current.order(ORDER)).toBe(`/orders/${ORDER}`);
    expect(result.current.revisedPo(ORDER)).toBeNull();
    act(() => {
      signIn(sessionFor("SUPPORT"));
    });
    expect(result.current.revisedPo(ORDER)).toBe(ASKED);
  });
});
