import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button, buttonVariants } from "./button";

// jsdom matches no media query and draws nothing, so this checks the classes:
// the scale is behind a coarse pointer and behind "no reduced motion", the tint
// is behind a coarse pointer alone. Whether it reads well is judged on a tablet.

describe("a pressed button", () => {
  it("shrinks a little under a finger, and only where motion is allowed", () => {
    render(<Button>Check the chain</Button>);
    const classes = screen.getByRole("button").className.split(" ");
    expect(classes).toContain("motion-safe:pointer-coarse:active:scale-98");
    // No pressed scale for a mouse, and none that ignores reduced motion.
    expect(classes.filter((name) => name.includes("scale"))).toEqual([
      "motion-safe:pointer-coarse:active:scale-98",
    ]);
  });

  it("takes its time from the motion tokens", () => {
    const classes = buttonVariants().split(" ");
    expect(classes).toContain("duration-(--motion-fast)");
    // The curve is the page's default, set in index.css, so none is named here.
    expect(classes.filter((name) => name.startsWith("ease-"))).toEqual([]);
  });

  it.each(["default", "destructive", "outline", "secondary", "ghost"] as const)(
    "tints a %s button on a coarse pointer, motion or not",
    (variant) => {
      const tints = buttonVariants({ variant })
        .split(" ")
        .filter((name) => name.startsWith("pointer-coarse:active:bg-"));
      expect(tints).toHaveLength(1);
      expect(tints[0]).not.toContain("motion-safe");
    },
  );

  it("leaves a mouse as it was: no pressed class without a coarse pointer", () => {
    for (const variant of ["default", "outline", "ghost"] as const) {
      const pressed = buttonVariants({ variant })
        .split(" ")
        .filter((name) => name.includes("active:"));
      for (const name of pressed) expect(name).toContain("pointer-coarse:");
    }
  });
});
