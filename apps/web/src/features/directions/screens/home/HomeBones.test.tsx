import { render } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { must } from "@/test/must";
import { LeadBones, LineBones } from "./HomeBones";

// The parts of a line of Home stand on the baseline of their words. A block of
// its own has none, so a line would be taller while it waits and its name would
// lie lower: every part has the words' own line (`WordBlock`). That nothing
// moves is measured in a real browser, by page-fills.spec.ts.

beforeAll(() => i18n.loadNamespaces(["components"]));

const SPACE = "\u200b";
const all = (root: ParentNode, selector: string) => [
  ...root.querySelectorAll(selector),
];

describe("the shape of Home's lines while they load", () => {
  it("has the words' own line in every part of a row", () => {
    const { container } = render(<LineBones rows={4} entries more />);
    const lines = all(container, ".home-line");
    expect(lines).toHaveLength(4);
    for (const line of lines) {
      // The thing itself, when, and what tells it apart.
      expect([...line.children].map((part) => part.textContent)).toEqual([
        SPACE,
        SPACE,
        SPACE,
      ]);
      expect(must(line.firstElementChild)).toHaveClass("home-line-title");
    }
    const more = must(container.querySelector(".home-more"));
    expect(must(more.querySelector(".home-fact-link")).textContent).toBe(SPACE);
  });

  it("has a sentence under each rule, in the place of the rule's value", () => {
    const { container } = render(<LineBones rows={2} detail />);
    for (const line of all(container, ".home-line")) {
      expect([...line.children].map((part) => part.className)).toEqual([
        "home-line-title",
        "",
        "home-line-detail",
      ]);
    }
    expect(container.querySelector(".home-more")).toBeNull();
  });

  it("is quiet for a screen reader, and stands still as a list does", () => {
    const { container } = render(<LineBones rows={1} />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".dx-shimmer")).toBeNull();
  });
});

describe("the shape of the large thing of a part", () => {
  it("has the sentence's own line, and says once that it is loading", () => {
    const { container, getByRole } = render(<LeadBones long />);
    expect(getByRole("status")).toHaveTextContent("Loading");
    const leads = all(container, ".home-lead");
    expect(leads.map((lead) => lead.textContent)).toEqual([SPACE, SPACE]);
    // The second line is for a narrow page alone.
    expect(leads.map((lead) => lead.className)).toEqual([
      "home-lead",
      "home-lead @2xl:hidden",
    ]);
  });
});
