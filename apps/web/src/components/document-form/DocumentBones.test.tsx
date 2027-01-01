import { screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { signInAs } from "@/components/form/kitHarness";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { renderDocument } from "./documentHarness";

// A document's form while it loads: what is known is said at once, and a block
// stands only for what is not.

beforeAll(() =>
  i18n.loadNamespaces([
    "document-form",
    "form",
    "list-page",
    "components",
    "common",
  ]),
);

const STATUS = "Waiting for approval";
const LINE = "Between the price agreed with the customer and the proforma.";

const loading = (
  more: { fresh?: boolean; notices?: boolean; firstIsFixed?: boolean } = {},
) => {
  signInAs("SUPPORT");
  return renderDocument({
    description: LINE,
    state: { kind: "loading", ...more },
  });
};

describe("a document that is on its way", () => {
  it("names its cards at once, and has no field yet", async () => {
    const { container } = loading();
    expect(
      [...container.querySelectorAll("h2")].map((title) => title.textContent),
    ).toEqual(["Header", "Lines"]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    // Said once: the cards only stand for the form, so they are not read out.
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("names them as the form itself will", () => {
    signInAs("SUPPORT");
    const { container } = renderDocument({
      sectionTitles: { header: "Order header", lines: "Order lines" },
      state: { kind: "loading" },
    });
    expect(
      [...container.querySelectorAll("h2")].map((title) => title.textContent),
    ).toEqual(["Order header", "Order lines"]);
  });

  it("does not guess at the status of one that is stored", () => {
    loading();
    expect(screen.queryByText(STATUS)).toBeNull();
    expect(screen.queryByText(LINE)).toBeNull();
  });

  it("says at once what the head of a new one says", () => {
    loading({ fresh: true });
    expect(screen.getByText(STATUS)).toBeVisible();
    expect(screen.getByText(LINE)).toBeVisible();
  });

  it("has one block fewer for a first field that cannot be changed: it says nothing on how to fill it in", () => {
    const blocks = (container: HTMLElement) =>
      container.querySelectorAll('[data-slot="skeleton"]').length;
    const usual = loading();
    const all = blocks(usual.container);
    usual.unmount();
    expect(blocks(loading({ firstIsFixed: true }).container)).toBe(all - 1);
  });

  it("names no card of one that opens with its notices: nobody knows yet where the cards will stand", async () => {
    const { container } = loading({ fresh: true, notices: true });
    expect(container.querySelector("h2")).toBeNull();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(
      container.querySelectorAll('.df-form > * .border [data-slot="skeleton"]')
        .length,
    ).toBeGreaterThan(2);
    expect(await axeViolations(container)).toEqual([]);
  });
});
