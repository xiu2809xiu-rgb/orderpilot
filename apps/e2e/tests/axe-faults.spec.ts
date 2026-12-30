import type { Locator, Page } from "@playwright/test";
import {
  axeFaults,
  expect,
  expectNoAxeFaults,
  signInAs,
  test,
} from "../src/index.js";
import { withoutAnswer, wordsIn } from "../src/judged-words.js";

// Issue #737: what the one helper that runs axe (src/axe.ts) has to see. For
// weeks axe was silent about words in tables, in dialogs and below the first
// screen, because it says little or nothing of words that it cannot judge. Each
// test here spoils one thing and expects to be told of it.

const LAPTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

/** Too pale on either theme's ground. */
const PALE = "rgb(128 128 128 / 0.35)";

const makePale = (words: Locator) =>
  words.evaluate((el, colour) => {
    (el as HTMLElement).style.setProperty("color", colour, "important");
  }, PALE);

/** The one thing wrong is the colour of words, in each of these places. */
function expectTooPale(faults: readonly string[], ...places: string[]) {
  expect(faults).toHaveLength(1);
  for (const words of ["axe finds color-contrast", ...places]) {
    expect(faults[0]).toContain(words);
  }
}

test.describe("Words in the app's own parts", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`in the ${colorScheme} theme`, () => {
      test.use({ colorScheme });

      test("in a list, on the first screen, below it, and in the bar over it", async ({
        page,
      }) => {
        await signInAs(page, "SUPPORT");
        await page.goto("/orders?source=sample");
        const numbers = page.getByRole("link", { name: /^SO-\d{4}$/ });
        const first = numbers.first();
        const last = numbers.last();
        await expect(first).toBeVisible();
        expect(await axeFaults(page)).toEqual([]);

        // A chosen row has a light of its own, and some words are under the bar
        // now, which is not a fault of theirs.
        const row = page.locator("main tbody tr").first();
        await row.getByRole("checkbox").click();
        const ticked = page.getByText("1 ticked");
        await expect(ticked).toBeVisible();
        expect(await axeFaults(page)).toEqual([]);

        const box = await last.boundingBox();
        expect(box?.y).toBeGreaterThan(LAPTOP.height);
        for (const words of [first, last, ticked]) await makePale(words);
        expectTooPale(
          await axeFaults(page),
          await first.innerText(),
          await last.innerText(),
          await ticked.innerText(),
        );
      });
    });
  }

  test("in a dialog, down to the end of its list", async ({ page }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/orders");
    await expect(page.locator("main")).toBeVisible();
    await page.keyboard.press("Control+K");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    const last = palette.getByRole("option").last();
    await expect(last).toBeAttached();
    const inside = "[role=dialog]";
    expect(await axeFaults(page, { inside })).toEqual([]);
    await expect(last).not.toBeInViewport();
    const id = (await last.getAttribute("id")) ?? "no id";
    await makePale(last);
    // Its id: axe leaves the words out of an entry with this many attributes.
    expectTooPale(await axeFaults(page, { inside }), id);

    // axe judges the words typed into a field, and an empty one by its room.
    await palette.getByRole("combobox").fill("SO-0006");
    await expect(
      palette.getByRole("option", { name: /SO-0006/ }),
    ).toBeVisible();
    expect(await axeFaults(page, { inside })).toEqual([]);
  });

  test("in a strip that a phone has to push along", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await signInAs(page, "SUPPORT");
    await page.goto("/orders/SO-0006");
    const last = page.locator(".jr[data-size='full'] .jr-label").last();
    await expect(last).toBeVisible();
    expect(await axeFaults(page)).toEqual([]);
    const box = await last.boundingBox();
    expect(box?.x).toBeGreaterThan(PHONE.width);
    await makePale(last);
    // The place, because a word that is explained stands in an element of its own.
    expectTooPale(await axeFaults(page), ".jr-label");
  });

  test.describe("on a touch screen", () => {
    test.use({ hasTouch: true, isMobile: true, viewport: LAPTOP });

    test("beside a small button that has room for a finger", async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT");
      await page.goto("/orders");
      const role = page.locator(".dx-person .truncate").last();
      const button = page.locator(".dx-person-dot");
      await expect(button).toBeVisible();
      // The room lies over the middle of the word, which is where axe asks. To
      // axe it is a square, although it is drawn round.
      const words = await role.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const { left, right, top, bottom } = range.getBoundingClientRect();
        return { x: (left + right) / 2, y: (top + bottom) / 2 };
      });
      const over = await button.evaluate((el, { x, y }) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return left < x && x < right && top < y && y < bottom;
      }, words);
      expect(over).toBe(true);
      expect(await axeFaults(page)).toEqual([]);
      await makePale(role);
      expectTooPale(await axeFaults(page), await role.innerText());
    });
  });
});

test.describe("On a page made up for it", () => {
  /** A plain page with this on it. What is `pale` has 1.6 to 1. */
  const show = (page: Page, body: string, css = "") =>
    page.setContent(`<!doctype html>
      <html lang="en">
        <head>
          <title>Made up</title>
          <style>
            body { margin: 0; background: #fff; color: #222; font: 16px/1.5 sans-serif }
            .pale { color: #ccc }
            ${css}
          </style>
        </head>
        <body>${body}</body>
      </html>`);

  test("one character and a sign are words too", async ({ page }) => {
    await show(page, `<p>Seven</p><p>7</p><p>≠</p>`);
    expect(await axeFaults(page)).toEqual([]);
    await show(page, `<p>Seven</p><p class="pale">7</p><p class="pale">≠</p>`);
    expectTooPale(await axeFaults(page), ">7<", ">≠<");
    await expect(expectNoAxeFaults(page, "body")).rejects.toThrow(
      "color-contrast",
    );
  });

  for (const [where, body] of [
    [
      "on a gradient",
      `<p style="background: linear-gradient(#fff, #eee)">Words</p>`,
    ],
    [
      "under something empty",
      `<div style="position: relative">
        <p>Words</p>
        <i style="position: absolute; inset: 0"></i>
      </div>`,
    ],
    [
      "partly under something",
      `<div style="position: relative; width: 60px">
        <p>Words over more than one line</p>
        <i style="position: absolute; inset: 0 0 auto; height: 40px"></i>
      </div>`,
    ],
    [
      "out of sight in a box on a gradient",
      `<div style="background: linear-gradient(#fff, #eee)">
        <div tabindex="0" style="width: 200px; overflow: auto">
          <p style="width: 600px; text-align: right">Words</p>
        </div>
      </div>`,
    ],
  ] as const) {
    test(`words ${where} are a fault, because nobody knows how they read`, async ({
      page,
    }) => {
      await show(page, body);
      expect(await axeFaults(page)).toEqual([
        expect.stringContaining("axe cannot judge color-contrast"),
      ]);
    });
  }

  const MANY = "<p>One of many lines</p>".repeat(60);
  /** Words that nobody can bring into sight. */
  const CUT_OFF = `<div style="width: 200px; overflow: hidden">
    <p class="cut" style="margin-left: 300px">Cut off</p>
  </div>`;
  for (const [where, around] of [
    [
      "below the first screen, past a bar that stays at its foot",
      (words: string) => `<main style="height: 100vh; overflow: auto">
        ${MANY}${words}
        <div style="position: sticky; bottom: 0; background: #fff; padding: 20px">
          <button>Save</button>
        </div>
      </main>`,
    ],
    [
      "below the first screen of a page that scrolls by itself",
      (words: string) => MANY + words,
    ],
    [
      "in a long list in an open panel with round corners",
      (
        words: string,
      ) => `<p>Beside</p><div style="position: fixed; overflow: hidden">
        <div tabindex="0" style="height: 200px; overflow: hidden auto">${MANY}${words}</div>
      </div>`,
    ],
    [
      "in a wide table in such a panel",
      (
        words: string,
      ) => `<p>Beside</p><div style="position: fixed; overflow: hidden; width: 200px">
        <div tabindex="0" style="overflow: auto hidden">
          <table style="width: 3000px"><tr>
            <td>These lie under the last cell</td>
            <td style="text-align: right">${words}</td>
            <td style="position: sticky; right: 0; background: #fff">Stays in place</td>
          </tr></table>
        </div>
      </div>`,
    ],
    [
      // Two lines, one on each side of where the part around the box ends.
      "over two lines in a wide row of a part that folds away",
      (words: string) => `<div style="display: grid; width: 200px">
        <div style="overflow: hidden">
          <div tabindex="0" style="overflow: auto">
            <div style="display: flex; width: 240px">
              <p style="flex: 0 0 180px">Beside</p>
              <div style="flex: 0 0 60px">${words}</div>
            </div>
          </div>
        </div>
      </div>`,
    ],
  ] as const) {
    test(`words out of sight ${where} are judged`, async ({ page }) => {
      await show(page, around("<p>The last line</p>"));
      expect(await axeFaults(page)).toEqual([]);
      await show(page, around(`<p class="pale">The last line</p>`));
      expectTooPale(await axeFaults(page), "The last line");
    });
  }

  test("words that axe says nothing of are a fault, but for those that nobody has to read", async ({
    page,
  }) => {
    // The second lies in one box that cuts off, and outside another.
    await show(
      page,
      `${CUT_OFF}
      <div style="width: 200px; overflow: hidden">
        <p style="margin-left: 300px; width: 200px; overflow: hidden">So is this</p>
      </div>`,
    );
    expect(await axeFaults(page)).toEqual([
      'axe says nothing of the colour of <p class="cut"> "Cut off"; <p class=""> "So is this"',
    ]);
    // Not drawn, for a screen reader alone, not to be used now, and a sign by itself.
    await show(
      page,
      `<p>Words</p>
      <p hidden>Later</p>
      <p style="opacity: 0">Later</p>
      <p style="visibility: hidden">Later</p>
      <p class="pale" style="position: absolute; clip-path: inset(50%)">Heard</p>
      <button class="pale" disabled>Save</button>
      <button class="pale" aria-disabled="true">Send</button>
      <label class="pale">Name <input disabled></label>
      <p class="pale" inert>Not yet</p>
      <p class="pale">*</p>`,
    );
    expect(await axeFaults(page)).toEqual([]);
  });

  test("the name of a group does not count once all that it names is off", async ({
    page,
  }) => {
    const named = (second: string) => `
      <div class="around">
        <p id="name">What is <b>this file</b>?</p>
      </div>
      <div role="group" aria-labelledby="name" aria-disabled="true"></div>
      <div role="group" aria-labelledby="name" ${second}></div>`;
    // Too pale, and axe is silent: nobody can answer the question now.
    const pale = "#name { color: #ccc }";
    await show(page, named(`aria-disabled="true"`), pale);
    expect(await axeFaults(page)).toEqual([]);
    await show(page, named(""), pale);
    expectTooPale(await axeFaults(page), "What is", "<b>this file</b>");
    // Out of everybody's reach, so that axe is silent for another reason.
    const cutOff = `.around { width: 200px; overflow: hidden }
      #name { margin-left: 300px }`;
    await show(page, named(""), cutOff);
    expect(await axeFaults(page)).toEqual([
      'axe says nothing of the colour of <p class=""> "What is this file?"; <b class=""> "this file"',
    ]);
  });

  test("a message that comes or goes while axe looks does not count", async ({
    page,
  }) => {
    await show(
      page,
      `<p>Stays</p><p id="goes">Saving</p><p id="comes" hidden>Saved</p>`,
    );
    const words = await wordsIn(page, "body");
    await page.evaluate(() => {
      document.querySelector("#goes")?.remove();
      document.querySelector("#comes")?.removeAttribute("hidden");
    });
    expect(await withoutAnswer(words, [])).toEqual(['<p class=""> "Stays"']);
  });

  test("words drawn in a gradient pass only where a test measures it", async ({
    page,
  }) => {
    const drawn = (name: string, size: number) =>
      `<p class="${name}" style="font-size: ${String(size)}px; color: transparent;
        background: linear-gradient(#222, #444) text">Words</p>`;
    await show(page, drawn("kit-gradient-text", 32));
    expect(await axeFaults(page)).toEqual([]);
    // tokens.test.ts holds the headlines at 3 to 1, which is too little for small words.
    for (const other of [drawn("kit-gradient-text", 16), drawn("new", 32)]) {
      await show(page, other);
      expect(await axeFaults(page)).toEqual([
        expect.stringContaining("axe cannot judge color-contrast"),
      ]);
    }
  });

  test("a box that no key can reach is a fault", async ({ page }) => {
    await show(
      page,
      `<div style="height: 200px; overflow: hidden auto">${MANY}</div>`,
    );
    expect(await axeFaults(page)).toEqual([
      expect.stringContaining("axe finds scrollable-region-focusable"),
    ]);
  });

  test("what floats over the page is judged, and what lies under it too", async ({
    page,
  }) => {
    const over = (ground: string, message: string, colour = "#fff") => `
      <p>Beside</p>
      <p class="${ground}">Under the message</p>
      <div style="position: fixed; inset: 0 auto auto 0; background: ${colour}">
        <p>And</p>
        <p class="${message}">The message itself</p>
      </div>`;
    await show(page, over("", ""));
    expect(await axeFaults(page)).toEqual([]);
    await show(page, over("", "pale"));
    expectTooPale(await axeFaults(page), "The message itself");
    await show(page, over("pale", ""));
    expectTooPale(await axeFaults(page), "Under the message");
    await show(page, over("", "", "linear-gradient(#fff, #eee)"));
    expect(await axeFaults(page)).toEqual([
      expect.stringContaining("axe cannot judge color-contrast"),
    ]);
  });

  test("the light under the pointer counts, below the first screen too", async ({
    page,
  }) => {
    await show(
      page,
      `<main style="height: 100vh; overflow: auto" tabindex="0">
        ${MANY}<p class="row">Words</p>
      </main>`,
      `.row { color: #666 } .row:hover { background: #bbb }`,
    );
    const inside = ".row";
    expect(await axeFaults(page, { inside })).toEqual([]);
    const underThePointer = page.getByText("Words");
    expectTooPale(await axeFaults(page, { inside, underThePointer }), "Words");
    // The page is pushed along for it, and its first words are out of sight.
    expect(await axeFaults(page, { underThePointer })).toEqual([
      expect.stringContaining("axe finds color-contrast"),
      expect.stringContaining("axe cannot judge color-contrast"),
    ]);
  });

  test("what an open dialog keeps from everybody does not count, and the dialog does", async ({
    page,
  }) => {
    const behind = (mark: string, words: string) => `
      <main ${mark}>
        <p style="background: linear-gradient(#fff, #eee)">Behind</p>
        ${CUT_OFF}
      </main>
      <div role="dialog" aria-label="Open"><p class="${words}">In front</p></div>`;
    const away = `aria-hidden="true" data-aria-hidden="true"`;
    await show(page, behind(away, ""));
    expect(await axeFaults(page)).toEqual([]);
    await show(page, behind(away, "pale"));
    expectTooPale(await axeFaults(page), "In front");
    await show(page, behind("", ""));
    expect(await axeFaults(page)).toEqual([
      expect.stringContaining("axe cannot judge color-contrast"),
      expect.stringContaining("axe says nothing of"),
    ]);
    // Nor does what stands outside the part that was asked about.
    expect(await axeFaults(page, { inside: "[role=dialog]" })).toEqual([]);
  });

  test("a message under an open dialog's dark sheet does not count, and one in the dialog does", async ({
    page,
  }) => {
    const over = (mark: string, ground = "#fff") => `
      <main ${mark}><p>Behind</p></main>
      <div style="position: fixed; bottom: 0">
        <p aria-live="polite">Saved</p>
        <p aria-live="polite" class="cut">Sent</p>
      </div>
      <div style="position: fixed; inset: 0; background: rgb(0 0 0 / 0.5)"></div>
      <div role="dialog" aria-label="Open" style="position: fixed; inset: 0 0 auto; background: ${ground}">
        <p aria-live="polite">Sending</p>
      </div>`;
    // Radix leaves out what a screen reader is to hear, so it stays unmarked.
    const css = `.cut { width: 1px; overflow: hidden; text-indent: 9px }`;
    const away = `aria-hidden="true" data-aria-hidden="true"`;
    await show(page, over(away), css);
    expect(await axeFaults(page)).toEqual([]);
    await show(page, over(""), css);
    expect(await axeFaults(page)).toEqual([
      expect.stringMatching(/cannot judge color-contrast.*Saved/),
      expect.stringMatching(/says nothing of.*Sent/),
    ]);
    await show(page, over(away, "linear-gradient(#fff, #eee)"), css);
    expect(await axeFaults(page)).toEqual([
      expect.stringMatching(/cannot judge color-contrast.*Sending/),
    ]);
  });

  test("a broken rule counts outside the part that was asked about", async ({
    page,
  }) => {
    await show(page, `<p id="part">Words</p><p class="pale">Beside</p>`);
    expectTooPale(await axeFaults(page, { inside: "#part" }), "Beside");
  });

  test("buttons may stand in what a screen reader misses only while a menu is open", async ({
    page,
  }) => {
    await show(
      page,
      `<main aria-hidden="true" data-aria-hidden="true"><button>Behind</button></main>
      <div role="menu" aria-label="Open"><p role="menuitem" tabindex="0">Choose</p></div>`,
    );
    expect(await axeFaults(page, { menuOpen: true })).toEqual([]);
    expect(await axeFaults(page)).toEqual([
      expect.stringContaining("axe finds aria-hidden-focus"),
    ]);
  });

  test("a long list may do without a stop for Tab only while it is open", async ({
    page,
  }) => {
    await show(
      page,
      `<div role="listbox" aria-label="Open" style="height: 100px; overflow: hidden auto">
        ${'<p role="option" aria-selected="false" tabindex="-1">One of many</p>'.repeat(20)}
      </div>`,
    );
    const inside = "[role=listbox]";
    expect(await axeFaults(page, { inside, menuOpen: true })).toEqual([]);
    expect(await axeFaults(page, { inside })).toEqual([
      expect.stringContaining("axe cannot judge scrollable-region-focusable"),
    ]);
  });

  test("buttons too small to press are a fault, but for the marks over a document's page", async ({
    page,
  }) => {
    const small = (each: string) =>
      show(
        page,
        `<button aria-label="One" ${each}></button>
        <button aria-label="Two" ${each}></button>`,
        `button { width: 12px; height: 12px; padding: 0; border: 0 }`,
      );
    await small("");
    expect(await axeFaults(page)).toEqual([
      expect.stringContaining("axe finds target-size"),
    ]);
    // Out of the way of Tab, axe asks whether it is meant to be pressed at all.
    await small(`tabindex="-1"`);
    expect(await axeFaults(page)).toEqual([
      expect.stringContaining("axe cannot judge target-size"),
    ]);
    await small(`tabindex="-1" class="dx-box"`);
    expect(await axeFaults(page)).toEqual([]);
  });

  test("a list that is not open does not pass unseen", async ({ page }) => {
    await show(page, `<p>Words</p>`);
    await expect(axeFaults(page, { inside: "[role=listbox]" })).rejects.toThrow(
      "[role=listbox]",
    );
  });

  test("the page is left as it was", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await show(
      page,
      `<main style="height: 100vh; overflow: auto">
        <p style="position: sticky; top: 0">Head</p>
        <p style="height: 1200px">Words</p>
        <div class="sr-edges" style="opacity: 0.5">Marks</div>
        <div class="df-bar">Bar</div>
        <div id="around" style="width: 180px; overflow: hidden">
          <div id="box" tabindex="0" style="width: 200px; overflow: auto hidden">
            <p style="width: 600px">Words</p>
          </div>
        </div>
      </main>
      <div id="message" style="position: fixed; inset: 0 0 auto; background: #fff">Message</div>`,
      `.df-bar { position: relative }
       .df-bar::before { content: ""; position: absolute; inset: 0; z-index: -1; background: #fafafa }`,
    );
    const asItStands = (push = 0) =>
      page.evaluate((by) => {
        const at = (name: string) => document.querySelector(name);
        const boxes = [at("main"), at("#around"), at("#box")];
        for (const box of boxes) box?.scrollBy(by, by);
        return {
          window: [window.innerWidth, window.innerHeight],
          sheets: document.styleSheets.length,
          pushed: boxes.map((box) => [box?.scrollLeft, box?.scrollTop]),
          styles: [...document.querySelectorAll<HTMLElement>("*")].map(
            (el) => el.style.cssText,
          ),
        };
      }, push);
    const before = await asItStands(15);
    expect(before.pushed).toEqual([
      [0, 15],
      [15, 0],
      [15, 0],
    ]);
    expect(await axeFaults(page)).toEqual([]);
    expect(await asItStands()).toEqual(before);
  });
});
