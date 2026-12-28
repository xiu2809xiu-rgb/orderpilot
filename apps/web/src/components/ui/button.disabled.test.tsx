import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button, buttonVariants } from "./button";

// jsdom draws nothing, so this checks the classes. That the two disabled
// colours read as off in both themes is measured by the token test
// (styles/tokens.test.ts), and seen in the pictures of #638.

const VARIANTS = [
  "default",
  "destructive",
  "outline",
  "secondary",
  "ghost",
  "link",
] as const;
type Variant = (typeof VARIANTS)[number];

/** The variants drawn as a block of colour: off, they keep a neutral block. */
const FILLED: ReadonlySet<Variant> = new Set([
  "default",
  "destructive",
  "secondary",
]);

const classesOf = (variant: Variant): string[] =>
  buttonVariants({ variant }).split(" ");

const STATES = ["disabled", "aria-disabled"] as const;

/** A button that shows its own work refuses a press too, but keeps its colours. */
const OFF = ["disabled", "aria-disabled:not-data-progress"] as const;

describe("a button that cannot be used", () => {
  it.each(VARIANTS)(
    "draws a %s button in the disabled tokens, whether disabled or refused",
    (variant) => {
      const classes = classesOf(variant);
      for (const off of OFF) {
        expect(classes).toContain(`${off}:text-disabled-foreground!`);
        expect(classes).toContain(
          FILLED.has(variant)
            ? `${off}:bg-disabled!`
            : `${off}:bg-transparent!`,
        );
      }
    },
  );

  it.each(VARIANTS)(
    "keeps the colours of a %s button that shows its own work",
    (variant) => {
      const greys = classesOf(variant).filter(
        (name) =>
          name.startsWith("aria-disabled:") && /:(bg|text)-[^:]*$/.test(name),
      );
      expect(greys).toHaveLength(2);
      for (const name of greys) {
        expect(name).toMatch(/^aria-disabled:not-data-progress:/);
      }
    },
  );

  it("turns grey only after 300 ms, and shows the keyboard's ring at once", () => {
    expect(classesOf("default")).toEqual(
      expect.arrayContaining([
        "disabled:delay-300",
        "aria-disabled:delay-300",
        "focus-visible:delay-0!",
      ]),
    );
  });

  it.each(VARIANTS)(
    "never fades a %s button by opacity, which leaves the dark theme's teal looking ready",
    (variant) => {
      expect(
        classesOf(variant).filter((name) => name.includes("opacity")),
      ).toEqual([]);
    },
  );

  it.each(VARIANTS)(
    "leaves an enabled %s button as it was: the disabled colours apply only in the disabled state",
    (variant) => {
      const always = classesOf(variant).filter(
        (name) => !STATES.some((state) => name.startsWith(`${state}:`)),
      );
      expect(always.filter((name) => name.includes("disabled"))).toEqual([]);
    },
  );

  it("gives a disabled button and a refused one the same look, and keeps the pointer off a disabled one", () => {
    render(
      <>
        <Button disabled>Confirm the document</Button>
        <Button aria-disabled="true">Save</Button>
      </>,
    );
    const disabled = screen.getByRole("button", {
      name: "Confirm the document",
    });
    const refused = screen.getByRole("button", { name: "Save" });
    expect(disabled).toBeDisabled();
    // A refused press stays focusable, so it can say why it is refused.
    expect(refused).toBeEnabled();
    expect(disabled.className).toBe(refused.className);
    expect(disabled.className.split(" ")).toContain(
      "disabled:pointer-events-none",
    );
  });
});
