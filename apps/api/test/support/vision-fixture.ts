import { paintPage, pngOf, type Bar } from "./scan-images.js";
import type { RuleRowSpec } from "./rule-pages.js";

// A synthetic scan of a customer PO, and the transcript a vision model would
// give of it, for the tests and the demo that run offline. Nothing here is a
// real document: the rows are the same made-up PO the rule reader's tests use,
// and the picture is white with a dark bar where each printed line would be.

/** The printed rows of the PO: each piece's left edge in percent, and its text. */
export const PO_SCAN_ROWS: readonly RuleRowSpec[] = [
  // The title the type reader goes by (A-1, ADR 0095). Its type is model-read, so it stays under 0.9.
  [[8, "PURCHASE ORDER"]],
  [[8, "Quillon Bay Traders Ltd"]],
  [
    [8, "PO No.: QB-1001"],
    [60, "Currency: USD"],
  ],
  [[8, "PO date: 2026-11-30"]],
  [
    [6, "Part number"],
    [30, "Description"],
    [62, "Qty"],
    [72, "Unit price"],
    [86, "Amount"],
  ],
  [
    [6, "QB-A"],
    [30, "A thing"],
    [62, "2"],
    [72, "5.00"],
    [86, "10.00"],
  ],
  [
    [70, "Total"],
    [86, "10.00"],
  ],
];

/** The pieces the model could not make out as plainly: the unit price and the total. */
const FAINT = new Set(["5.00", "10.00"]);

export const PO_SCAN_SIZE = { width: 1000, height: 1400 } as const;

/**
 * The picture itself, as an upload would carry it. Each variant paints one
 * more bar at the foot of the page, so that two uploads are two files: the
 * same bytes in the same scope are one document.
 */
export function poScanPng(variant = 0): Buffer {
  const { width, height } = PO_SCAN_SIZE;
  const bars: Bar[] = PO_SCAN_ROWS.flatMap((row, rowAt) =>
    row.map(([x, text]) => ({
      x: Math.round((x / 100) * width),
      y: 100 + rowAt * 70,
      w: text.length * 12,
      h: 28,
    })),
  );
  bars.push({ x: 50 + variant * 7, y: 1300, w: 40, h: 10 });
  return pngOf(paintPage(width, height, bars), width, height);
}

/**
 * The model's answer for a picture sent at this size: boxes in pixels of the
 * picture it was shown, in the order of a shuffled page so that the reading
 * order is the assembler's work and not the model's.
 */
export function poScanAnswer(width: number, height: number) {
  const lines = PO_SCAN_ROWS.flatMap((row, rowAt) =>
    row.map(([x, text]) => {
      const x0 = Math.round((x / 100) * width);
      const y0 = Math.round(
        ((100 + rowAt * 70) / PO_SCAN_SIZE.height) * height,
      );
      return {
        text,
        box: [
          x0,
          y0,
          Math.min(
            width,
            x0 + Math.round(text.length * 12 * (width / PO_SCAN_SIZE.width)),
          ),
          y0 + Math.round(28 * (height / PO_SCAN_SIZE.height)),
        ],
        legibility: FAINT.has(text) ? "faint" : "clear",
      };
    }),
  );
  return { kind: "document", lines: [...lines].reverse() };
}

/** The size the instructions tell the model its picture is, read back from them. */
export function sizeToldBy(instructions: string): {
  width: number;
  height: number;
} {
  const found = /(\d+) pixels wide and (\d+) pixels tall/.exec(instructions);
  if (found?.[1] === undefined || found[2] === undefined) {
    throw new Error("The instructions do not give the size of the picture.");
  }
  return { width: Number(found[1]), height: Number(found[2]) };
}
