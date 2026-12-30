import { expect, type Page } from "@playwright/test";

// All tabs of a browser share its cookies, so whoever signs in at one of them
// is signed in at all of them, also at the ones that show somebody else.

/** Somebody signs in at another tab of the same browser, with the Demo role menu. */
export async function signInAtAnotherTab(
  page: Page,
  name: string,
): Promise<void> {
  const other = await page.context().newPage();
  // A laptop's window, whatever size the page has: its bar shows who is there.
  await other.setViewportSize({ width: 1440, height: 900 });
  await other.goto("/");
  await other.getByRole("button", { name: "Demo role" }).click();
  await other.getByRole("menuitem").filter({ hasText: name }).click();
  await expect(other.locator(".dx-person")).toContainText(name);
  await other.close();
}

/**
 * Somebody turns to another tab, and then back to this one. A browser that
 * draws no window keeps every tab in front, so the page is told of it here.
 */
export async function leaveAndComeBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const state of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: state,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  });
}

/**
 * From now on nobody tells the page who is signed in, until the test lets them.
 * It would find out by itself, with the next thing it asks for, so a test in
 * which a press comes first has to keep that answer back.
 */
export async function keepWhoIsSignedInBack(page: Page): Promise<() => void> {
  let tell: () => void = () => undefined;
  const told = new Promise<void>((resolve) => {
    tell = resolve;
  });
  await page.route("**/api/v1/auth/me", async (route) => {
    await told;
    await route.fallback();
  });
  return tell;
}
