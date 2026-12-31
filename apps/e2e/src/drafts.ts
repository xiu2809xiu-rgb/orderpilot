import type { Page } from "@playwright/test";
import { draftResponseSchema } from "@orderpilot/shared";
import { callAs } from "./api.js";

type Writer = "Draft with AI" | "Write it myself";

/**
 * Says in the open dialog who writes the first version, and returns the id of
 * the draft the server made, so a test can clear it away whatever happens.
 */
export async function chooseWriter(
  page: Page,
  dialog: "New message" | "Ask for a revised PO",
  button: Writer,
): Promise<string> {
  const made = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname === "/api/v1/drafts" &&
      res.request().method() === "POST",
  );
  await page
    .getByRole("dialog", { name: dialog })
    .getByRole("button", { name: button })
    .click();
  const res = await made;
  return draftResponseSchema.parse(await res.json()).data.id;
}

/** Starts a message of the kind that the New message dialog offers first. */
export async function startDraft(page: Page, button: Writer): Promise<string> {
  await page.getByRole("button", { name: "New message" }).click();
  return chooseWriter(page, "New message", button);
}

/** Support starts a request for a revised PO through the API. Gives the id of the draft. */
export async function storeRequest(orderNo: string): Promise<string> {
  const made = await callAs("SUPPORT", "POST", "/drafts", {
    kind: "CUSTOMER_REVISE_PO",
    mode: "blank",
    subjectType: "ORDER",
    subjectNo: orderNo,
  });
  return draftResponseSchema.parse(made.body).data.id;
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
