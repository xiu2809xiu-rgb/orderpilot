import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Page, Route } from "@playwright/test";
import { expect, signInAs } from "../src/index.js";
import { test } from "../src/picture.js";

// The long wait of the app (#729): a purchase order is sent, stored and read.
// The file is real, and so are the server's answers but one: how far the reading
// is. The Mock AI is too quick to be seen, so the page is told each state in turn.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-table-so-0115.pdf",
);

type State = "done" | "active" | "waiting" | "stopped";

/** What the server says of a reading: its status, its steps and what else belongs to it. */
interface Said {
  status: string;
  steps: Partial<Record<"stored" | "read" | "type" | "fields", State>>;
  more?: Record<string, unknown>;
}

const said = (
  status: string,
  read: State,
  type: State,
  fields: State,
  more?: Record<string, unknown>,
): Said => ({
  status,
  steps: { stored: "done", read, type, fields },
  ...(more ? { more } : {}),
});

const ON_THE_WAY = {
  waiting: said("UPLOADED", "waiting", "waiting", "waiting"),
  text: said("READING", "active", "waiting", "waiting"),
  pages: said("READING", "active", "waiting", "waiting", {
    vision: { pagesRead: 1, pagesTotal: 4 },
  }),
  type: said("EXTRACTING", "done", "active", "waiting"),
  fields: said("EXTRACTING", "done", "done", "active"),
  stopped: said("FAILED", "done", "done", "stopped", {
    reasonCode: "ai_timed_out",
    canRetry: true,
  }),
};

const READING = /\/api\/v1\/documents\/[0-9a-f-]{36}$/;

/** Tells the page how far the reading is, over the server's own answer. */
async function tellItself(page: Page) {
  let now: { name: string; state: Said } | undefined;
  await page.route(READING, async (route) => {
    if (route.request().method() !== "GET" || !now) return route.fallback();
    const { name, state } = now;
    const answer = await route.fetch();
    const { data } = (await answer.json()) as { data: Record<string, unknown> };
    const steps = Object.entries(state.steps).map(([key, step]) => ({
      key,
      state: step,
      startedAt: null,
      finishedAt: null,
    }));
    return route.fulfill({
      response: answer,
      headers: { ...answer.headers(), "x-picture": name },
      json: { data: { ...data, ...state.more, status: state.status, steps } },
    });
  });
  return async (name: string, state: Said) => {
    now = { name, state };
    // The page asks about once a second, and an answer may be on its way.
    await page.waitForResponse(
      (answer) => answer.headers()["x-picture"] === name,
    );
    await page.evaluate(
      () =>
        new Promise((drawn) => {
          requestAnimationFrame(() => requestAnimationFrame(drawn));
        }),
    );
  };
}

for (const { width, height, phone } of [
  { width: 1440, height: 900, phone: false },
  { width: 390, height: 844, phone: true },
]) {
  test.describe(`at ${String(width)}`, () => {
    test.use({
      viewport: { width, height },
      deviceScaleFactor: 2,
      hasTouch: phone,
      isMobile: phone,
    });

    test("a purchase order is sent and read", async ({ page, picture }) => {
      test.setTimeout(120_000);
      await signInAs(page, "SUPPORT", { fresh: true });
      await page.goto("/upload");
      await page.locator('input[type="file"]').setInputFiles({
        name: "customer order.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.concat([
          await readFile(DEMO_PDF),
          Buffer.from(`\n% picture ${randomUUID()}\n`),
        ]),
      });
      await page
        .getByRole("radio", { name: "Synthetic demo data: I made this file" })
        .click();
      let letGo: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        letGo = resolve;
      });
      const holdThePost = async (route: Route) => {
        if (route.request().method() === "POST") await held;
        await route.fallback();
      };
      await page.route(/\/api\/v1\/documents$/, holdThePost);
      const tell = await tellItself(page);
      await page.getByRole("button", { name: "Read with Spark" }).click();
      await expect(page.getByText(/Sending customer order/)).toBeVisible();
      await page.mouse.move(1, 1);
      await picture(`wait-sending-${String(width)}`);
      letGo();
      await page.waitForURL(/[?&]document=/);
      for (const [name, state] of Object.entries(ON_THE_WAY)) {
        await tell(name, state);
        await picture(`wait-${name}-${String(width)}`);
      }
    });
  });
}
