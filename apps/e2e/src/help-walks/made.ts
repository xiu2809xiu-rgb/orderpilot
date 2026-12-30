import type { HelpWalker } from "../help-walker.js";
import { holdNewOrderForStock, storeNewDraft } from "../orders.js";

// Records that more than one walk goes through. One of each is enough for a role.

export async function newDraft(): Promise<string> {
  return (await storeNewDraft()).orderNo;
}

/** An order that is on hold because its stock is short, so that Support has it. */
export const heldOrder = (w: HelpWalker): Promise<string> =>
  w.made("a held order", holdNewOrderForStock);
