import { render, screen } from "@testing-library/react";
import { useRef } from "react";
import { createPortal } from "react-dom";
import { describe, expect, it, vi } from "vitest";
import { useKeepFocus } from "./useKeepFocus";

function Card({ step, dialog = false }: { step: number; dialog?: boolean }) {
  const title = useRef<HTMLHeadingElement>(null);
  const keepFocus = useKeepFocus(title);
  return (
    <>
      <button type="button">Elsewhere</button>
      <h2 ref={title} tabIndex={-1}>
        The card
      </h2>
      <div {...keepFocus}>
        {step === 1 ? <button type="button">Cancel</button> : null}
        <button type="button">Stays</button>
        {dialog
          ? createPortal(<button type="button">Sure</button>, document.body)
          : null}
      </div>
    </>
  );
}
const button = (name: string) => screen.getByRole("button", { name });
const title = () => screen.getByRole("heading", { name: "The card" });

describe("useKeepFocus", () => {
  it("gives the focus to the title when the button that has it goes", () => {
    const { rerender } = render(<Card step={1} />);
    const focus = vi.spyOn(title(), "focus");
    button("Cancel").focus();
    // Drawn again with the button still in it, as at every step of its bar.
    rerender(<Card step={1} />);
    rerender(<Card step={2} />);
    expect(title()).toHaveFocus();
    // The page stays where the person has scrolled it to.
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it("leaves it on a button that stays", () => {
    const { rerender } = render(<Card step={1} />);
    button("Stays").focus();
    rerender(<Card step={2} />);
    expect(button("Stays")).toHaveFocus();
  });

  it.each([
    ["another control", () => button("Elsewhere"), () => button("Elsewhere")],
    ["the page itself", () => null, () => document.body],
  ])(
    "leaves a person where they went before the button goes: %s",
    (_, to, expected) => {
      const { rerender } = render(<Card step={1} />);
      button("Cancel").focus();
      const next = to();
      if (next) next.focus();
      else button("Cancel").blur();
      rerender(<Card step={2} />);
      expect(expected()).toHaveFocus();
    },
  );

  it("leaves it to a dialog that was opened from the card", () => {
    const { rerender } = render(<Card step={1} dialog />);
    button("Sure").focus();
    rerender(<Card step={1} />);
    expect(document.body).toHaveFocus();
  });

  it("moves it once: a person who then leaves the title is not called back", () => {
    const { rerender } = render(<Card step={1} />);
    button("Cancel").focus();
    rerender(<Card step={2} />);
    title().blur();
    rerender(<Card step={3} />);
    expect(document.body).toHaveFocus();
  });
});
