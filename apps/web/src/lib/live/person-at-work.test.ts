import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerDirtyForm } from "@/lib/dirty-forms";
import { LONGEST_MS, STILL_MS, watchPerson } from "./person-at-work";

let person = watchPerson();

beforeEach(() => {
  person.stop();
  vi.useFakeTimers();
  person = watchPerson();
});

afterEach(() => {
  person.stop();
  vi.useRealTimers();
  document.body.replaceChildren();
});

const use = (sign = "pointermove") => {
  document.body.dispatchEvent(new Event(sign, { bubbles: true }));
};

describe("watchPerson", () => {
  it("finds nobody at work on a page that is only looked at", () => {
    expect(person.busy()).toBe(false);
  });

  it.each(["pointermove", "pointerdown", "keydown", "wheel", "touchmove"])(
    "is busy for a second after %s",
    (sign) => {
      use(sign);
      vi.advanceTimersByTime(STILL_MS - 1);
      expect(person.busy()).toBe(true);
      vi.advanceTimersByTime(1);
      expect(person.busy()).toBe(false);
    },
  );

  it("sees a sign that a control keeps to itself", () => {
    const control = document.createElement("div");
    document.body.append(control);
    control.addEventListener("keydown", (event) => {
      event.stopPropagation();
    });
    control.dispatchEvent(new Event("keydown", { bubbles: true }));
    expect(person.busy()).toBe(true);
  });

  it("does not wait for ever for a hand that never rests", () => {
    for (let passed = 0; passed < LONGEST_MS; passed += 500) {
      use();
      expect(person.busy()).toBe(true);
      vi.advanceTimersByTime(500);
    }
    use();
    expect(person.busy()).toBe(false);
    // After a rest the count starts again.
    vi.advanceTimersByTime(STILL_MS);
    use();
    expect(person.busy()).toBe(true);
  });

  it("is busy while something is not saved", () => {
    let dirty = true;
    const forget = registerDirtyForm(() => dirty);
    expect(person.busy()).toBe(true);
    dirty = false;
    expect(person.busy()).toBe(false);
    forget();
  });

  it.each([
    ["a dialog", '<div role="dialog" data-state="open"></div>', true],
    ["a menu", '<div role="menu"></div>', true],
    ["a list to choose from", '<div role="listbox"></div>', true],
    ["a closed dialog", '<div role="dialog" data-state="closed"></div>', false],
  ])("%s", (_what, html, busy) => {
    document.body.innerHTML = html;
    expect(person.busy()).toBe(busy);
  });

  it("stops watching", () => {
    person.stop();
    use();
    expect(person.busy()).toBe(false);
  });
});
