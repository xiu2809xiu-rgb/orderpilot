import { afterEach, describe, expect, it, vi } from "vitest";
import {
  anyFormDirty,
  anyFormOpen,
  discardUnsaved,
  registerDirtyForm,
} from "./dirty-forms";

const registered: (() => void)[] = [];

function open(dirty: boolean, discard?: () => void) {
  registered.push(registerDirtyForm(() => dirty, discard));
}

afterEach(() => {
  registered.splice(0).forEach((unregister) => {
    unregister();
  });
});

describe("the open forms with unsaved changes", () => {
  it("are there as long as one of them is changed", () => {
    expect(anyFormOpen()).toBe(false);
    open(false);
    expect(anyFormOpen()).toBe(true);
    expect(anyFormDirty()).toBe(false);
    open(true);
    expect(anyFormDirty()).toBe(true);
    registered.pop()?.();
    expect(anyFormDirty()).toBe(false);
  });

  it("are put back when the person agrees to lose what they typed, and the others are left alone", () => {
    const changed = vi.fn();
    const clean = vi.fn();
    open(true, changed);
    open(false, clean);
    // One that keeps nothing has nothing to drop.
    open(true);

    discardUnsaved();

    expect(changed).toHaveBeenCalledOnce();
    expect(clean).not.toHaveBeenCalled();
  });
});
