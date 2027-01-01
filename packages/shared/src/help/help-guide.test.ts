import { describe, expect, it } from "vitest";
import { DEFAULT_ROLE_PERMISSIONS } from "../permissions.js";
import { ROLES } from "../roles.js";
import { sparkPlaceNeeds } from "../spark.js";
import { HELP_ASKED } from "./help-asked.js";
import { helpWords } from "./help-words.js";
import {
  HELP_ANSWERS,
  HELP_GROUPS,
  HELP_IS_CLOSE,
  HELP_TOPICS,
  helpNames,
  helpParts,
  helpTopic,
  isHelpForRole,
  searchHelp,
} from "./index.js";

/** The longest sentence of the guide: about two lines in Spark's panel. */
const SENTENCE_MAX = 130;

const textsOf = (topic: (typeof HELP_TOPICS)[number]): readonly string[] => [
  ...(topic.intro === undefined ? [] : [topic.intro]),
  ...topic.steps,
  ...(topic.note === undefined ? [] : [topic.note]),
];

describe("the help guide", () => {
  it("names each page once, by an id that fits an address and a source of an answer", () => {
    const ids = HELP_TOPICS.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
    expect(ids.filter((id) => id.length > 64)).toEqual([]);
    const titles = HELP_TOPICS.map(({ title }) => title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("finds a page by its id, and nothing by another word", () => {
    expect(helpTopic("upload-document")?.title).toBe(
      "Upload a customer's PO or another document",
    );
    expect(helpTopic("upload")).toBeUndefined();
    expect(helpTopic("constructor")).toBeUndefined();
  });

  it("has a page in every group, and a group for every page", () => {
    expect(new Set(HELP_TOPICS.map(({ group }) => group))).toEqual(
      new Set(HELP_GROUPS),
    );
  });

  it("finds every page by its title, its other wordings and the questions asked for it", () => {
    const wrong = HELP_TOPICS.flatMap(({ id, title, asks }) =>
      [title, ...asks, ...HELP_ASKED[id]].flatMap((wording) => {
        const best = searchHelp(wording)[0];
        const found =
          best !== undefined &&
          best.score >= HELP_ANSWERS &&
          best.topic.id === id;
        return found ? [] : [`${id}: ${wording} -> ${best?.topic.id ?? "-"}`];
      }),
    );
    expect(wrong).toEqual([]);
  });

  it("reads the last word as unfinished only for a search field", () => {
    expect(searchHelp("uplo", true)[0]?.topic.id).toBe("upload-document");
    expect(searchHelp("uplo")).toEqual([]);
  });

  it("offers no page that only has the time in common with a question", () => {
    // Two pages are asked for with "last month". Sales are on none.
    const offered = searchHelp(
      "How have sales moved over the last 12 months?",
    ).filter(({ score }) => score >= HELP_IS_CLOSE);
    expect(offered.map(({ topic }) => topic.id)).toEqual([]);
  });

  it("gives no two pages the same wording", () => {
    const owners = new Map<string, string>();
    const twice: string[] = [];
    for (const { id, title, asks } of HELP_TOPICS) {
      for (const wording of [title, ...asks, ...HELP_ASKED[id]]) {
        const key = [...helpWords(wording)].sort().join(" ");
        const owner = owners.get(key) ?? id;
        if (owner !== id) twice.push(`${wording}: ${owner} and ${id}`);
        owners.set(key, owner);
      }
    }
    expect(twice).toEqual([]);
  });

  it("names for each page only roles that may open the place it is done at", () => {
    const wrong = HELP_TOPICS.flatMap(({ id, page, section, roles }) => {
      const needs =
        page === null ? [] : sparkPlaceNeeds({ place: page, section });
      return (roles === "everyone" ? ROLES : roles)
        .filter((role) =>
          needs.some((need) => !DEFAULT_ROLE_PERMISSIONS[role].includes(need)),
        )
        .map((role) => `${id}: ${role} may not open ${page ?? ""}`);
    });
    expect(wrong).toEqual([]);
    expect(HELP_TOPICS.filter(({ roles }) => roles.length === 0)).toEqual([]);
  });

  it("says something on every page, in at most five short steps", () => {
    for (const topic of HELP_TOPICS) {
      expect(topic.steps.length, topic.id).toBeLessThanOrEqual(5);
      if (topic.steps.length === 0) {
        expect(topic.intro, topic.id).toBeDefined();
      }
      expect(topic.title, topic.id).toMatch(/^[A-Z][^.]*$/);
      for (const text of textsOf(topic)) {
        expect(text, topic.id).toMatch(/^[A-Z*].*\.$/s);
        // Pairs of marks: an odd one would turn the rest of the sentence into a name.
        expect(text.split("**").length % 2, text).toBe(1);
        const plain = text.replaceAll("**", "");
        const longest = plain
          .split(/(?<=[.?]) /)
          .map((sentence) => sentence.length)
          .reduce((most, length) => Math.max(most, length), 0);
        expect(longest, plain).toBeLessThanOrEqual(SENTENCE_MAX);
      }
    }
  });
});

describe("the page on the stock of an item", () => {
  it("says that Available includes what is on order, and where to see what is on hand", () => {
    const [, available, onHand] = helpTopic("item-stock")?.steps ?? [];
    expect(available).toBe("Read **Available**. It includes what is on order.");
    expect(onHand).toMatch(/^Press the item's number to see what is on hand\./);
  });
});

describe("isHelpForRole", () => {
  it("is everybody's page, or one of the roles that it names", () => {
    expect(isHelpForRole({ roles: "everyone" }, "WAREHOUSE")).toBe(true);
    const finance = { roles: ["FINANCE", "SUPPORT"] } as const;
    expect(isHelpForRole(finance, "SUPPORT")).toBe(true);
    expect(isHelpForRole(finance, "WAREHOUSE")).toBe(false);
  });
});

describe("helpParts and helpNames", () => {
  it("cuts a sentence into names and words, in their order", () => {
    expect(helpParts("Press **Save**, then **Send**.")).toEqual([
      { text: "Press ", name: false },
      { text: "Save", name: true },
      { text: ", then ", name: false },
      { text: "Send", name: true },
      { text: ".", name: false },
    ]);
    expect(helpParts("**Mock AI** wrote it.")[0]).toEqual({
      text: "Mock AI",
      name: true,
    });
    expect(helpParts("Nothing here.")).toEqual([
      { text: "Nothing here.", name: false },
    ]);
  });

  it("collects the names of a page once each, from all of its text", () => {
    expect(
      helpNames({
        intro: "Open **Orders**.",
        steps: ["Press **Save**.", "Press **Save** again."],
        note: "**Undo** takes it back.",
      }),
    ).toEqual(["Orders", "Save", "Undo"]);
    expect(helpNames({ steps: [] })).toEqual([]);
  });
});
