// In the LAB only: it writes into the files it finds from where it is started.
import { readFileSync, writeFileSync } from "node:fs";
const variant = process.argv[2] ?? "";
const change = (file, was, now) => {
  const text = readFileSync(file, "utf8");
  if (text.split(was).length !== 2)
    throw new Error(`not once in ${file}: ${was}`);
  writeFileSync(file, text.split(was).join(now));
  console.log("changed:", file);
};
const HELPER = "apps/e2e/src/check-page.ts";
const SPEC = "apps/e2e/tests/stock-cover.spec.ts";
if (variant.startsWith("says") || variant.startsWith("mended")) {
  change(
    HELPER,
    `  await expect
    .poll(() => page.evaluate(isDrawnFor, size.width), {
      message: "the page should be drawn for the new size of the window",
    })
    .toBe(true);`,
    `  try {
    await expect
      .poll(() => page.evaluate(isDrawnFor, size.width), {
        message: "the page should be drawn for the new size of the window",
      })
      .toBe(true);
  } catch (error) {
    const left = await page.evaluate((width) => ({
      fits: matchMedia(\`(width: \${String(width)}px)\`).matches,
      inner: window.innerWidth,
      transitions: document.getAnimations().filter((one) => one instanceof CSSTransition).map((one: any) => {
        const at = one.effect.target;
        return \`\${at.tagName}.\${String(at.className?.baseVal ?? at.className)} \${one.transitionProperty} \${one.playState} at \${String(one.currentTime)} seen=\${String(at.checkVisibility())} in=\${String(at.closest("details")?.querySelector("summary")?.textContent)}\`;
      }),
    }), size.width);
    console.log("NOT DRAWN", page.url(), JSON.stringify(size), JSON.stringify(left));
    throw error;
  }`,
  );
}
if (variant.startsWith("mended")) {
  change(
    HELPER,
    "    .some((motion) => motion instanceof CSSTransition);",
    `    .some(
      (motion) =>
        motion instanceof CSSTransition && motion.playState !== "finished",
    );`,
  );
}
if (variant.endsWith("-late")) {
  change(
    SPEC,
    `      await signInAs(page, "PRODUCT_MANAGER");
      const met: string[] = [];`,
    `      await page.route("**/api/v1/live", async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        await route.continue();
      });
      await signInAs(page, "PRODUCT_MANAGER");
      const met: string[] = [];`,
  );
}
