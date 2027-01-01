import { render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { ReaderNotes } from "./ReaderNotes";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-intake"]);
});

const notes = () =>
  within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((note) => note.textContent);

describe("what a person has to know before they trust a reading", () => {
  it("is not there when there is nothing to know", () => {
    const { container } = render(<ReaderNotes hidden={0} sheet={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("puts text that may not be visible first, and then what the reader noted", () => {
    render(
      <ReaderNotes
        hidden={2}
        sheet={false}
        warnings={["more_than_one_currency", "instruction_like_text"]}
      />,
    );
    const [first, ...rest] = notes();
    expect(first).toMatch(
      /^2 pieces of text may not be visible on the page: .* They are marked, not removed\.$/,
    );
    expect(rest).toEqual([
      "More than one currency is printed on it.",
      "Some text on it reads like an instruction to a machine. It was not followed.",
    ]);
  });

  it("says its title once: the list under it has no name of its own", () => {
    render(<ReaderNotes hidden={2} sheet={false} />);
    expect(screen.getByText("What the reader noted")).toBeVisible();
    expect(screen.getByRole("list")).not.toHaveAccessibleName();
  });

  it("says what the reader noted when all of the text is visible", () => {
    render(
      <ReaderNotes
        hidden={0}
        sheet={false}
        warnings={["more_than_one_currency"]}
      />,
    );
    expect(notes()).toEqual(["More than one currency is printed on it."]);
  });

  it("speaks of cells for a spreadsheet, and stands alone when the reader noted nothing", () => {
    render(<ReaderNotes hidden={1} sheet />);
    expect(notes()).toEqual([
      "1 cell is in a hidden sheet, row or column. It is marked, not removed.",
    ]);
  });
});
