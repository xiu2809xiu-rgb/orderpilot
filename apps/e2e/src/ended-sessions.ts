import type { Page } from "@playwright/test";
import {
  COOKIES,
  apiPath,
  authRoutes,
  type ErrorCode,
} from "@orderpilot/shared";

const RENEWAL = `**${apiPath(authRoutes.refresh.path)}`;
const OPTIONS = `**${apiPath(authRoutes.options.path)}`;

/**
 * From now on the server renews no session, and says why. The access token is
 * over at once, so the next thing the page asks for makes it ask for a renewal.
 * Nothing changes on the server: the stored session stays good for other tests.
 */
export async function endSession(page: Page, code: ErrorCode): Promise<void> {
  await page.route(RENEWAL, (route) =>
    route.fulfill({
      status: 401,
      json: {
        error: {
          code,
          message: "Said by a browser test.",
          details: null,
          traceId: "e2e-ended-session",
        },
      },
    }),
  );
  await page.context().clearCookies({ name: COOKIES.access });
}

/** The server renews sessions again. */
export const renewSessions = (page: Page): Promise<void> =>
  page.unroute(RENEWAL);

/**
 * What a page is told when the demo went back to its sample data an hour ago:
 * its session is over because of that, and the sign-in page knows when it was.
 * The stack that these tests run against is never reset.
 */
export async function startDemoFresh(page: Page): Promise<void> {
  await page.route(OPTIONS, async (route) => {
    const answer = await route.fetch();
    const { data } = (await answer.json()) as { data: object };
    const demoResetAt = new Date(Date.now() - 3_600_000).toISOString();
    await route.fulfill({
      response: answer,
      json: { data: { ...data, demoResetAt } },
    });
  });
  await endSession(page, "DEMO_RESET");
}
