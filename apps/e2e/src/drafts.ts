import type { Page } from "@playwright/test";
import { draftResponseSchema } from "@orderpilot/shared";
import { callAs } from "./api.js";

/**
 * Presses one of the two buttons of the New message dialog and returns the id
 * of the draft the server made, so a test can clear it away whatever happens.
 */
export async function startDraft(
  page: Page,
  button: "Draft with AI" | "Write it myself",
): Promise<string> {
  await page.getByRole("button", { name: "New message" }).click();
  const made = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname === "/api/v1/drafts" &&
      res.request().method() === "POST",
  );
  await page
    .getByRole("dialog", { name: "New message" })
    .getByRole("button", { name: button })
    .click();
  const res = await made;
  return draftResponseSchema.parse(await res.json()).data.id;
}

/** An order holds at most five open drafts, so a test leaves none behind. */
export async function discardIfOpen(id: string): Promise<void> {
  const read = await callAs("SUPPORT", "GET", `/drafts/${id}`);
  const draft = draftResponseSchema.parse(read.body).data;
  if (draft.status !== "DRAFT") return;
  await callAs("SUPPORT", "POST", `/drafts/${id}/discard`, {
    version: draft.version,
    reason: "Left by a browser test",
  });
}
