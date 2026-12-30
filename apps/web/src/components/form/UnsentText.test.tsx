import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { anyFormDirty, anyFormOpen } from "@/lib/dirty-forms";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { UnsentText } from "./UnsentText";

beforeEach(() => {
  useSessionStore.getState().setSession(sessionFor("FINANCE"));
});
afterEach(() => {
  useSessionStore.setState({ status: "booting", session: null });
});

describe("text that was typed and not sent", () => {
  it("counts as unsaved for as long as the form holds it", () => {
    const { rerender, unmount } = render(<UnsentText holds={false} />);
    // An empty form is no form at all: its page may still change by itself.
    expect(anyFormOpen()).toBe(false);
    rerender(<UnsentText holds />);
    expect(anyFormDirty()).toBe(true);
    rerender(<UnsentText holds={false} />);
    expect(anyFormDirty()).toBe(false);
    rerender(<UnsentText holds />);
    unmount();
    expect(anyFormOpen()).toBe(false);
  });

  it("is nothing to ask the next person at the tab about", () => {
    render(<UnsentText holds />);
    expect(anyFormDirty()).toBe(true);
    useSessionStore.setState({ session: sessionFor("SUPPORT") });
    expect(anyFormDirty()).toBe(false);
  });
});
