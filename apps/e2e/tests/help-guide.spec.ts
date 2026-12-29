import { readFile } from "node:fs/promises";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import {
  HELP_TOPICS,
  helpNames,
  isHelpForRole,
  ROLE_LABELS,
  ROLES,
  type Role,
} from "@orderpilot/shared";
import {
  expect,
  HELP_WALKS,
  HelpWalker,
  signInAs,
  test,
} from "../src/index.js";

// Every page of the help guide is followed in the app as it is written, and
// each name in it has to stand where the page says (#732, ADR 0127). Whoever
// renames or moves a button changes the page of the guide with it: the page in
// packages/shared/src/help, and its walk in apps/e2e/src/help-walks.

const ROOT = path.resolve(import.meta.dirname, "../../..");

/** Whether the name stands in the text as words of its own, not as a part of a longer word. */
function standsIn(text: string, name: string): boolean {
  const parts = text.split(name);
  return parts
    .slice(1)
    .some((after, at) => !/\w$/.test(parts[at] ?? "") && !/^\w/.test(after));
}

/** What went wrong, on one line: the first lines of the report without its colours. */
const inOneLine = (error: unknown): string =>
  stripVTControlCharacters(String(error))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, 6)
    .join(" | ");

test("a page is followed by a role it is for, and what is not looked at here stands in the test that shows it", async () => {
  const problems: string[] = [];
  for (const topic of HELP_TOPICS) {
    const { as, elsewhere = {} } = HELP_WALKS[topic.id];
    if (!isHelpForRole(topic, as)) {
      problems.push(`${topic.id}: is not for ${ROLE_LABELS[as]}`);
    }
    const names = helpNames(topic);
    for (const [file, shown] of Object.entries(elsewhere)) {
      const text = await readFile(path.join(ROOT, file), "utf8");
      for (const name of shown) {
        if (!names.includes(name)) {
          problems.push(`${topic.id}: does not name "${name}"`);
        }
        if (!standsIn(text, name)) {
          problems.push(`${topic.id}: ${file} does not show "${name}"`);
        }
      }
    }
  }
  expect(problems).toEqual([]);
});

const walksOf = (role: Role) =>
  HELP_TOPICS.filter(({ id }) => HELP_WALKS[id].as === role);

for (const role of ROLES.filter((one) => walksOf(one).length > 0)) {
  test(`the help guide can be followed word for word: ${ROLE_LABELS[role]}`, async ({
    page,
  }, info) => {
    test.setTimeout(300_000);
    // A sign-in of its own: uploads and conversations belong to it. A demo
    // sign-in may not change a role, so the System admin comes with a password.
    const by = role === "SYSTEM_ADMIN" ? "password" : "demo";
    await signInAs(page, role, { fresh: true, by });
    // What is not there is said soon, and the walk goes on with the next page.
    page.setDefaultTimeout(8_000);
    page.setDefaultNavigationTimeout(30_000);
    const walker = new HelpWalker(page);
    const problems: string[] = [];
    for (const topic of walksOf(role)) {
      const { go, elsewhere = {} } = HELP_WALKS[topic.id];
      const elsewhereToo = Object.values(elsewhere).flat();
      let stuck = false;
      try {
        await page.goto("/");
        await go?.(walker);
      } catch (error) {
        stuck = true;
        problems.push(`${topic.id}: ${inOneLine(error)}`);
        await page.screenshot({ path: info.outputPath(`${topic.id}.png`) });
      }
      const met = walker.takeMet();
      const left = helpNames(topic).filter(
        (name) => !met.has(name) && !elsewhereToo.includes(name),
      );
      if (!stuck && left.length > 0) {
        problems.push(`${topic.id}: nobody looked for ${left.join(", ")}`);
      }
    }
    expect(problems).toEqual([]);
  });
}
