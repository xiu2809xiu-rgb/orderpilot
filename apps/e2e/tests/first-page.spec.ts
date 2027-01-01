import type { Page, Request, Route } from "@playwright/test";
import { apiPath, authRoutes } from "@orderpilot/shared";
import { endSession } from "../src/ended-sessions.js";
import { checkPage, expect, signInAs, test, untilQuiet } from "../src/index.js";

// On a slow network a person waits for the first page, so what that page needs
// comes first, and what the shell fetches ahead comes after it (ADR 0139). Each
// test here holds the page's own file back and looks at the rest meanwhile.

const HOME = "HomeScreen";
const SIGN_IN = "LoginPage";
const WHO_IS_IT = apiPath(authRoutes.me.path);

/** What is fetched before anybody asks for it, by the names of its files. */
const AHEAD = [
  "AdminNotices",
  "AvailabilityPicker",
  "CommandPalette",
  "SessionEndedDialog",
  "dropdown-menu",
  "popover",
  "sheet",
];

/** Holds back what the page asks for at such an address, until the test lets it have the answer. */
async function hold(
  page: Page,
  address: string,
  answer = (route: Route) => route.continue(),
): Promise<() => void> {
  let letItCome: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    letItCome = resolve;
  });
  await page.route(address, async (route) => {
    await held;
    await answer(route);
  });
  return letItCome;
}

const addressOf = (name: string) => `**/assets/${name}-*.js`;
const holdFile = (page: Page, name: string) => hold(page, addressOf(name));

const isFile = (name: string) => (request: Request) =>
  new URL(request.url()).pathname.startsWith(`/assets/${name}-`);
const asksWhoItIs = (request: Request) =>
  new URL(request.url()).pathname === WHO_IS_IT;

/** The names of the script files that the page asks for from now on. */
function filesOf(page: Page): Set<string> {
  const names = new Set<string>();
  page.on("request", (request) => {
    // The build puts eight letters or digits after the name.
    const name = /\/assets\/(.+)-[\w-]{8}\.js$/.exec(request.url())?.[1];
    if (name) names.add(name);
  });
  return names;
}

/** What the page asks the server from now on. */
function questionsOf(page: Page): string[] {
  const questions: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) questions.push(pathname);
  });
  return questions;
}

const shell = (page: Page) =>
  page.getByRole("navigation", { name: "Main navigation" });
const placeholder = (page: Page) => page.locator("main .dx-skeleton");
const greeting = (page: Page) =>
  page.getByRole("heading", {
    level: 1,
    name: /^Good (morning|afternoon|evening), /,
  });

/** Notes whether the sign-in page is ever drawn, however short. Call it before the first `goto`. */
async function watchForSignIn(page: Page): Promise<() => Promise<boolean>> {
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector(".signin-ground")) {
        document.documentElement.dataset.sawSignIn = "";
      }
    }).observe(document, { childList: true, subtree: true });
  });
  return () =>
    page.evaluate(() => "sawSignIn" in document.documentElement.dataset);
}

test.describe("while Home is on its way", () => {
  test("nothing is fetched ahead, and all of it once Home is there", async ({
    page,
  }) => {
    // An approver, because only their bell has a part of its own.
    await signInAs(page, "APPROVER");
    const files = filesOf(page);
    const ahead = () => AHEAD.filter((name) => files.has(name));
    const letHomeCome = await holdFile(page, HOME);
    await page.goto("/");
    await expect(shell(page)).toBeVisible();
    // The live updates wait for an idle moment and for nothing else.
    await expect.poll(() => files.has("LiveUpdates")).toBe(true);
    await untilQuiet(page, { but: isFile(HOME) });
    expect(ahead()).toEqual([]);

    letHomeCome();
    await expect(greeting(page)).toBeVisible();
    await expect.poll(ahead).toEqual(AHEAD);
    await checkPage(page);
  });

  test("its words are asked for as well", async ({ page }) => {
    await signInAs(page, "SUPPORT");
    const files = filesOf(page);
    const letHomeCome = await holdFile(page, HOME);
    await page.goto("/");
    await expect.poll(() => files.has("directions-home")).toBe(true);
    await expect(placeholder(page)).toBeVisible();

    letHomeCome();
    await expect(greeting(page)).toBeVisible();
  });

  test("the palette, the menus, Spark and the theme switch work", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await holdFile(page, HOME);
    await page.goto("/");
    await expect(shell(page)).toBeVisible();

    await test.step("Control K opens the palette", async () => {
      await page.keyboard.press("Control+k");
      const palette = page.getByRole("dialog", { name: "Command palette" });
      await expect(palette).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(palette).toHaveCount(0);
    });

    await test.step("a press opens the account menu", async () => {
      await page.getByRole("button", { name: /^Account menu/ }).click();
      const signOut = page.getByRole("menuitem", { name: "Sign out" });
      await expect(signOut).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(signOut).toHaveCount(0);
    });

    await test.step("Tab and Enter open the bell", async () => {
      const bell = page.getByRole("button", { name: /^Notifications/ });
      for (let n = 0; n < 60; n += 1) {
        if (await bell.evaluate((el) => el === document.activeElement)) break;
        await page.keyboard.press("Tab");
      }
      await expect(bell).toBeFocused();
      await page.keyboard.press("Enter");
      const list = page.getByRole("heading", { name: "Notifications" });
      await expect(list).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(list).toHaveCount(0);
    });

    await test.step("a press opens Spark", async () => {
      await page.getByRole("button", { name: "Spark", exact: true }).click();
      const spark = page.getByRole("dialog", { name: "Spark" });
      await expect(spark).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(spark).toHaveCount(0);
    });

    await test.step("a press turns the page dark", async () => {
      await page
        .locator(".dx-bar")
        .getByRole("switch", { name: "Light theme" })
        .click();
      await expect(page.locator("html.dark")).toHaveCount(1);
    });
    await expect(placeholder(page)).toBeVisible();
  });

  test("a session that ends says so", async ({ page }) => {
    await signInAs(page, "SUPPORT");
    await holdFile(page, HOME);
    // The app hears who is signed in, and after that the server takes no more.
    await page.route(
      `**${WHO_IS_IT}`,
      async (route) => {
        const answer = await route.fetch();
        await endSession(page, "SESSION_EXPIRED");
        await route.fulfill({ response: answer });
      },
      { times: 1 },
    );
    await page.goto("/");
    await expect(
      page.getByRole("dialog", { name: "Your session ended" }),
    ).toBeVisible();
    await expect(placeholder(page)).toBeVisible();
  });

  test("the rest waits for it no longer than a while", async ({ page }) => {
    await page.clock.install();
    await signInAs(page, "SUPPORT");
    const files = filesOf(page);
    await holdFile(page, HOME);
    await page.goto("/");
    await expect(placeholder(page)).toBeVisible();
    await untilQuiet(page, { but: isFile(HOME) });
    expect(files.has("CommandPalette")).toBe(false);

    await page.clock.fastForward("01:00");
    await expect.poll(() => files.has("CommandPalette")).toBe(true);
    await expect(placeholder(page)).toBeVisible();
  });

  test("a Home that does not load holds nothing back", async ({ page }) => {
    await signInAs(page, "SUPPORT");
    const files = filesOf(page);
    const sayItIsGone = await hold(page, addressOf(HOME), (route) =>
      route.fulfill({ status: 404 }),
    );
    await page.goto("/");
    await expect(placeholder(page)).toBeVisible();
    sayItIsGone();
    await expect(
      page.getByRole("heading", { name: "Something went wrong" }),
    ).toBeVisible();
    // Long before the rest would be fetched without a page.
    await expect
      .poll(() => files.has("CommandPalette"), { timeout: 5_000 })
      .toBe(true);
  });
});

test("once Home is there, Control K opens the palette without another file", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT");
  const files = filesOf(page);
  await page.goto("/");
  await expect(greeting(page)).toBeVisible();
  await expect.poll(() => files.has("CommandPalette")).toBe(true);
  await untilQuiet(page);
  files.clear();

  await page.keyboard.press("Control+k");
  await expect(
    page.getByRole("dialog", { name: "Command palette" }),
  ).toBeVisible();
  await untilQuiet(page);
  expect([...files]).toEqual([]);
});

test("what did not come ahead comes at the press", async ({ page }) => {
  await signInAs(page, "SUPPORT");
  const files = filesOf(page);
  const palette = ["CommandPalette", "record-tabs", "settings"];
  let offline = true;
  for (const name of palette) {
    await page.route(addressOf(name), (route) =>
      offline ? route.abort() : route.continue(),
    );
  }
  await page.goto("/");
  await expect(greeting(page)).toBeVisible();
  await expect
    .poll(() => palette.filter((name) => files.has(name)))
    .toEqual(palette);
  await untilQuiet(page);
  offline = false;

  await page.keyboard.press("Control+k");
  // This name stands in one of the two files of words.
  await expect(
    page
      .getByRole("dialog", { name: "Command palette" })
      .getByRole("option", { name: "Help and words" }),
  ).toBeVisible();
});

test("the sign-in page's words and the ways in are asked for together with its part", async ({
  page,
}) => {
  const sawSignIn = await watchForSignIn(page);
  const files = filesOf(page);
  const questions = questionsOf(page);
  const letSignInCome = await holdFile(page, SIGN_IN);
  await page.goto("/login");
  await expect.poll(() => files.has("signin")).toBe(true);
  await untilQuiet(page, { but: isFile(SIGN_IN) });
  expect(questions).toEqual(["/api/v1/auth/options"]);
  expect(await sawSignIn()).toBe(false);

  letSignInCome();
  await expect(page.getByRole("button", { name: /^Support/ })).toBeVisible();
  await untilQuiet(page);
  // The page shares the question that was asked ahead of it.
  expect(questions).toEqual(["/api/v1/auth/options"]);
  expect(await sawSignIn()).toBe(true);
});

test("whoever is signed in and opens the sign-in page goes Home and never sees it", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT");
  const sawSignIn = await watchForSignIn(page);
  const files = filesOf(page);
  const questions = questionsOf(page);
  const refused: string[] = [];
  page.on("response", (answer) => {
    if (answer.status() >= 400) refused.push(answer.url());
  });
  const letSignInCome = await holdFile(page, SIGN_IN);
  const sayWhoItIs = await hold(page, `**${WHO_IS_IT}`);
  await page.goto("/login");
  await untilQuiet(page, {
    but: (request) => isFile(SIGN_IN)(request) || asksWhoItIs(request),
  });
  expect(questions).toEqual([WHO_IS_IT]);
  expect(files.has("signin")).toBe(false);

  // The page's part is there before the server has said who is signed in.
  letSignInCome();
  await untilQuiet(page, { but: asksWhoItIs });
  expect(await sawSignIn()).toBe(false);

  sayWhoItIs();
  await expect(greeting(page)).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await untilQuiet(page);
  expect(await sawSignIn()).toBe(false);
  expect(refused).toEqual([]);
});
