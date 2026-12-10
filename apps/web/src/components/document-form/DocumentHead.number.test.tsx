import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { renderInRouter, signInAs } from "@/components/form/kitHarness";
import i18n from "@/i18n";
import { DocumentHead } from "./DocumentHead";

beforeAll(async () => {
  await i18n.loadNamespaces(["document-form", "components"]);
});

beforeEach(() => {
  signInAs("SUPPORT");
});

// jsdom does no layout, so a wrap cannot be seen here: what is tested is that
// the number sits in one element that is told not to wrap. The 390 px line
// break itself is only visible in a browser.
describe("the title of a document", () => {
  it("keeps the number in one element that does not wrap, in the same words", () => {
    renderInRouter(
      <DocumentHead
        title="Sales order SO-20261126-0012"
        number="SO-20261126-0012"
      />,
    );
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Sales order SO-20261126-0012");
    const kept = screen.getByText("SO-20261126-0012");
    expect(heading).toContainElement(kept);
    expect(kept).toHaveClass("whitespace-nowrap");
    expect(heading.textContent).toBe("Sales order SO-20261126-0012");
  });

  it("leaves a title that holds no number as plain text", () => {
    renderInRouter(<DocumentHead title="New sales order" number="" />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("New sales order");
    expect(heading.querySelector("span")).toBeNull();
  });

  it("leaves a title alone when the number is not in it", () => {
    renderInRouter(<DocumentHead title="Sales order" number="SO-1" />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.querySelector("span")).toBeNull();
  });

  it("keeps words after the number in place", () => {
    renderInRouter(
      <DocumentHead title="Order SO-7 for review" number="SO-7" />,
    );
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("Order SO-7 for review");
    expect(screen.getByText("SO-7")).toHaveClass("whitespace-nowrap");
  });
});
