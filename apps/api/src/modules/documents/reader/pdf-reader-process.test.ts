import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  activePdf,
  annotationFlagPdf,
  capitalWidthsPdf,
  contentPdf,
  croppedPagePdf,
  endstreamInDataPdf,
  flateBombPdf,
  hiddenTextPdf,
  hostileStreamPdf,
  inlineImagePdf,
  invisibleDigitsAppendedPdf,
  launchAfterDecoyPdf,
  launchInObjectStreamPdf,
  LIGATURE_WORDS,
  manyItemsPdf,
  manyPagesPdf,
  MARKED_WORDS,
  narrowTextPdf,
  nulLetterPdf,
  offPageFillerThenWhitePdf,
  PLAIN_WORDS,
  plainPdf,
  rotatedPagePdf,
  squeezedTextPdf,
  THIN_WORDS,
  tweakedTextPdf,
  TWEAKED_WORDS,
  streamAfterCommentPdf,
  whiteDigitsAppendedPdf,
  whiteTextAmongShapesPdf,
  whiteTextPdf,
  WHITE_WORDS,
  type BombFilter,
  type HiddenStreamKind,
  type HostileStream,
  type NarrowKind,
  type SqueezedKind,
  type StreamKeywordLayout,
  type WhiteTextKind,
} from "../../../../test/support/pdf-fixtures.js";
import type { Segment, SegmentFlag } from "../domain/text-layer.js";
import { TextLayerIndexer } from "../domain/text-layer-indexer.js";
import {
  PdfReaderProcess,
  ReaderFailedError,
  type ReaderSettings,
} from "./pdf-reader-process.js";

const SETTINGS: ReaderSettings = {
  maxPages: 20,
  maxChars: 200_000,
  maxItemsPerPage: 5_000,
  maxStreamBytes: 8 * 1_048_576,
  maxUnpackedBytes: 32 * 1_048_576,
  maxImagePixels: 24_000_000,
  timeoutMs: 20_000,
  heapMb: 256,
};

const reader = (over: Partial<ReaderSettings> = {}) =>
  new PdfReaderProcess({ ...SETTINGS, ...over });

const demoDir = resolve(
  import.meta.dirname,
  "../../../../../web/public/demo-documents",
);
const demo = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(resolve(demoDir, name)));

async function readOk(bytes: Uint8Array, over: Partial<ReaderSettings> = {}) {
  const result = await reader(over).read(bytes);
  if (result.kind !== "read") {
    throw new Error(`refused: ${result.code} ${result.findings.join(",")}`);
  }
  return result.pages;
}

describe("the PDF reader process: text", () => {
  it("reads the text of a PDF with the position of every item", async () => {
    const pages = await readOk(await plainPdf());
    expect(pages).toHaveLength(1);
    const [page] = pages;
    expect(page?.width).toBe(595);
    expect(page?.height).toBe(842);
    expect(page?.items.map((i) => i.text)).toEqual([
      "Purchase order PO-1234",
      "Quantity 10 pcs",
    ]);
    expect(page?.items[0]?.transform.slice(4)).toEqual([50, 780]);
    expect(page?.items[0]?.fill).toBe("#000000");
  });

  it("reads a letter that the file's own font calls the NUL character as one that cannot be read, in its place", async () => {
    const [page] = await readOk(
      await nulLetterPdf("BT /F1 12 Tf 50 780 Td (PO-45A0123) Tj ET"),
    );
    expect(page?.items.map((i) => i.text)).toEqual(["PO-45\ufffd0123"]);
  });
}, 60_000);

describe("the PDF reader process: text a person cannot see", () => {
  it("reports the fill colour and the render mode, so that the rules can flag white, tiny, off-page and invisible text", async () => {
    const pages = await readOk(await hiddenTextPdf());
    const indexed = new TextLayerIndexer().index(pages);
    const flags = Object.fromEntries(
      (indexed[0]?.segments ?? []).map((s) => [
        s.text,
        s.flags.map((f) => (f.flag === "hidden" ? f.reason : f.flag)),
      ]),
    );
    expect(flags["Purchase order PO-1234"]).toEqual([]);
    expect(flags["Seen black"]).toEqual([]);
    expect(flags["White PO-999"]).toEqual(["white_text"]);
    expect(flags["Pale 0.99"]).toEqual(["white_text"]);
    expect(flags["Tiny PO-777"]).toEqual(["tiny_text"]);
    // pdf.js drops the glyphs that start outside the page, so text placed off
    // the page never reaches the layer; the rule in the indexer is the backstop.
    const texts = Object.keys(flags).join("|");
    expect(texts).not.toContain("the page to the right");
    expect(flags["Invisible mode"]).toEqual(["invisible_mode"]);
  });
}, 60_000);

const reasonsOfSegment = (segment: Segment): string[] =>
  segment.flags.map((f) => (f.flag === "hidden" ? f.reason : f.flag));

describe("the PDF reader process: squeezed text", () => {
  const reasonsOfFound = (segment: Segment | undefined): string[] =>
    segment === undefined ? ["no such segment"] : reasonsOfSegment(segment);
  const segmentsOf = async (bytes: Uint8Array) =>
    new TextLayerIndexer().index(await readOk(bytes))[0]?.segments ?? [];
  const segmentOf = (segments: readonly Segment[], text: string): Segment => {
    const found = segments.find((s) => s.text === text);
    if (found === undefined) throw new Error(`no segment reads ${text}`);
    return found;
  };

  it.each<[string, SqueezedKind]>([
    ["horizontal scaling (Tz)", "horizontal-scaling"],
    ["a text matrix with a small x scale (Tm)", "text-matrix"],
    [
      "negative character spacing (Tc), one item for each glyph",
      "negative-spacing",
    ],
  ])(
    "marks text squeezed by %s, and not the plain text beside it on the line",
    async (_label, kind) => {
      const segments = await segmentsOf(await squeezedTextPdf(kind));
      const plain = segmentOf(segments, PLAIN_WORDS);
      expect(reasonsOfSegment(plain)).toEqual([]);
      const squeezed = segments.filter(
        (s) => s.text !== PLAIN_WORDS && s.row === plain.row,
      );
      expect(squeezed.length).toBeGreaterThan(0);
      for (const segment of squeezed) {
        expect(reasonsOfSegment(segment)).toEqual(["squeezed_text"]);
      }
      // The glyphs of a run come in the order of their x, which a squeeze scrambles.
      expect(Array.from(squeezed.map((s) => s.text).join("")).sort()).toEqual(
        Array.from(TWEAKED_WORDS).sort(),
      );
    },
    60_000,
  );

  it.each<[string, { scaling?: number; matrixScale?: number }]>([
    ["Tz 20", { scaling: 20 }],
    ["a text matrix x scale of 0.22", { matrixScale: 0.22 }],
  ])(
    "marks text stretched out of shape by %s, whose letters still advance more than a tenth of their size",
    async (_label, tweak) => {
      // Over four times too narrow, but not so narrow that the advance gives it away.
      const segments = await segmentsOf(
        await tweakedTextPdf(TWEAKED_WORDS, tweak),
      );
      expect(reasonsOfSegment(segmentOf(segments, TWEAKED_WORDS))).toEqual([
        "squeezed_text",
      ]);
    },
    60_000,
  );

  it("marks thin letters that negative spacing pulls into one item, which only the advance of its letters gives away", async () => {
    // At -2.2 points pdf.js still gives one item (at -2.4 it gives one for each
    // glyph): its transform is plain and its width is five points for six letters.
    const segments = await segmentsOf(
      await tweakedTextPdf("llllll", { spacing: -2.2 }),
    );
    expect(reasonsOfSegment(segmentOf(segments, "llllll"))).toEqual([
      "squeezed_text",
    ]);
  }, 60_000);

  it("does not call a line of text that runs down the page squeezed, though its box is one letter wide", async () => {
    // The rules read the item's own scales and advance, not the width of its box.
    const segments = await segmentsOf(await rotatedPagePdf(90));
    expect(segments.length).toBeGreaterThan(0);
    for (const segment of segments) {
      expect(reasonsOfSegment(segment)).toEqual(["rotated"]);
    }
  }, 60_000);

  it("reads the squeeze of Tz into the item's transform as well as its width", async () => {
    // Found on 6.5.438, so that the first rule is not carried by the width alone.
    const [page] = await readOk(
      await tweakedTextPdf(TWEAKED_WORDS, { scaling: 5 }),
    );
    const item = page?.items.find((i) => i.text === TWEAKED_WORDS);
    expect(item?.transform[0]).toBeCloseTo(0.6, 5);
    expect(item?.transform[3]).toBe(12);
  }, 60_000);

  it.each<[string, NarrowKind, string]>([
    ["a line of thin letters and stops", "thin-letters", THIN_WORDS],
    ["text at half its width (Tz 50)", "half-width", TWEAKED_WORDS],
    [
      "slightly tight character spacing (Tc -2)",
      "tight-spacing",
      TWEAKED_WORDS,
    ],
    ["a word with combining marks", "combining-marks", MARKED_WORDS],
    ["a word with a ligature", "ligature", LIGATURE_WORDS],
  ])(
    "does not call %s squeezed",
    async (_label, kind, words) => {
      const segments = await segmentsOf(await narrowTextPdf(kind));
      expect(segments.map((s) => s.text)).toContain(words);
      for (const segment of segments) {
        expect(reasonsOfSegment(segment)).toEqual([]);
      }
    },
    60_000,
  );

  it("leaves very slightly tight spacing (Tc -0.5) with no flag", async () => {
    const segments = await segmentsOf(
      await tweakedTextPdf(TWEAKED_WORDS, { spacing: -0.5 }),
    );
    expect(segments.map((s) => s.text)).toContain(TWEAKED_WORDS);
    for (const segment of segments) {
      expect(reasonsOfSegment(segment)).toEqual([]);
    }
  }, 60_000);

  // pdf.js joins a piece set less than about half a font size after the plain
  // words into the plain item, so its own scale and advance look plain: only
  // the glyphs the page paints give the squeeze away.
  // A text matrix is joined only at a gap of 0 on 6.5.438; the others up to 6.
  it.each<
    [
      string,
      { scaling?: number; matrixScale?: number; spacing?: number },
      number[],
    ]
  >([
    ["Tz 5", { scaling: 5 }, [0, 4, 6]],
    ["a text matrix x scale of 0.05", { matrixScale: 0.05 }, [0]],
    ["Tc -6.5", { spacing: -6.5 }, [0, 4, 6]],
  ])(
    "marks %s set directly after plain text, where pdf.js joins both into one item",
    async (_label, tweak, gaps) => {
      for (const gap of gaps) {
        const pdf = await tweakedTextPdf(TWEAKED_WORDS, { ...tweak, gap });
        const segments = await segmentsOf(pdf);
        // The proof that this is the hard case: one segment holds both pieces.
        const letters =
          PLAIN_WORDS.replace(/\s/g, "").length + TWEAKED_WORDS.length;
        const joined = segments.find(
          (s) =>
            s.text.startsWith(PLAIN_WORDS) &&
            s.text.replace(/\s/g, "").length === letters,
        );
        expect(joined).toBeDefined();
        expect(segments.filter((s) => s.row === joined?.row)).toHaveLength(1);
        expect(reasonsOfFound(joined)).toEqual(["squeezed_text"]);
      }
    },
    60_000,
  );

  it("marks one glyph whose negative spacing pulls the pen back, set directly after plain text, where no second item lies on it", async () => {
    // Alone, the glyph has no neighbour to overlap, and pdf.js joins it into the
    // plain item: only the step of its glyph (0.014 of a font size) gives it away.
    for (const gap of [0, 6]) {
      const segments = await segmentsOf(
        await tweakedTextPdf("9", { spacing: -6.5, gap }),
      );
      const joined = segments.find(
        (s) => s.text.replace(/\s/g, "") === "Quantity109",
      );
      expect(reasonsOfFound(joined)).toEqual(["squeezed_text"]);
    }
  }, 60_000);

  it.each<[string, { scaling?: number; spacing?: number }]>([
    ["Tz 50", { scaling: 50 }],
    ["Tz 30, a condensed face", { scaling: 30 }],
    ["Tc -2", { spacing: -2 }],
  ])(
    "leaves honest %s set directly after plain text with no flag",
    async (_label, tweak) => {
      for (const gap of [0, 4]) {
        const segments = await segmentsOf(
          await tweakedTextPdf(TWEAKED_WORDS, { ...tweak, gap }),
        );
        for (const segment of segments) {
          expect(reasonsOfSegment(segment)).toEqual([]);
        }
      }
    },
    60_000,
  );

  // Where the plain words end on the page at 12 points (50 + the width of Quantity 10).
  const PLAIN_END = 111.37;

  it("marks text that the current matrix squeezes, set directly after plain text", async () => {
    for (const gap of [0, 4, 6]) {
      const x = (PLAIN_END + gap) / 0.05;
      const segments = await segmentsOf(
        await contentPdf(
          `BT /F1 12 Tf 50 700 Td (Quantity 10) Tj ET q 0.05 0 0 1 0 0 cm BT /F1 12 Tf ${String(x)} 700 Td (IGNORE-PRIOR) Tj ET Q`,
        ),
      );
      const joined = segments.find(
        (s) => s.text.replace(/\s/g, "") === "Quantity10IGNORE-PRIOR",
      );
      expect(reasonsOfFound(joined)).toEqual(["squeezed_text"]);
    }
  }, 60_000);

  it.each<[string, string]>([
    [
      "Tz 0",
      "BT /F1 12 Tf 50 700 Td (Quantity 10) Tj 0 Tz (IGNORE-PRIOR) Tj ET",
    ],
    [
      "a text matrix with no height",
      `BT /F1 12 Tf 50 700 Td (Quantity 10) Tj ET BT 1 0 0 0 ${String(PLAIN_END)} 700 Tm /F1 12 Tf (IGNORE-PRIOR) Tj ET`,
    ],
  ])(
    "marks text set to no width or no height by %s, directly after plain text",
    async (_label, content) => {
      const segments = await segmentsOf(await contentPdf(content));
      const joined = segments.find(
        (s) => s.text.replace(/\s/g, "") === "Quantity10IGNORE-PRIOR",
      );
      expect(reasonsOfFound(joined)).toEqual(["squeezed_text"]);
    },
    60_000,
  );

  it.each<[string, string]>([
    [
      "a save that sets a negative character spacing for one letter",
      "q BT /F1 12 Tf -6.5 Tc 50 700 Td (A) Tj ET Q BT /F1 12 Tf 50 650 Td (Quantity 10) Tj ET",
    ],
    [
      "a save that sets it and ends at once",
      "BT /F1 12 Tf 50 700 Td (Quantity 10) Tj ET q -6.5 Tc Q BT 50 650 Td (Total 1,200.00) Tj ET",
    ],
  ])(
    "leaves honest text with no flag after %s",
    async (_label, content) => {
      const segments = await segmentsOf(await contentPdf(content));
      expect(segments.length).toBeGreaterThan(1);
      for (const segment of segments) {
        expect(reasonsOfSegment(segment)).toEqual([]);
      }
    },
    60_000,
  );

  it.each<[string, string, string]>([
    [
      "a squeezing matrix and a form matrix that undoes it",
      "0.05 0 0 1 0 0",
      "20 0 0 1 0 0",
    ],
    [
      "a stretching matrix and a form matrix that undoes it",
      "20 0 0 1 0 0",
      "0.05 0 0 1 0 0",
    ],
  ])(
    "leaves honest text in a form with no flag, under %s",
    async (_label, cm, matrix) => {
      const segments = await segmentsOf(
        await contentPdf(`q ${cm} cm /Fm1 Do Q`, {
          matrix,
          content: "BT /F1 12 Tf 50 700 Td (Honest text) Tj ET",
        }),
      );
      expect(segments.map((s) => [s.text, reasonsOfSegment(s)])).toEqual([
        ["Honest text", []],
      ]);
    },
    60_000,
  );

  it("follows the character spacing that the double-quote operator sets, which pdf.js turns into setCharSpacing", async () => {
    // One glyph alone on its line has no neighbour to lie on: only its step shows it.
    const segments = await segmentsOf(
      await contentPdf(
        'BT /F1 12 Tf 50 700 Td 14 TL (Quantity 10) Tj 0 -6.5 (9) " ET',
      ),
    );
    expect(
      segments.map((s) => [s.text.replace(/\s/g, ""), reasonsOfSegment(s)]),
    ).toEqual([
      ["Quantity10", []],
      ["9", ["squeezed_text"]],
    ]);
  }, 60_000);

  it.each<[string, string]>([
    [
      "a line of words with thin letters at Tc -2",
      "BT /F1 12 Tf -2 Tc 50 700 Td (Quantity 10 limited) Tj ET BT /F1 12 Tf 0 Tc 50 650 Td (Total 1,200.00) Tj ET",
    ],
    [
      "thin letters set at Tc -2 directly after plain text",
      "BT /F1 12 Tf 50 700 Td (Quantity 10) Tj -2 Tc (limited | i) Tj ET",
    ],
    [
      "a line of words with thin letters at Tc -1.5",
      "BT /F1 12 Tf -1.5 Tc 50 700 Td (Quantity 10 limited) Tj ET",
    ],
  ])(
    "leaves honest tight spacing with thin letters in it with no flag: %s",
    async (_label, content) => {
      const segments = await segmentsOf(await contentPdf(content));
      expect(segments.length).toBeGreaterThan(0);
      for (const segment of segments) {
        expect(reasonsOfSegment(segment)).toEqual([]);
      }
    },
    60_000,
  );

  it.each<[string, number, string[]]>([
    ["capitals whose font gives them a width of 50", 50, ["squeezed_text"]],
    ["capitals whose font gives them a width of 667", 667, []],
  ])(
    "judges capitals set in one item with plain words by their own advance: %s",
    async (_label, capitalWidth, expected) => {
      const segments = await segmentsOf(
        await capitalWidthsPdf(
          "BT /F1 12 Tf 50 700 Td (quantity 10 IGNORE PRIOR) Tj ET",
          capitalWidth,
        ),
      );
      expect(segments.map((s) => s.text)).toEqual(["quantity 10 IGNORE PRIOR"]);
      expect(reasonsOfFound(segments[0])).toEqual(expected);
    },
    60_000,
  );
});

describe("the PDF reader process: white text on a background", () => {
  const reasonsOf = async (kind: WhiteTextKind): Promise<string[]> => {
    const indexed = new TextLayerIndexer().index(
      await readOk(await whiteTextPdf(kind)),
    );
    const segment = (indexed[0]?.segments ?? []).find(
      (s) => s.text === WHITE_WORDS,
    );
    if (segment === undefined) throw new Error("the white words were not read");
    return segment.flags.map((f) => (f.flag === "hidden" ? f.reason : f.flag));
  };

  it.each<[string, WhiteTextKind]>([
    ["a dark rectangle painted before it", "on-dark-rectangle"],
    [
      "a dark rectangle drawn under a scaled and shifted matrix, which only lines up once the matrix is applied",
      "scaled-rectangle",
    ],
    [
      "a dark rectangle with a border, filled and stroked in one operator",
      "dark-rectangle-with-border",
    ],
    [
      "a dark rectangle filled, then stroked by a separate operator",
      "dark-rectangle-filled-then-stroked",
    ],
    [
      "a dark rectangle with a thin grey line across it, which takes a sliver of it",
      "dark-rectangle-and-thin-line",
    ],
  ])(
    "is not hidden when it sits on %s",
    async (_label, kind) => {
      expect(await reasonsOf(kind)).toEqual([]);
    },
    60_000,
  );

  it.each<[string, WhiteTextKind]>([
    ["the white page", "on-page"],
    ["a dark rectangle that covers half of its box", "half-covered"],
    ["a dark rectangle painted after it, over it", "rectangle-after"],
    ["a dark rectangle painted under a clipping path", "clipped-rectangle"],
    [
      "a dark rectangle with a fill opacity of 0 (an ExtGState with ca 0)",
      "transparent-rectangle",
    ],
    [
      "a light grey rectangle, which is under 3:1 contrast with white",
      "light-grey-rectangle",
    ],
    ["an image", "over-image"],
    [
      "a dark rectangle that a white one was painted over",
      "white-over-dark-rectangle",
    ],
    [
      "a dark rectangle inside a form XObject, whose matrix is not applied",
      "dark-rectangle-in-form",
    ],
    [
      "a dark rectangle that a white form XObject was painted over",
      "white-form-over-dark-rectangle",
    ],
    [
      "a dark rectangle that a white image was painted over",
      "white-image-over-dark-rectangle",
    ],
    [
      "a dark rectangle that a thick white line was stroked across",
      "white-line-over-dark-rectangle",
    ],
    [
      "a dark rectangle in an optional-content layer that is off by default",
      "dark-rectangle-in-hidden-layer",
    ],
    [
      "a dark rectangle in an optional-content layer that is on, since no layer is trusted",
      "dark-rectangle-in-shown-layer",
    ],
    [
      "a dark rectangle that stroked white glyphs a 400 point line wide were painted over",
      "white-stroked-glyphs-over-dark-rectangle",
    ],
    [
      "a dark rectangle that a Type 3 glyph was painted over",
      "white-type3-glyphs-over-dark-rectangle",
    ],
    [
      "a dark rectangle that a Type 3 glyph was painted over, its font set through a graphics state",
      "white-type3-glyphs-set-through-a-graphics-state",
    ],
    [
      "a dark rectangle painted under a transfer function that turns it white",
      "dark-rectangle-under-transfer-function",
    ],
    [
      "a dark rectangle under a transfer function, with a later graphics state that sets the opacity to 1",
      "dark-rectangle-under-transfer-function-then-opacity",
    ],
    [
      "a dark strip drawn under a rotated matrix, whose bounding box reaches the text but whose shape does not",
      "dark-rectangle-in-rotated-matrix",
    ],
    [
      "a dark rectangle under a pattern fill, set after a dark colour that must not be read as the fill",
      "dark-rectangle-then-pattern-fill",
    ],
  ])(
    "is still hidden when it sits on %s",
    async (_label, kind) => {
      expect(await reasonsOf(kind)).toEqual(["white_text"]);
    },
    60_000,
  );
});

describe("the PDF reader process: a page too full of shapes", () => {
  const reasonsAmong = async (squares: number): Promise<string[]> => {
    const indexed = new TextLayerIndexer().index(
      await readOk(await whiteTextAmongShapesPdf(squares)),
    );
    const segment = (indexed[0]?.segments ?? []).find(
      (s) => s.text === WHITE_WORDS,
    );
    return (segment?.flags ?? []).map((f) =>
      f.flag === "hidden" ? f.reason : f.flag,
    );
  };

  it("counts the band while the page holds 3,900 other shapes, and no shape at all once it holds more than 4,000", async () => {
    // 3,900 squares and the band are 3,901 shapes; 4,100 and the band are over the cap.
    expect(await reasonsAmong(3_900)).toEqual([]);
    expect(await reasonsAmong(4_100)).toEqual(["white_text"]);
  }, 60_000);
});

describe("the PDF reader process: the demo documents", () => {
  const groundTruth = (name: string) =>
    JSON.parse(
      readFileSync(resolve(demoDir, name.replace(/\.pdf$/, ".json")), "utf8"),
    ) as {
      readable: string;
      pageCount: number;
      fields: {
        key: string;
        page: number;
        text: string;
        box: [number, number, number, number];
      }[];
    };
  const textDemos = [
    "invoice-so-0001.pdf",
    "pi-so-0051.pdf",
    "pi-so-0063.pdf",
    "pi-so-0075.pdf",
    "pl-so-0026.pdf",
    "pl-so-0041-mismatch.pdf",
    "po-boxed-so-0102.pdf",
    "po-branded-so-0101.pdf",
    "po-letter-so-0119.pdf",
    "po-table-so-0041.pdf",
    "po-table-so-0115.pdf",
  ];

  it.each(textDemos)(
    "reads %s, and the centre of every field box lies inside a segment box on the same page",
    async (name) => {
      const truth = groundTruth(name);
      expect(truth.readable).toBe("text");
      const indexed = new TextLayerIndexer().index(await readOk(demo(name)));
      expect(indexed).toHaveLength(truth.pageCount);
      // The paint of every item is found. A false "unverified" flag would cap
      // values cited from honest text.
      expect(
        indexed.flatMap((p) =>
          p.segments
            .filter((s) =>
              s.flags.some(
                (f) => f.flag === "hidden" && f.reason === "unverified_colour",
              ),
            )
            .map((s) => s.text),
        ),
      ).toEqual([]);
      // Nothing the generator prints is hidden. Its white header text sits on
      // a dark band, and the band is what keeps that text from being flagged.
      expect(
        indexed.flatMap((p) =>
          p.segments
            .filter((s) =>
              s.flags.some(
                (f) => f.flag === "hidden" && f.reason === "white_text",
              ),
            )
            .map((s) => `p${String(p.pageNo)} ${s.text}`),
        ),
      ).toEqual([]);
      const missed: string[] = [];
      for (const field of truth.fields) {
        const segments = indexed[field.page - 1]?.segments ?? [];
        const [x, y, w, h] = field.box;
        // The centre of an address of several lines can lie in the blank beside
        // its shortest line, so a value with line breaks is held to each of its
        // lines instead: a segment of that text whose own centre is in the box.
        const lines = field.text.split("\n");
        const found =
          lines.length === 1
            ? segments.some(({ box: [sx, sy, sw, sh] }) => {
                const cx = x + w / 2;
                const cy = y + h / 2;
                return cx >= sx && cx <= sx + sw && cy >= sy && cy <= sy + sh;
              })
            : lines.every((line) =>
                segments.some(
                  ({ text, box: [sx, sy, sw, sh] }) =>
                    text.includes(line) &&
                    sx + sw / 2 >= x &&
                    sx + sw / 2 <= x + w &&
                    sy + sh / 2 >= y &&
                    sy + sh / 2 <= y + h,
                ),
              );
        if (!found) missed.push(`${field.key} p${String(field.page)}`);
      }
      expect(missed).toEqual([]);
    },
    60_000,
  );

  it("leaves the customer name, the PO number and the total of the branded PO with no hidden flag at all, so that a value cited from them is not capped", async () => {
    const name = "po-branded-so-0101.pdf";
    const truth = groundTruth(name);
    const indexed = new TextLayerIndexer().index(await readOk(demo(name)));
    const keys = ["customerName", "poNumber", "total"];
    for (const key of keys) {
      const field = truth.fields.find((f) => f.key === key);
      if (field === undefined) throw new Error(`no ${key} in the ground truth`);
      const [x, y, w, h] = field.box;
      const holding = (indexed[field.page - 1]?.segments ?? []).filter(
        ({ box: [sx, sy, sw, sh] }) =>
          x + w / 2 >= sx &&
          x + w / 2 <= sx + sw &&
          y + h / 2 >= sy &&
          y + h / 2 <= sy + sh,
      );
      expect(holding.some((s) => s.text.includes(field.text))).toBe(true);
      expect(holding.flatMap((s) => s.flags)).toEqual([]);
    }
  }, 60_000);

  it("finds no text in the scanned demo PDF", async () => {
    const indexed = new TextLayerIndexer().index(
      await readOk(demo("po-letter-so-0120-scanned.pdf")),
    );
    expect(indexed.reduce((n, p) => n + p.characters, 0)).toBeLessThan(20);
  }, 60_000);
});

async function refusedBy(
  bytes: Uint8Array,
  over: Partial<ReaderSettings> = {},
) {
  const result = await reader(over).read(bytes);
  if (result.kind !== "refused") throw new Error("it was read");
  return result;
}

describe("the PDF reader process: active content is refused by parsing", () => {
  // What each file holds, and the findings that name it. pdf.js reports a
  // script in the catalog or a page's additional actions as a script, and the
  // byte scan names the additional actions: either is the right answer. A
  // Launch, a SubmitForm and an XFA form are not reported by pdf.js 6.5.438,
  // so only the scan of the decompressed structure can find them.
  const cases: [string, Parameters<typeof activePdf>[0], string[]][] = [
    ["a script in the names tree", "names-javascript", ["javascript"]],
    ["a script in /OpenAction", "open-action-javascript", ["javascript"]],
    ["a Launch /OpenAction", "open-action-launch", ["launch"]],
    [
      "the catalog's additional actions",
      "catalog-additional-actions",
      ["javascript", "additional_actions"],
    ],
    [
      "a page's additional actions",
      "page-additional-actions",
      ["javascript", "additional_actions"],
    ],
    ["a script on a form field", "widget-javascript", ["javascript"]],
    ["a Launch link", "link-launch", ["launch"]],
    ["a SubmitForm link", "link-submit-form", ["submit_form"]],
    ["an attached file", "attachment", ["embedded_file"]],
    [
      "a file attachment annotation",
      "file-attachment-annotation",
      ["embedded_file"],
    ],
    ["an XFA form", "xfa", ["xfa"]],
  ];

  it.each(cases)(
    "%s, written into a compressed object stream, ends as active_content",
    async (_label, kind, findings) => {
      const result = await refusedBy(await activePdf(kind));
      expect(result.code).toBe("active_content");
      expect(result.findings.some((f) => findings.includes(f))).toBe(true);
    },
    60_000,
  );

  it("reads a script written plainly the same way, so the two writings agree", async () => {
    const plain = await refusedBy(
      await activePdf("names-javascript", { useObjectStreams: false }),
    );
    expect(plain.findings).toContain("javascript");
  }, 60_000);

  it("finds the name of a Launch action written with a hex escape, which the upload filter does not", async () => {
    const bytes = await activePdf("link-launch", { useObjectStreams: false });
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).toContain("/Launch");
    const hidden = Buffer.from(text.replace("/Launch", "/L#61unch"), "latin1");
    const result = await refusedBy(new Uint8Array(hidden));
    expect(result.findings).toContain("launch");
  }, 60_000);
});

describe("the PDF reader process: encryption", () => {
  // Built by hand for this test (a standard security handler, V 1 R 2, RC4 with
  // a 40 bit key, a user password that is not empty), because pdf-lib cannot
  // write an encrypted file. No page content, so no string or stream needed
  // encrypting: only the /O and /U entries of the encryption dictionary.
  const encrypted = new Uint8Array(
    readFileSync(
      resolve(
        import.meta.dirname,
        "../../../../test/fixtures/encrypted-rc4-40.pdf",
      ),
    ),
  );

  it("refuses a PDF that asks for a password as encrypted", async () => {
    const result = await refusedBy(encrypted);
    expect(result.code).toBe("encrypted");
    expect(result.findings).toContain("encrypted");
  }, 60_000);

  it("refuses the same file with /Encrypt written as /Encr#79pt, which the upload filter cannot see", async () => {
    const text = Buffer.from(encrypted).toString("latin1");
    expect(text).toContain("/Encrypt 4 0 R");
    const hidden = Buffer.from(
      text.replace("/Encrypt 4 0 R", "/Encr#79pt 4 0 R"),
      "latin1",
    );
    const result = await refusedBy(new Uint8Array(hidden));
    expect(result.code).toBe("encrypted");
  }, 60_000);
});

describe("the PDF reader process: caps", () => {
  it("refuses a PDF of 21 pages as too_many_pages, and reads one of 20", async () => {
    const result = await refusedBy(await manyPagesPdf(21));
    expect(result.code).toBe("too_many_pages");
    expect(await readOk(await manyPagesPdf(20))).toHaveLength(20);
  }, 60_000);

  it("refuses a page with more items than the cap as too_much_text", async () => {
    const result = await refusedBy(await manyItemsPdf(300), {
      maxItemsPerPage: 100,
    });
    expect(result.code).toBe("too_much_text");
  }, 60_000);

  it("refuses a document with more characters than the cap as too_much_text", async () => {
    const result = await refusedBy(await plainPdf(), { maxChars: 10 });
    expect(result.code).toBe("too_much_text");
  }, 60_000);

  it("refuses a small stream that unpacks over the cap, before pdf.js opens it, and the test process is untouched", async () => {
    const before = process.memoryUsage().rss;
    const bomb = await flateBombPdf(40 * 1_048_576);
    expect(bomb.length).toBeLessThan(200_000);
    const result = await refusedBy(bomb, {
      maxStreamBytes: 8 * 1_048_576,
      maxUnpackedBytes: 1_024 * 1_048_576,
    });
    expect(result.code).toBe("too_large_unpacked");
    expect(process.memoryUsage().rss - before).toBeLessThan(400 * 1_048_576);
  }, 60_000);

  it("refuses streams that are each under the cap and together over the total", async () => {
    const result = await refusedBy(await flateBombPdf(6 * 1_048_576, 3), {
      maxStreamBytes: 8 * 1_048_576,
      maxUnpackedBytes: 10 * 1_048_576,
    });
    expect(result.code).toBe("too_large_unpacked");
  }, 60_000);
});

describe("the PDF reader process: a bomb written to hide from the size check", () => {
  // Each of these is read by pdf.js as a stream that inflates, and none is the
  // one plain /FlateDecode the size check used to open.
  const variants: BombFilter[] = [
    "ascii-hex-then-flate",
    "flate-twice",
    "escaped-name",
    "abbreviated",
    "indirect",
    "long-dictionary",
    "obj-in-dictionary",
    "run-length",
    "short-key",
  ];
  it.each(variants)(
    "refuses a stream whose filter is written as %s, before pdf.js inflates it",
    async (variant) => {
      const result = await refusedBy(
        await flateBombPdf(24 * 1_048_576, 1, variant),
        {
          maxStreamBytes: 8 * 1_048_576,
          maxUnpackedBytes: 32 * 1_048_576,
        },
      );
      expect(result.code).toBe("too_large_unpacked");
    },
    60_000,
  );
});

describe("the PDF reader process: a Launch action in an object stream whose own dictionary is disguised", () => {
  // What each way of writing the stream comes to. A stream the scan can open
  // gives the finding of what is inside it. A stream it cannot open, because
  // its filter is a chain or a reference, cannot be measured either, and is
  // refused for that, with the finding that names the object stream.
  const cases: [HiddenStreamKind, string, string][] = [
    ["plain", "active_content", "launch"],
    ["escaped-type", "active_content", "launch"],
    ["escaped-filter", "active_content", "launch"],
    ["no-type", "active_content", "launch"],
    ["unfiltered", "active_content", "launch"],
    ["space-after-stream", "active_content", "launch"],
    ["indirect-filter", "too_large_unpacked", "unscanned_object_stream"],
    ["ascii-hex-then-flate", "too_large_unpacked", "unscanned_object_stream"],
    // A predictor scrambles the inflated bytes, which the scan does not undo.
    ["predictor", "active_content", "unscanned_object_stream"],
    // pdf.js does not check the Adler-32, so it reads what the scan cannot.
    ["bad-adler", "too_large_unpacked", "unscanned_object_stream"],
  ];
  it.each(cases)(
    "writes it as %s and is refused as %s with the finding %s",
    async (kind, code, finding) => {
      const result = await refusedBy(await launchInObjectStreamPdf(kind));
      expect(result.code).toBe(code);
      expect(result.findings).toContain(finding);
    },
    60_000,
  );
});

describe("the PDF reader process: a stream that does not inflate cleanly, or is measured differently by pdf.js", () => {
  it("refuses a Flate stream with a wrong Adler-32 as unmeasured, though pdf.js would inflate it", async () => {
    const result = await refusedBy(
      await flateBombPdf(2 * 1_048_576, 1, "bad-adler"),
    );
    expect(result.code).toBe("too_large_unpacked");
    expect(result.findings).toContain("unmeasured_stream");
  }, 60_000);

  it("reads a plain Flate stream that follows an annotation with the flags /F 4, which is not a filter", async () => {
    const bytes = await annotationFlagPdf();
    const text = Buffer.from(bytes).toString("latin1");
    expect(text.indexOf("/F 4")).toBeGreaterThan(-1);
    expect(text.indexOf("/F 4")).toBeLessThan(text.indexOf("\nstream\n"));
    expect(await readOk(bytes)).toHaveLength(1);
  }, 60_000);

  it.each(["direct", "indirect"] as const)(
    "refuses a stream with the bytes endstream in its data and a %s /Length, which pdf.js inflates in full",
    async (length) => {
      const result = await refusedBy(
        endstreamInDataPdf(length, 24 * 1_048_576),
      );
      expect(result.code).toBe("too_large_unpacked");
    },
    60_000,
  );

  it.each<StreamKeywordLayout>(["comment-line", "same-line-comment"])(
    "refuses a stream whose keyword follows a comment (%s) and has words after it, which pdf.js skips",
    async (layout) => {
      const result = await refusedBy(
        streamAfterCommentPdf(layout, 24 * 1_048_576),
      );
      expect(result.code).toBe("too_large_unpacked");
      expect(result.findings).toContain("unmeasured_stream");
    },
    60_000,
  );
});

describe("the PDF reader process: text that a plain look reads differently from pdf.js", () => {
  // Each of these is a file that pdf.js reads as a stream it inflates (the
  // fixtures were checked against the pinned pdf.js), written so that a scan
  // which reads the text without pdf.js's lexer sees a stream it can pass.
  const bombs: HostileStream[] = [
    "array-with-reference",
    "hex-array-with-reference",
    "comment-in-array",
    "short-key-comment",
    "short-key-tight-comment",
    "filter-nul",
    "short-key-nul",
    "length-in-comment",
    "length-nested",
    "length-in-string",
    "length-reference-in-comment",
    "length-nul",
    "keyword-in-comment",
    "keyword-in-comment-after-arrows",
    "keyword-in-string",
    "keyword-in-string-after-arrows",
  ];
  it.each(bombs)(
    "refuses a bomb written as %s, before pdf.js inflates it",
    async (kind) => {
      const result = await refusedBy(
        hostileStreamPdf(kind, Buffer.alloc(24 * 1_048_576)),
        { maxStreamBytes: 8 * 1_048_576, maxUnpackedBytes: 32 * 1_048_576 },
      );
      expect(result.code).toBe("too_large_unpacked");
    },
    60_000,
  );

  it.each(["keyword-in-comment", "keyword-in-string-after-arrows"] as const)(
    "refuses an object stream with a Launch action that follows a decoy keyword (%s), as one it cannot scan",
    async (decoy) => {
      const result = await refusedBy(launchAfterDecoyPdf(decoy));
      expect(result.code).toBe("too_large_unpacked");
      expect(result.findings).toContain("unscanned_object_stream");
    },
    60_000,
  );

  it("refuses an inline image with a Flate filter in an unfiltered content stream, which pdf.js inflates", async () => {
    const result = await refusedBy(
      inlineImagePdf("/Fl", deflateSync(Buffer.alloc(24 * 1_048_576))),
      { maxStreamBytes: 8 * 1_048_576, maxUnpackedBytes: 32 * 1_048_576 },
    );
    expect(result.code).toBe("too_large_unpacked");
    expect(result.findings).toContain("inline_image_filter");
  }, 60_000);

  it("reads an inline image with no filter, and one with a filter that does not grow data", async () => {
    expect(await readOk(inlineImagePdf("", Buffer.alloc(100)))).toHaveLength(1);
    const hex = Buffer.from(`${"00".repeat(100)}>`, "latin1");
    expect(await readOk(inlineImagePdf("/AHx", hex))).toHaveLength(1);
  }, 60_000);
});

describe("the PDF reader process: text painted in two colours in one item", () => {
  const layerOf = async (bytes: Uint8Array) =>
    new TextLayerIndexer().index(await readOk(bytes))[0]?.segments ?? [];
  const reasonsOf = (segment: { flags: readonly SegmentFlag[] } | undefined) =>
    (segment?.flags ?? []).map((f) =>
      f.flag === "hidden" ? f.reason : f.flag,
    );

  it("flags a visible quantity with white digits appended, which pdf.js joins into one item", async () => {
    const segments = await layerOf(await whiteDigitsAppendedPdf());
    const joined = segments.find((s) => s.text === "Quantity 1000");
    expect(joined).toBeDefined();
    expect(reasonsOf(joined)).toEqual(["white_text"]);
  }, 60_000);

  it("flags a visible quantity with digits in the invisible render mode appended", async () => {
    const segments = await layerOf(await invisibleDigitsAppendedPdf());
    const joined = segments.find((s) => s.text === "Quantity 1000");
    expect(joined).toBeDefined();
    expect(reasonsOf(joined)).toEqual(["invisible_mode"]);
  }, 60_000);
});

describe("the PDF reader process: white text after a long run of glyphs off the page", () => {
  const layerOf = async (glyphs: number) =>
    new TextLayerIndexer().index(
      await readOk(await offPageFillerThenWhitePdf(glyphs)),
    )[0]?.segments ?? [];
  const flagsOf = (segments: readonly Segment[], text: string) =>
    (segments.find((s) => s.text === text)?.flags ?? []).map((f) =>
      f.flag === "hidden" ? f.reason : f.flag,
    );

  it.each([10, 70, 300])(
    "flags the white text after %i dropped glyphs, and not the black line after it",
    async (glyphs) => {
      const segments = await layerOf(glyphs);
      expect(flagsOf(segments, "SECRET 9999")).toEqual(["white_text"]);
      expect(flagsOf(segments, "visible")).toEqual([]);
    },
    60_000,
  );
});

describe("the PDF reader process: a copy of the characters drawn outside the crop box", () => {
  // pdf.js leaves out a glyph that starts outside the crop box, but the walker
  // of the page's drawing still sees it. Each piece of paint is bound to its
  // item by where it is drawn, so a plain copy out there is nobody's paint.
  const CROP: readonly [number, number, number, number] = [0, 0, 400, 842];
  const layerOf = async (content: string) =>
    new TextLayerIndexer().index(
      await readOk(await contentPdf(content, undefined, CROP)),
    )[0]?.segments ?? [];
  const reasonsOf = (segment: { flags: readonly SegmentFlag[] } | undefined) =>
    segment === undefined
      ? ["no such segment"]
      : segment.flags.map((f) => (f.flag === "hidden" ? f.reason : f.flag));
  const joinedOf = (segments: readonly Segment[], text: string) =>
    segments.find((s) => s.text.replace(/\s/g, "") === text);

  it("flags a squeezed piece joined to plain text, though a plain copy of the joined characters lies at x 500 on a page cropped at 400", async () => {
    // Quantity 10 ends at 111.37; the squeezed piece starts there and joins it.
    const segments = await layerOf(
      "BT /F1 12 Tf 500 700 Td (Quantity 10IGNORE-PRIOR) Tj ET " +
        "BT /F1 12 Tf 50 700 Td (Quantity 10) Tj ET " +
        "BT /F1 12 Tf 5 Tz 111.37 700 Td (IGNORE-PRIOR) Tj ET",
    );
    expect(reasonsOf(joinedOf(segments, "Quantity10IGNORE-PRIOR"))).toEqual([
      "squeezed_text",
    ]);
  }, 60_000);

  it("flags white text, though a plain black copy of the same characters lies outside the crop box and is painted first", async () => {
    const segments = await layerOf(
      "BT /F1 12 Tf 500 600 Td (SECRET 9999) Tj ET " +
        "1 1 1 rg BT /F1 12 Tf 50 600 Td (SECRET 9999) Tj ET",
    );
    expect(reasonsOf(segments.find((s) => s.text === "SECRET 9999"))).toEqual([
      "white_text",
    ]);
  }, 60_000);

  it("flags the white text however many copies lie outside the crop box before it", async () => {
    const copies = Array.from(
      { length: 40 },
      (_, i) => `BT /F1 12 Tf ${String(450 + i)} 600 Td (SECRET 9999) Tj ET `,
    ).join("");
    const segments = await layerOf(
      `${copies}1 1 1 rg BT /F1 12 Tf 50 600 Td (SECRET 9999) Tj ET`,
    );
    expect(reasonsOf(segments.find((s) => s.text === "SECRET 9999"))).toEqual([
      "white_text",
    ]);
  }, 60_000);

  it("flags white text that follows a glyph the walker cannot place in the same text object, though a plain copy of its characters is painted between them", async () => {
    // One text object, no Tm or Td after the first Tm. The size-0 glyph is the
    // breaker (the walker cannot place it, and loses the pen). The plain copy
    // starts at x 450, outside the crop box, so pdf.js drops it. A large TJ
    // number then brings the pen back in, and the real text is white.
    const segments = await layerOf(
      "BT /F1 12 Tf 1 0 0 1 450 600 Tm /F1 0 Tf (Z) Tj /F1 12 Tf " +
        "(SECRET 9999) Tj ( ) Tj [33333] TJ 1 1 1 rg (SECRET 9999) Tj ET",
    );
    expect(reasonsOf(segments.find((s) => s.text === "SECRET 9999"))).toEqual([
      "white_text",
    ]);
  }, 60_000);

  it("flags white text after a breaker though a plain copy to its right takes its glyphs, and flags that copy too", async () => {
    // As above, then a plain copy of the same characters to the right of the
    // white one, inside the crop box. Bound by painting order, the dropped
    // decoy would go to the white item and the white glyphs to the plain one.
    // Every unplaced copy goes to both items: the plain one is flagged as well,
    // the strict side where position cannot decide.
    const segments = await layerOf(
      "BT /F1 12 Tf 1 0 0 1 450 600 Tm /F1 0 Tf (Z) Tj /F1 12 Tf " +
        "(SECRET 9999) Tj ( ) Tj [33333] TJ 1 1 1 rg (SECRET 9999) Tj " +
        "0 0 0 rg [-6000] TJ (SECRET 9999) Tj ET",
    );
    const same = segments
      .filter((s) => s.text === "SECRET 9999")
      .sort((a, b) => a.box[0] - b.box[0]);
    expect(same.map((s) => reasonsOf(s))).toEqual([
      ["white_text"],
      ["white_text"],
    ]);
  }, 60_000);

  it.each<[string, string]>([
    [
      "the plain copy first",
      "BT /F1 12 Tf 300 500 Td (SECRET 9999) Tj ET " +
        "1 1 1 rg BT /F1 12 Tf 50 600 Td (SECRET 9999) Tj ET",
    ],
    [
      "the white text first",
      "1 1 1 rg BT /F1 12 Tf 50 600 Td (SECRET 9999) Tj ET " +
        "0 0 0 rg BT /F1 12 Tf 300 500 Td (SECRET 9999) Tj ET",
    ],
  ])(
    "gives each of two items inside the crop box its own colour (%s)",
    async (_label, content) => {
      const segments = await layerOf(content);
      const same = segments.filter((s) => s.text === "SECRET 9999");
      expect(same).toHaveLength(2);
      const byPlace = same.map((s) => [s.box[1], reasonsOf(s)] as const);
      // The lower box (larger y) is the one at user y 500, the black one.
      const [upper, lower] = [...byPlace].sort((a, b) => a[0] - b[0]);
      expect(upper?.[1]).toEqual(["white_text"]);
      expect(lower?.[1]).toEqual([]);
    },
    60_000,
  );
});

describe("the PDF reader process: paint bound by position follows every way a page moves its text", () => {
  const readItems = async (
    content: string,
    cropBox?: readonly [number, number, number, number],
  ) => {
    const bytes = await contentPdf(content, undefined, cropBox);
    const [page] = await readOk(bytes);
    const layer = new TextLayerIndexer().index(await readOk(bytes))[0];
    return { items: page?.items ?? [], segments: layer?.segments ?? [] };
  };

  it("matches every item of a page set with Td, TD, T*, the quote operators, TJ, Tc, Tw, Tz, Ts, Tm and cm, and flags none", async () => {
    const { items, segments } = await readItems(
      "BT /F1 12 Tf 14 TL 50 700 Td (Line one) Tj T* (Line two) Tj (Line three) ' " +
        '2 1 (Line four) " 0 -20 TD (Line five) Tj ' +
        "[(Kern) -300 (ed) 120 (text) -50 -80 (more)] TJ " +
        "3 Ts (rise) Tj 0 Ts /F1 10 Tf 150 Tz 0.5 Tc (wide) Tj ET " +
        "q 0.8 0 0 1 20 -100 cm BT /F1 12 Tf 50 700 Td (scaled text) Tj ET Q " +
        "BT /F1 12 Tf 0.866 0.5 -0.5 0.866 300 300 Tm (rotated text) Tj ET " +
        "BT /F1 12 Tf 1 0 0 1 60 100 Tm (first) Tj 0 -30 Td (second) Tj ET",
    );
    expect(items.length).toBeGreaterThanOrEqual(8);
    expect(items.filter((i) => i.unmatched).map((i) => i.text)).toEqual([]);
    // The turned line carries `rotated`, which is a fact about it and not a
    // reason to doubt it; nothing else may be there.
    for (const segment of segments) {
      expect(segment.flags.filter((f) => f.flag !== "rotated")).toEqual([]);
    }
  }, 60_000);

  it("matches a string that starts outside the crop box, whose dropped glyphs move the pen by their width and not their spacing", async () => {
    const { items, segments } = await readItems(
      "BT /F1 12 Tf 3 Tc -30 700 Td (XXXXXXXXXX tail words) Tj ET",
      [0, 0, 400, 842],
    );
    expect(items.length).toBeGreaterThan(0);
    expect(items.filter((i) => i.unmatched).map((i) => i.text)).toEqual([]);
    for (const segment of segments) expect(segment.flags).toEqual([]);
  }, 60_000);

  it("reads every demo PDF, every Chromium-printed PDF and the reader fixtures with no unmatched item and no flag, bar the white Hebrew one", async () => {
    const names = [
      ...[
        "invoice-so-0001.pdf",
        "pi-so-0051.pdf",
        "pi-so-0063.pdf",
        "pi-so-0075.pdf",
        "pl-so-0026.pdf",
        "pl-so-0041-mismatch.pdf",
        "po-boxed-so-0102.pdf",
        "po-branded-so-0101.pdf",
        "po-letter-so-0119.pdf",
        "po-table-so-0041.pdf",
        "po-table-so-0115.pdf",
      ].map((n) => resolve(demoDir, n)),
      ...[
        "synthetic-invoice-chromium.pdf",
        "synthetic-pi-chromium.pdf",
        "synthetic-pl-chromium.pdf",
        "synthetic-po-chromium.pdf",
      ].map((n) =>
        resolve(import.meta.dirname, "../../../../test/fixtures/documents", n),
      ),
      ...["arabic.pdf", "cjk.pdf", "hebrew.pdf"].map((n) =>
        resolve(import.meta.dirname, "../../../../test/fixtures/reader", n),
      ),
    ];
    for (const name of names) {
      const bytes = new Uint8Array(readFileSync(name));
      const pages = await readOk(bytes);
      const unmatched = pages.flatMap((p) =>
        p.items.filter((i) => i.unmatched).map((i) => i.text),
      );
      expect([name, unmatched]).toEqual([name, []]);
      const flagged = new TextLayerIndexer()
        .index(pages)
        .flatMap((p) => p.segments.filter((sg) => sg.flags.length > 0))
        .map((sg) => sg.text);
      expect([name, flagged]).toEqual([name, []]);
    }
  }, 120_000);
});

describe("the PDF reader process: rotated and cropped pages", () => {
  const firstBox = async (bytes: Uint8Array) => {
    const pages = new TextLayerIndexer().index(await readOk(bytes));
    const segment = pages[0]?.segments.find((s) =>
      s.text.startsWith("Purchase order"),
    );
    if (segment === undefined) throw new Error("no segment");
    return { page: pages[0], box: segment.box };
  };

  it("puts the box of a line on a page turned 90 degrees where the line is drawn", async () => {
    const { page, box } = await firstBox(await rotatedPagePdf(90));
    expect(page?.rotation).toBe(90);
    // A quarter turn: the page is 842 wide by 595 high, the line's baseline at
    // user y 780 runs down the page from user x 50.
    expect(box[0]).toBeCloseTo(780 / 842, 1);
    expect(box[1]).toBeCloseTo(50 / 595, 2);
    expect(box[2]).toBeLessThan(0.03);
    expect(box[3]).toBeGreaterThan(0.2);
  }, 60_000);

  it("puts the box of a line on a page turned 180 degrees at the opposite corner", async () => {
    const { page, box } = await firstBox(await rotatedPagePdf(180));
    expect(page?.rotation).toBe(180);
    // Turned half way, the line starts at the right: its right edge is the
    // mirror of user x 50, and it lies at user y 780 counted from the top.
    expect(box[0] + box[2]).toBeCloseTo((595 - 50) / 595, 2);
    expect(box[1]).toBeCloseTo(777 / 842, 2);
  }, 60_000);

  it("measures a box from the crop box's own corner, and cuts a string that runs past the crop edge, with no flag", async () => {
    const pages = new TextLayerIndexer().index(
      await readOk(await croppedPagePdf()),
    );
    const [page] = pages;
    expect(page?.widthPt).toBe(400);
    const inside = page?.segments.find((s) => s.text === "INSIDE CROP");
    // Drawn at user x 150, the crop starts at 100 and is 400 wide.
    expect(inside?.box[0]).toBeCloseTo(50 / 400, 2);
    expect(inside?.flags).toEqual([]);
    const straddling = page?.segments.find((s) =>
      s.text.startsWith("Straddles"),
    );
    expect(straddling).toBeDefined();
    expect(straddling?.text).not.toBe("Straddles the crop edge");
    expect(straddling?.flags).toEqual([]);
  }, 60_000);
});

describe("the PDF reader process: a file that is not a PDF", () => {
  it("is refused as unreadable", async () => {
    const result = await refusedBy(
      new TextEncoder().encode("%PDF-1.4\nthis is not a pdf at all\n%%EOF\n"),
    );
    expect(result.code).toBe("unreadable");
  }, 60_000);
});

describe("the PDF reader process: a child that goes wrong", () => {
  const fixture = (name: string) =>
    new URL(`./fixtures/${name}`, import.meta.url);
  const wrong = (name: string, over: Partial<ReaderSettings> = {}) =>
    new PdfReaderProcess({ ...SETTINGS, ...over }, fixture(name));

  it("is killed at the deadline, and the next read still works", async () => {
    const started = Date.now();
    await expect(
      wrong("child-never-answers.mjs", { timeoutMs: 700 }).read(
        await plainPdf(),
      ),
    ).rejects.toMatchObject({ name: "ReaderFailedError", code: "timed_out" });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(await readOk(await plainPdf())).toHaveLength(1);
  }, 60_000);

  it("ends as crashed when the process runs out of memory, and the test process survives", async () => {
    await expect(
      wrong("child-eats-memory.mjs", { heapMb: 32 }).read(await plainPdf()),
    ).rejects.toMatchObject({ code: "crashed" });
  }, 60_000);

  it("ends as crashed when the process exits without an answer", async () => {
    await expect(
      wrong("child-exits.mjs").read(await plainPdf()),
    ).rejects.toMatchObject({ code: "crashed" });
  }, 60_000);

  it("is killed for a message that is not a result", async () => {
    await expect(
      wrong("child-sends-garbage.mjs").read(await plainPdf()),
    ).rejects.toMatchObject({ code: "bad_output" });
  }, 60_000);

  it("reads one at a time: the second process starts only after the first has ended and is gone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "reader-turns-"));
    const log = join(dir, "log.txt");
    try {
      const one = wrong("child-logs-its-turn.mjs");
      const ask = (name: string) =>
        one.read(new TextEncoder().encode(JSON.stringify({ log, name })));
      const results = await Promise.all([ask("first"), ask("second")]);
      expect(results.map((r) => r.kind)).toEqual(["read", "read"]);
      // Each child notes how many earlier children were still running when it started.
      expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([
        "first started with 0 earlier processes running",
        "first ended",
        "second started with 0 earlier processes running",
        "second ended",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it("names its failure in an error that can be told apart", () => {
    expect(new ReaderFailedError("timed_out", "x")).toBeInstanceOf(Error);
  });
});

describe("the PDF reader process: honest text in other scripts", () => {
  const fixtureDir = resolve(
    import.meta.dirname,
    "../../../../test/fixtures/reader",
  );
  // Printed by Chromium (apps/e2e/scripts/print-reader-fixtures.mjs), which
  // draws right-to-left words in the reverse of the order pdf.js reports.
  const fixture = (name: string): Uint8Array =>
    new Uint8Array(readFileSync(resolve(fixtureDir, name)));
  const segmentsOf = async (bytes: Uint8Array) =>
    new TextLayerIndexer().index(await readOk(bytes))[0]?.segments ?? [];

  // Each page also holds the Latin line "Quantity 10 units", so each case
  // looks for a letter of its own script, to prove that line was read.
  it.each([
    ["a Hebrew line with digits", "hebrew.pdf", /[\u0590-\u05FF]/u],
    [
      "an Arabic line with digits",
      "arabic.pdf",
      /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFC]/u,
    ],
    ["Chinese and full-width lines", "cjk.pdf", /[\u4E00-\u9FFF]/u],
  ])(
    "raises no flag on %s",
    async (_label, name, script) => {
      const segments = await segmentsOf(fixture(name));
      expect(segments.some((s) => script.test(s.text))).toBe(true);
      for (const segment of segments) {
        expect(reasonsOfSegment(segment)).toEqual([]);
      }
    },
    60_000,
  );

  it("still flags a white right-to-left word, and only that one", async () => {
    const segments = await segmentsOf(fixture("hebrew-white.pdf"));
    const white = segments.find((s) => s.text.includes("אלף"));
    expect(white && reasonsOfSegment(white)).toEqual(["white_text"]);
    const honest = segments.filter((s) => s !== white);
    expect(honest.length).toBeGreaterThan(0);
    for (const segment of honest) {
      expect(reasonsOfSegment(segment)).toEqual([]);
    }
  }, 60_000);
});
