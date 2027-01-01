import { oneLine } from "./letter.js";

// What a starter cannot know stands in it as a note in brackets, for the
// person to put their own words in its place.
export const WRITE_STATUS =
  "(Write the status and the expected ship date here.)";
/** For an order that our stock figures cover, when a person has said that the stock does not. */
export const LIST_BY_HAND =
  "(List the items and the quantities available here.)";
export const addByHand = (left: number): string =>
  `(Short items to add to this list by hand: ${String(left)}.)`;
const ADD_BY_HAND = /\(Short items to add to this list by hand: \d+\.\)/;

/** Whether a note to the writer still stands in a text. It is not for the customer. */
export function hasNoteToWriter(text: string): boolean {
  const line = oneLine(text);
  return (
    line.includes(WRITE_STATUS) ||
    line.includes(LIST_BY_HAND) ||
    ADD_BY_HAND.test(line)
  );
}
