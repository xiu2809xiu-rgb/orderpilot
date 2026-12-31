import {
  HELP_ANSWERS,
  isHelpForRole,
  ROLES,
  searchHelp,
} from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { sessionFor } from "@/test/fixtures";
import { HOW_TO, suggestionsFor } from "./suggestions";

beforeAll(async () => {
  await i18n.loadNamespaces("directions-spark");
});

describe("the questions Spark offers", () => {
  it.each(ROLES)(
    "have one for %s about its own work, and the help guide answers it",
    (role) => {
      const question = i18n.t(`directions-spark:empty.howTo.${HOW_TO[role]}`);
      const [best] = searchHelp(question);
      expect(best?.topic.id, question).toBe(HOW_TO[role]);
      expect(best?.score).toBeGreaterThanOrEqual(HELP_ANSWERS);
      expect(best && isHelpForRole(best.topic, role)).toBe(true);
    },
  );

  it("are the lookups too for a role that may read orders, the last by whether the person may upload", () => {
    expect(suggestionsFor(sessionFor("WAREHOUSE"), false)).toEqual([
      "stock",
      "waiting",
      "howTo.pack-order",
      "open",
    ]);
    expect(suggestionsFor(sessionFor("SUPPORT"), true)).toEqual([
      "stock",
      "waiting",
      "howTo.upload-document",
      "uploads",
    ]);
    // A System admin works on no order.
    expect(suggestionsFor(sessionFor("SYSTEM_ADMIN"), false)).toEqual([
      "howTo.disable-user",
    ]);
  });

  it("are none before somebody is signed in", () => {
    expect(suggestionsFor(null, false)).toEqual([]);
  });
});
