import { describe, expect, it } from "vitest";
import { dedupeScopeOf, isInScope, sessionFamilyOf } from "./document-scope.js";

const user = "0192b2b0-0000-7000-8000-000000000001";
const family = "0192b2b0-0000-7000-8000-0000000000f1";
const otherFamily = "0192b2b0-0000-7000-8000-0000000000f2";

const password = { userId: user, demo: false, sessionId: family };
const demoA = { userId: user, demo: true, sessionId: family };
const demoB = { userId: user, demo: true, sessionId: otherFamily };

describe("dedupeScopeOf", () => {
  it("is the account for a password sign-in and the sign-in family for a demo one", () => {
    expect(dedupeScopeOf(password)).toBe(`user:${user}`);
    expect(dedupeScopeOf(demoA)).toBe(`family:${family}`);
  });

  it("separates two demo visitors who share one account, and a demo visitor from a password sign-in of it", () => {
    expect(dedupeScopeOf(demoA)).not.toBe(dedupeScopeOf(demoB));
    expect(dedupeScopeOf(demoA)).not.toBe(dedupeScopeOf(password));
  });

  it("keeps a sign-in family on the row for a demo session only", () => {
    expect(sessionFamilyOf(demoA)).toBe(family);
    expect(sessionFamilyOf(password)).toBeNull();
  });
});

describe("isInScope", () => {
  it("lets a person read their own document and refuses another demo visitor of the same account", () => {
    const stored = { dedupeScope: dedupeScopeOf(demoA) };
    expect(isInScope(stored, demoA)).toBe(true);
    expect(isInScope(stored, demoB)).toBe(false);
    expect(isInScope(stored, password)).toBe(false);
  });
});
