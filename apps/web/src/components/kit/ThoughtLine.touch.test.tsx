import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ThoughtLine } from "./ThoughtLine";

// jsdom does no layout, so this checks the class only a coarse pointer turns
// on; the size itself is measured on a tablet in the browser.
describe("the steps toggle of a thought line", () => {
  it("is 44 px high on a coarse pointer", () => {
    render(
      <ThoughtLine
        working={false}
        label="Working"
        doneLabel="Made 1 lookup"
        steps={["Looked up the stock"]}
        toggleHint="Shows each lookup"
      />,
    );
    expect(
      screen.getByRole("button", { name: /Made 1 lookup/ }).className,
    ).toContain("pointer-coarse:min-h-11");
  });
});
