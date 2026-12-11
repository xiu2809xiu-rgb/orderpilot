import { render } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { holdsTabStop } from "./holdsTabStop";

function regionHolding(children: ReactNode): HTMLElement {
  const { container } = render(<main>{children}</main>);
  const region = container.querySelector("main");
  if (!region) throw new Error("The region did not render");
  return region;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("holdsTabStop", () => {
  describe("is true for each kind of element a person reaches with Tab", () => {
    it("a link with an href", () => {
      expect(holdsTabStop(regionHolding(<a href="/orders">Orders</a>))).toBe(
        true,
      );
    });

    it("a button", () => {
      expect(holdsTabStop(regionHolding(<button>Save</button>))).toBe(true);
    });

    it("an input", () => {
      expect(holdsTabStop(regionHolding(<input aria-label="Name" />))).toBe(
        true,
      );
    });

    it("a select", () => {
      expect(
        holdsTabStop(
          regionHolding(
            <select aria-label="Country">
              <option>Singapore</option>
            </select>,
          ),
        ),
      ).toBe(true);
    });

    it("a textarea", () => {
      expect(holdsTabStop(regionHolding(<textarea aria-label="Note" />))).toBe(
        true,
      );
    });

    it("a summary", () => {
      expect(
        holdsTabStop(
          regionHolding(
            <details>
              <summary>More</summary>
              Text
            </details>,
          ),
        ),
      ).toBe(true);
    });

    it("an editable element", () => {
      expect(
        holdsTabStop(
          regionHolding(<div contentEditable suppressContentEditableWarning />),
        ),
      ).toBe(true);
    });

    it("any element with a tabindex of 0 or more", () => {
      expect(
        holdsTabStop(regionHolding(createElement("div", { tabIndex: 0 }))),
      ).toBe(true);
      expect(
        holdsTabStop(regionHolding(createElement("div", { tabIndex: 3 }))),
      ).toBe(true);
    });

    it("an element deep inside the region", () => {
      expect(
        holdsTabStop(
          regionHolding(
            <section>
              <div>
                <p>Text</p>
                <button>Deep</button>
              </div>
            </section>,
          ),
        ),
      ).toBe(true);
    });
  });

  describe("is false when nothing can be reached with Tab", () => {
    it("an empty region and plain text", () => {
      expect(holdsTabStop(regionHolding(null))).toBe(false);
      expect(
        holdsTabStop(
          regionHolding(
            <div>
              <p>Only text</p>
              <span />
            </div>,
          ),
        ),
      ).toBe(false);
    });

    it("a link with no href", () => {
      expect(
        holdsTabStop(regionHolding(createElement("a", null, "Not a link"))),
      ).toBe(false);
    });

    it("a disabled button, input, select and textarea", () => {
      expect(
        holdsTabStop(
          regionHolding(
            <>
              <button disabled>Save</button>
              <input aria-label="Name" disabled />
              <select aria-label="Country" disabled />
              <textarea aria-label="Note" disabled />
            </>,
          ),
        ),
      ).toBe(false);
    });

    it("a button inside a disabled fieldset", () => {
      expect(
        holdsTabStop(
          regionHolding(
            <fieldset disabled>
              <div>
                <button>Save</button>
              </div>
            </fieldset>,
          ),
        ),
      ).toBe(false);
    });

    it("a button, a link and a div with tabindex -1", () => {
      expect(
        holdsTabStop(
          regionHolding(
            <>
              <button tabIndex={-1}>Save</button>
              <a href="/orders" tabIndex={-1}>
                Orders
              </a>
              {createElement("div", { tabIndex: -1 })}
            </>,
          ),
        ),
      ).toBe(false);
    });

    it("a hidden input", () => {
      expect(
        holdsTabStop(regionHolding(<input type="hidden" name="token" />)),
      ).toBe(false);
    });

    it("a contenteditable that is switched off", () => {
      expect(
        holdsTabStop(
          regionHolding(
            <div contentEditable={false} suppressContentEditableWarning />,
          ),
        ),
      ).toBe(false);
    });

    it("an element inside an inert branch", () => {
      expect(
        holdsTabStop(
          regionHolding(
            <div {...{ inert: true }}>
              <button>Save</button>
            </div>,
          ),
        ),
      ).toBe(false);
    });

    it("an element that the browser does not draw", () => {
      const region = regionHolding(<button>Save</button>);
      expect(holdsTabStop(region)).toBe(true);
      // jsdom has no layout, so a browser's answer is stood in for.
      Object.defineProperty(HTMLElement.prototype, "checkVisibility", {
        configurable: true,
        value: () => false,
      });
      try {
        expect(holdsTabStop(region)).toBe(false);
      } finally {
        Reflect.deleteProperty(HTMLElement.prototype, "checkVisibility");
      }
    });
  });

  it("is true when one drawn control sits beside ones that cannot be reached", () => {
    expect(
      holdsTabStop(
        regionHolding(
          <>
            <button disabled>No</button>
            <button tabIndex={-1}>No</button>
            <a href="/orders">Yes</a>
          </>,
        ),
      ),
    ).toBe(true);
  });

  it("asks the browser for the visibility property as well as display", () => {
    const region = regionHolding(<button>Save</button>);
    const asked: unknown[] = [];
    Object.defineProperty(HTMLElement.prototype, "checkVisibility", {
      configurable: true,
      value: (options: unknown) => {
        asked.push(options);
        return true;
      },
    });
    try {
      expect(holdsTabStop(region)).toBe(true);
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "checkVisibility");
    }
    expect(asked).toEqual([
      { checkVisibilityCSS: true, visibilityProperty: true },
    ]);
  });
});
