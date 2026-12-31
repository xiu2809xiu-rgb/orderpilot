import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast, useToastStore } from "@/components/common/toast";
import { queryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import {
  adoptRenewed,
  adoptSession,
  onTakenOver,
  signInHere,
} from "./adopt-session";

const support = sessionFor("SUPPORT");
const finance = sessionFor("FINANCE");
const messages = () =>
  useToastStore.getState().items.map(({ message }) => message);
const personNow = () => useSessionStore.getState().session?.user.role;

/** The shell of a tab, which hears when the tab goes to somebody else. */
function shell() {
  const told = vi.fn();
  const stop = onTakenOver(told);
  return { told, stop };
}

let stopListening: () => void = () => undefined;

beforeEach(() => {
  queryClient.clear();
  useSessionStore.setState({ status: "active", session: support });
});

afterEach(() => {
  stopListening();
  queryClient.clear();
  useSessionStore.setState({ status: "booting", session: null });
});

describe("a session that a renewal brings", () => {
  it("tells the shell when it is somebody else's, once the tab is theirs", () => {
    const seen: (string | undefined)[] = [];
    const stop = onTakenOver(() => {
      seen.push(personNow());
    });
    adoptRenewed(finance);
    stop();
    expect(seen).toEqual(["FINANCE"]);
  });

  it("tells nobody when it is the same person's", () => {
    const { told, stop } = shell();
    stopListening = stop;
    adoptRenewed({ ...support, expiresAt: "2026-12-31T00:00:00.000Z" });
    expect(told).not.toHaveBeenCalled();
    expect(useSessionStore.getState().session?.expiresAt).toBe(
      "2026-12-31T00:00:00.000Z",
    );
  });

  it("tells nobody when it is the first of this tab", () => {
    useSessionStore.setState({ status: "booting", session: null });
    const { told, stop } = shell();
    stopListening = stop;
    adoptRenewed(finance);
    expect(told).not.toHaveBeenCalled();
    expect(personNow()).toBe("FINANCE");
  });

  it("tells nobody who has stopped listening", () => {
    const { told, stop } = shell();
    stop();
    adoptRenewed(finance);
    expect(told).not.toHaveBeenCalled();
  });

  it("is not another tab's while somebody signs in here, and may be one again after that", async () => {
    const { told, stop } = shell();
    stopListening = stop;
    let answer: () => void = () => undefined;
    const signingIn = signInHere(
      () =>
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
    );
    // The cookies are the new person's as soon as the answer is on its way.
    adoptRenewed(finance);
    expect(told).not.toHaveBeenCalled();
    expect(personNow()).toBe("FINANCE");
    answer();
    await signingIn;

    await expect(
      signInHere(() => Promise.reject(new Error("wrong password"))),
    ).rejects.toThrow("wrong password");
    adoptRenewed(support);
    expect(told).toHaveBeenCalledExactlyOnceWith(support);
  });
});

describe("a renewal that finds the tab under its sign-in dialog", () => {
  const status = () => useSessionStore.getState().status;

  it("opens it again for the same person, and asks for what was refused there", () => {
    const again = vi.spyOn(queryClient, "invalidateQueries");
    const { told, stop } = shell();
    stopListening = stop;
    useSessionStore.getState().setExpired();
    adoptRenewed({ ...support });
    expect(status()).toBe("active");
    expect(again).toHaveBeenCalledExactlyOnceWith();
    expect(told).not.toHaveBeenCalled();
    again.mockRestore();
  });

  it("gives it to somebody else, and tells the shell", () => {
    const { told, stop } = shell();
    stopListening = stop;
    useSessionStore.getState().setExpired();
    adoptRenewed(finance);
    expect(status()).toBe("active");
    expect(personNow()).toBe("FINANCE");
    expect(told).toHaveBeenCalledExactlyOnceWith(finance);
  });

  it("asks for nothing again when the session was open all the time", () => {
    const again = vi.spyOn(queryClient, "invalidateQueries");
    adoptRenewed({ ...support });
    expect(again).not.toHaveBeenCalled();
    again.mockRestore();
  });
});

describe("the messages in the corner", () => {
  it("go with the person they were for, and an Undo with them", () => {
    toast.done("SO-0006 confirmed", { undo: vi.fn() });
    adoptSession(finance);
    expect(messages()).toEqual([]);
  });

  it("stay for the same person", () => {
    toast.done("SO-0006 confirmed", { undo: vi.fn() });
    adoptSession({ ...support });
    expect(messages()).toEqual(["SO-0006 confirmed"]);
  });
});
