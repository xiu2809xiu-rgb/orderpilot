import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { HelpText } from "./HelpText";

it("makes the names of things on the screen stand out, and nothing else", () => {
  const { container } = render(
    <HelpText>Press **Save**, then wait for **Send**.</HelpText>,
  );
  expect(container).toHaveTextContent("Press Save, then wait for Send.");
  expect(
    Array.from(container.querySelectorAll("strong")).map(
      (name) => name.textContent,
    ),
  ).toEqual(["Save", "Send"]);
});
