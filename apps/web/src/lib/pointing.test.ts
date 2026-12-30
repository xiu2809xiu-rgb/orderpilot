import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { watchPointing } from "./pointing";

// What the mark does to the look of a list is measured in a browser
// (apps/e2e/tests/menus.spec.ts).

const marked = () => document.documentElement.hasAttribute("data-pointing");

function send(type: string) {
  document.body.dispatchEvent(new Event(type, { bubbles: true }));
}

describe("the mark of a page that a pointer was used on last", () => {
  beforeAll(watchPointing);
  beforeEach(() => {
    send("keydown");
  });

  it.each(["pointerdown", "pointermove"])("comes with a %s", (type) => {
    expect(marked()).toBe(false);
    send(type);
    expect(marked()).toBe(true);
  });

  it("goes with the first key", () => {
    send("pointerdown");
    send("keydown");
    expect(marked()).toBe(false);
  });

  it("comes and goes on a control that keeps its events to itself", () => {
    const button = document.createElement("button");
    for (const type of ["pointerdown", "keydown"]) {
      button.addEventListener(type, (event) => {
        event.stopPropagation();
      });
    }
    document.body.append(button);
    button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(marked()).toBe(true);
    button.dispatchEvent(new Event("keydown", { bubbles: true }));
    expect(marked()).toBe(false);
    button.remove();
  });
});
