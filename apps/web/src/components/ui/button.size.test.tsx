import { describe, expect, it } from "vitest";
import { buttonVariants } from "./button";

describe("Button sizes", () => {
  it("makes the default size 36 px on a pointer and at least 44 px on touch", () => {
    const classes = buttonVariants({ size: "default" }).split(" ");
    expect(classes).toContain("h-9");
    expect(classes).toContain("pointer-coarse:min-h-11");
  });
});
