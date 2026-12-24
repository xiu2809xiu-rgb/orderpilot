// The stamp that ties an SVG to the Mermaid source it was rendered from. The
// renderer writes it and the check reads it, so both share this one file.

import { createHash } from "node:crypto";

export const STAMP_PREFIX = "<!-- source-sha256: ";

/**
 * The hash a stamp carries: the source with LF line ends, so a Windows checkout
 * gives the same value as Linux.
 *
 * @param {string} text
 * @returns {string}
 */
export function sourceHash(text) {
  return createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex");
}

/**
 * @param {string} svg
 * @param {string} source
 * @returns {string}
 */
export function stamped(svg, source) {
  return `${STAMP_PREFIX}${sourceHash(source)} -->\n${svg.trim()}\n`;
}
