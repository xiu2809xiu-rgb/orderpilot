import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { must } from "@/test/must";
import { LeadBones, LineBones, PartBones } from "./HomeBones";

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
    const { container } = render(
      <PartBones name="w-8">
        <LineBones rows={1} />
        <LineBones rows={1} detail more />
      </PartBones>,
    );
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(all(container, '[data-slot="skeleton"]')).toHaveLength(
      // The part's name; a line of three; a line of two with a sentence of two; the link.
      1 + 3 + 4 + 1,
    );
    expect(container.querySelector(".dx-shimmer")).toBeNull();
  });

  it("gives a dot only to the entries of the timeline", () => {
    const dots = (entries?: boolean) => {
      const { container, unmount } = render(
        <LineBones rows={2} more {...(entries ? { entries } : {})} />,
      );
      const { length } = all(container, ".home-entry");
      unmount();
      return length;
    };
    expect(dots()).toBe(0);
    expect(dots(true)).toBe(3);
  });
});

describe("the shape of the large thing of a part", () => {
  it("has the sentence's own line, and says once that it is loading", () => {
    const { container, getByRole } = render(<LeadBones long />);
    expect(getByRole("status")).toHaveTextContent("Loading");
    expect(getByRole("status")).toHaveAttribute("aria-busy", "true");
    const leads = all(container, ".home-lead");
    expect(leads.map((lead) => lead.textContent)).toEqual([SPACE, SPACE]);
    // The second line is for a narrow page alone.
    expect(leads.map((lead) => lead.className)).toEqual([
      "home-lead",
      "home-lead @2xl:hidden",
    ]);
  });

  it("has only the lines it is told of, and a finger's height for a link among its facts", () => {
    const shape = (element: ReactElement) => {
      const { container, unmount } = render(element);
      const facts = all(container, ".home-facts > *");
      const seen = {
        leads: all(container, ".home-lead").length,
        facts: facts.map((one) => one.classList.contains("@2xl:hidden")),
        tall: must(facts[0]).classList.contains("pointer-coarse:my-3.5"),
      };
      unmount();
      return seen;
    };
    const plain = { leads: 1, facts: [false], tall: false };
    expect(shape(<LeadBones />)).toEqual(plain);
    expect(shape(<LeadBones long />)).toEqual({ ...plain, leads: 2 });
    expect(shape(<LeadBones linked />)).toEqual({ ...plain, tall: true });
    expect(shape(<LeadBones manyFacts />)).toEqual({
      ...plain,
      facts: [false, true],
    });
  });
});
