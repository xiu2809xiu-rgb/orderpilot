import { beforeEach, describe, expect, it } from "vitest";
import { sessionFor } from "@/test/fixtures";
import { useSessionStore } from "./session";

const state = () => useSessionStore.getState();

describe("a demo that started fresh", () => {
  beforeEach(() => {
    state().setSession(sessionFor("SUPPORT"));
  });

  it("is told with the end of the session, and stays told", () => {
    state().setExpired(true);
    expect(state()).toMatchObject({ status: "expired", startedFresh: true });
    // Another question of the page is refused for the plain reason afterwards.
    state().setExpired();
    expect(state()).toMatchObject({ status: "expired", startedFresh: true });
  });

  it("is not told when a session only ran out", () => {
    state().setExpired();
    expect(state()).toMatchObject({ status: "expired", startedFresh: false });
  });

  it("is forgotten once somebody signs in, or nobody is signed in", () => {
    state().setExpired(true);
    state().setSession(sessionFor("FINANCE"));
    expect(state().startedFresh).toBe(false);

    state().setExpired(true);
    state().setAnonymous();
    expect(state().startedFresh).toBe(false);

    // With no page open there is nothing to say it over.
    state().setExpired(true);
    expect(state()).toMatchObject({ status: "anonymous", startedFresh: false });
  });
});
