import type { Page } from "@playwright/test";
import { expect } from "./fixtures.js";

/**
 * Decides every field that still needs a person, following focus the way a
 * keyboard user does: after each answer focus lands on the next field's
 * Confirm, or its Edit when the value has to be typed, and after the last one
 * Confirm the document can be used.
 *
 * Focus stays on the button just pressed until its answer is saved, then moves
 * on, and after the last field it moves to Confirm the document. So the walk
 * waits for a field's button other than the last one pressed, and presses that
 * button by its name: pressing whatever has focus once confirmed the whole
 * document in CI, when focus reached Confirm the document between two reads.
 *
 * `typedFor` says what to type for a field without a Confirm, by the words of
 * its name in lower case. It can throw for one that the paper prints.
 */
export async function decideTheFields(
  page: Page,
  typedFor: (label: string) => string,
): Promise<void> {
  const confirmDocument = page.getByRole("button", {
    name: "Confirm the document",
  });
  const focusedName = async () =>
    (await page.locator(":focus").getAttribute("aria-label")) ?? "";
  const start = page
    .getByRole("group", { name: "Fields found" })
    .getByRole("button", { name: /^Confirm (?!the document)/ })
    .first();
  let last = (await start.getAttribute("aria-label")) ?? "";
  await start.click();
  for (let step = 0; step < 80; step++) {
    let next = "";
    await expect
      .poll(
        async () => {
          next = "";
          if (await confirmDocument.isEnabled()) return "done";
          const name = await focusedName();
          if (/^(Confirm|Edit) /.test(name) && name !== last) next = name;
          return next === "" ? "waiting" : "next";
        },
        { message: "focus on the next field's Confirm or Edit" },
      )
      .not.toBe("waiting");
    if (next === "") break;
    last = next;
    await page.getByRole("button", { name: next, exact: true }).click();
    if (next.startsWith("Edit ")) {
      await page
        .getByRole("textbox", { name: /^Value of / })
        .fill(typedFor(next.toLowerCase()));
      await page.keyboard.press("Enter");
    }
  }
  await expect(confirmDocument).toBeEnabled();
}
