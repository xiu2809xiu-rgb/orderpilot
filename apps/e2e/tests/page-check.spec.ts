import { checkPage, expect, signInAs, test } from "../src/index.js";

// Issue #376: the shell scrolls inside its main panel, so a page that is too
// wide for it leaves the document as wide as the window. The page check measured
// the document only, and such a page passed. Here a page is made too wide at one
// of the two sizes, and the check has to tell of that one.

const TOO_WIDE = [
  // Of the window. Beside the side panel a page has less room than that.
  { at: "1440 by 900", atLeast: "85vw" },
  { at: "390 by 844", atLeast: "500px" },
];

for (const { at, atLeast } of TOO_WIDE) {
  test(`the page check tells of a page that is too wide for the main panel at ${at}`, async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/settings");
    await checkPage(page);

    await page.locator("main").evaluate((main, minWidth) => {
      const wide = main.appendChild(document.createElement("div"));
      wide.style.minWidth = minWidth;
      // A box without a height makes nothing scroll.
      wide.style.height = "1px";
    }, atLeast);
    const said = await checkPage(page).then(() => "nothing", String);
    const lines = said.split("\n").filter((line) => line.includes("sideways"));
    expect(lines).toEqual([
      expect.stringContaining(`at ${at}: the main panel scrolls sideways`),
    ]);
  });
}

// The check waits until every change of style has run, because a page that is
// still on its way measures wrong. What changes in a closed fold stays in the
// browser's list for as long as the fold is closed, and the check waited with it
// until its time was over (#829).
test("the page check does not wait for what changed in a closed fold", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT");
  await page.goto("/settings");
  const inside = page.locator("main details:not([open]) > summary + *").first();
  await expect(inside).toBeAttached();
  const listed = await inside.evaluate(async (element) => {
    const margin = () => getComputedStyle(element).marginTop;
    // Asked for twice, as the page's own code and axe do: a style that nobody
    // read before has nothing to change from.
    margin();
    element.style.marginTop = "1px";
    margin();
    await new Promise((drawn) =>
      requestAnimationFrame(() => requestAnimationFrame(drawn)),
    );
    return element.getAnimations().map(({ playState }) => playState);
  });
  // What the browser does, without which the next line would show nothing.
  expect(listed).toEqual(["finished"]);
  await checkPage(page);
});
