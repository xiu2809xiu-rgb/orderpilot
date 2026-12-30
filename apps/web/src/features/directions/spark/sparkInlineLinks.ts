import type { SparkSource } from "@orderpilot/shared";
import { sourceLink } from "./sparkWords";

/** A piece of a text: words as they were written, or an id that opens a record. */
export type LinkedPiece = string | { id: string; to: string };

/** Where an id opens, for each id Spark's own sources vouch for. */
export type LinkTable = ReadonlyMap<string, string>;

/** What may stand next to an id in a sentence without being part of it. */
const EDGE = ".,;:!?()[]\"'";
/** An id is made of these and nothing else, so no look-alike with a slash or a dot is ever linked. */
const ID_CHARS = /^[A-Za-z0-9-]+$/u;

/**
 * The ids of an answer's sources that may be linked where they stand in the
 * text. The target comes from `sourceLink`, the server's record and never the
 * model's words. An id that two sources share (an order and an item) is left
 * out: linking it would be a guess. So is a page of the help guide, whose id is
 * a plain word such as "theme" that a sentence uses for itself.
 */
export function linkTableOf(sources: readonly SparkSource[]): LinkTable {
  const table = new Map<string, string>();
  const clash = new Set<string>();
  for (const source of sources) {
    const to = source.kind === "help" ? null : sourceLink(source);
    if (to === null || !ID_CHARS.test(source.id)) continue;
    if (table.has(source.id) && table.get(source.id) !== to) {
      clash.add(source.id);
    }
    table.set(source.id, to);
  }
  for (const id of clash) table.delete(id);
  return table;
}

/**
 * Cuts a text where a whole word, with punctuation round it, is exactly an id
 * in the table. A longer id that contains one, or an id the table does not
 * hold, stays text.
 */
export function linkIds(text: string, table: LinkTable): LinkedPiece[] {
  if (table.size === 0) return [text];
  const pieces: LinkedPiece[] = [];
  let from = 0;
  for (const match of text.matchAll(/\S+/gu)) {
    const word = match[0];
    let start = 0;
    let end = word.length;
    while (start < end && EDGE.includes(word.charAt(start))) start++;
    while (end > start && EDGE.includes(word.charAt(end - 1))) end--;
    const id = word.slice(start, end);
    const to = table.get(id);
    if (to === undefined) continue;
    const at = match.index + start;
    if (at > from) pieces.push(text.slice(from, at));
    pieces.push({ id, to });
    from = at + id.length;
  }
  if (from < text.length) pieces.push(text.slice(from));
  return pieces.length === 0 ? [text] : pieces;
}
