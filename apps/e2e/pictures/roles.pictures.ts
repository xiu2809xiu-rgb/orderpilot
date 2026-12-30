import { expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// The role and permission matrix (#730): as a demo sign-in sees it, as a role
// that only reads it sees it, and as whoever may change it does.

const VISITORS = [
  { name: "demo-admin", role: "SYSTEM_ADMIN", by: "demo" },
  { name: "auditor", role: "AUDITOR", by: "demo" },
  { name: "admin", role: "SYSTEM_ADMIN", by: "password" },
] as const;

for (const { at, use } of [
  { at: "1440", use: { viewport: { width: 1440, height: 900 } } },
  {
    at: "390",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
]) {
  test.describe(`the matrix at ${at}`, () => {
    test.use(use);

    for (const { name, role, by } of VISITORS) {
      test(name, async ({ page, picture }) => {
        await signInAs(page, role, { by });
        await page.goto("/governance");
        await expect(
          page.getByRole("region", { name: "Permissions by role" }),
        ).toBeVisible();
        await untilQuiet(page);
        await picture(`roles-${name}-${at}`);
      });
    }
  });
}
