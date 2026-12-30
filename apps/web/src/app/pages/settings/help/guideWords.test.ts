import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  HELP_TERMS,
  HELP_TOPICS,
  helpNames,
  ROLE_LABELS,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { GLOSSARY_KEYS } from "@/components/common/glossary";
import { MAX_SOURCE_BYTES } from "@/lib/pictures/prepare-picture";

// The help guide is written in the shared package, which has no word files. It
// is held here to the words this app really shows: whoever renames a button
// finds the page of the guide that still has the old name.

const LOCALES = path.join(import.meta.dirname, "../../../../locales");
const files = readdirSync(path.join(LOCALES, "en")).map((name) => ({
  name,
  words: JSON.parse(
    readFileSync(path.join(LOCALES, "en", name), "utf8"),
  ) as unknown,
}));

function textsOf(node: unknown): string[] {
  if (typeof node === "string") return [node];
  return typeof node === "object" && node !== null
    ? Object.values(node).flatMap(textsOf)
    : [];
}

const texts = new Set(files.flatMap(({ words }) => textsOf(words)));
/** What stands before the first value in a text, and after its last: "Open tasks:" of "Open tasks: {{count}}", "See all" of "See all ({{count}})". */
const ends = new Set(
  Array.from(texts, (text) => {
    const parts = text.split(/\{\{[^}]*\}\}/);
    return parts.length > 1 ? [parts[0], parts.at(-1)] : [];
  })
    .flat()
    .map((part) => part?.replace(/\($/, "").trim())
    .filter((part) => part !== undefined && part !== ""),
);
const isOnScreen = (name: string): boolean =>
  texts.has(name) ||
  ends.has(name) ||
  Object.values(ROLE_LABELS).some((label) => label === name);

describe("the names of things in the help guide", () => {
  it("stand in this app letter by letter", () => {
    const gone = HELP_TOPICS.flatMap((topic) =>
      helpNames(topic)
        .filter((name) => !isOnScreen(name))
        .map((name) => `${topic.id}: ${name}`),
    );
    expect(gone).toEqual([]);
  });

  it("would be missed if one were renamed", () => {
    expect(isOnScreen("Raise the SPR")).toBe(true);
    expect(isOnScreen("Raise the SPR now")).toBe(false);
    expect(isOnScreen("raise the SPR")).toBe(false);
  });
});

describe("what else the help guide says of this app", () => {
  it("is the glossary of Settings, word for word, where Spark explains a word", () => {
    const components = files.find(({ name }) => name === "components.json");
    const { glossary } = components?.words as {
      glossary: Record<string, object>;
    };
    expect(HELP_TERMS).toEqual(
      GLOSSARY_KEYS.map((id) => ({ id, ...glossary[id] })),
    );
  });

  it("is the largest picture that may be chosen", () => {
    const picture = HELP_TOPICS.find(({ id }) => id === "picture");
    expect(
      `${picture?.steps.join(" ") ?? ""} ${picture?.note ?? ""}`,
    ).toContain(`less than ${String(MAX_SOURCE_BYTES / 1024 / 1024)} MB`);
  });

  it("is that there is one language", () => {
    expect(readdirSync(LOCALES)).toEqual(["en"]);
  });
});
