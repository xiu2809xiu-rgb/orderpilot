import { defineConfig, devices } from "@playwright/test";
import tests from "./playwright.config.js";

/**
 * The pictures of the screens (ADR 0107): the browser, the sessions and the
 * running stack of the tests, with each set taken once in light and once in dark.
 */
export default defineConfig({
  ...tests,
  testDir: "./pictures",
  testMatch: "*.pictures.ts",
  // One page at a time, so a busy machine does not photograph a half-drawn one.
  fullyParallel: false,
  workers: 1,
  // A screen that needs a second try has a fault to look at, not to retake.
  retries: 0,
  use: { ...tests.use, trace: "retain-on-failure" },
  projects: (["light", "dark"] as const).map((theme) => ({
    name: theme,
    use: {
      ...devices["Desktop Chrome"],
      viewport: { width: 1440, height: 900 },
      colorScheme: theme,
    },
  })),
});
