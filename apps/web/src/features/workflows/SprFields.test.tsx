import type { SprField } from "@orderpilot/shared";
import { render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { SprFields } from "./SprFields";

const FIELDS: readonly SprField[] = [
  {
    key: "quantity",
    label: "Quantity",
    value: "98.00",
    origin: "suggested",
    required: true,
  },
  {
    key: "deliveryTerms",
    label: "Delivery terms",
    value: "FOB",
    origin: "default",
    required: false,
  },
  {
    key: "remark",
    label: "Remark",
    value: "",
    origin: "person",
    required: false,
  },
];

/** The rows under the headings. */
const fieldRows = () => screen.getAllByRole("row").slice(1);

beforeAll(async () => {
  await i18n.loadNamespaces(["workflows", "components"]);
});

describe("the fields of an SPR", () => {
  it("stand in a box that scrolls, because a phone is narrower than their table", () => {
    render(<SprFields fields={FIELDS} />);
    const box = screen.getByRole("region", {
      name: "Fields, scrollable table",
    });
    expect(within(box).getAllByRole("row")).toEqual(screen.getAllByRole("row"));
  });

  it("say which one is required, which is empty, and where each value came from", () => {
    render(<SprFields fields={FIELDS} />);
    const said = fieldRows().map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    );
    expect(said).toEqual([
      ["QuantityRequired", "98", "Suggested"],
      ["Delivery terms", "FOB", "Default"],
      ["Remark", "Empty", "Entered by a person"],
    ]);
  });

  it("mark a value that the system worked out, and no other", () => {
    render(<SprFields fields={FIELDS} />);
    const marks = fieldRows().map((row) => ({
      tinted: row.classList.contains("bg-accent/40"),
      calculator: row.querySelector("[data-icon='calculated']") !== null,
      blue: row.querySelector(".text-\\(--info\\)") !== null,
    }));
    const unmarked = { tinted: false, calculator: false, blue: false };
    expect(marks).toEqual([
      { tinted: true, calculator: true, blue: true },
      unmarked,
      unmarked,
    ]);
  });
});
