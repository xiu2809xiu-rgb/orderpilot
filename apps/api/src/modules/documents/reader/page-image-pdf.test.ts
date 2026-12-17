import { deflateSync } from "node:zlib";
import {
  PDFName,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  A4,
  BLACK,
  BLUE,
  CHROMIUM_JPEG_420,
  FULL_PAGE,
  GREEN,
  RED,
  WHITE,
  jbig2BlackPage,
  jpegPattern,
  patternColor,
  pdfOfPages,
  place,
  pngPattern,
  rawImage,
  scanPage,
  scanWithScript,
  type Rgb,
} from "../../../../test/support/scan-pdfs.js";
import { decodeJpeg } from "../../../../test/support/scan-images.js";
import type { PageImageCaps } from "./page-image-messages.js";
import {
  PageImageProcess,
  type PageImageSettings,
} from "./page-image-process.js";

const CAPS: PageImageCaps = {
  maxEdge: 1568,
  maxTokens: 1568,
  longEdge: 1568,
  maxMegapixels: 24,
  maxBytes: 3_000_000,
};
const SETTINGS: PageImageSettings = {
  ...CAPS,
  timeoutMs: 30_000,
  heapMb: 512,
  pdf: {
    maxPages: 20,
    maxStreamBytes: 64 * 1_048_576,
    maxUnpackedBytes: 256 * 1_048_576,
    maxImagePixels: 24_000_000,
  },
};

type Decoded = ReturnType<typeof decodeJpeg>;

/** Draws page 1 of a PDF in the child and decodes the picture the model would be shown. */
async function drawn(
  bytes: Uint8Array,
  settings: PageImageSettings = SETTINGS,
  pageNo = 1,
): Promise<Decoded> {
  const result = await new PageImageProcess(settings).readPdfPage(
    bytes,
    pageNo,
  );
  if (result.kind !== "image") {
    throw new Error(`Not drawn: ${result.code}`);
  }
  expect(result.image.mediaType).toBe("image/jpeg");
  return decodeJpeg(result.image.bytes);
}

/** The colour at a place on the page, as fractions of its width and of its height from the top. */
function colorAt(picture: Decoded, fx: number, fy: number): number[] {
  const x = Math.min(picture.width - 1, Math.floor(fx * picture.width));
  const y = Math.min(picture.height - 1, Math.floor(fy * picture.height));
  const at = (y * picture.width + x) * 4;
  return [
    picture.data[at] ?? -1,
    picture.data[at + 1] ?? -1,
    picture.data[at + 2] ?? -1,
  ];
}

/** JPEG moves a flat colour by a few levels, and an edge more: this is the tolerance, in levels a channel. */
const TOLERANCE = 45;

function expectColor(
  picture: Decoded,
  fx: number,
  fy: number,
  want: Rgb,
  label: string,
): void {
  const got = colorAt(picture, fx, fy);
  const off = Math.max(...got.map((v, i) => Math.abs(v - (want[i] ?? 0))));
  expect(
    off,
    `${label}: at (${String(fx)}, ${String(fy)}) the picture is ${got.join(",")}, expected ${want.join(",")}`,
  ).toBeLessThanOrEqual(TOLERANCE);
}

/** The three regions of the pattern, for a picture drawn over the whole page. */
function expectPatternOverPage(picture: Decoded): void {
  expectColor(picture, 0.25, 0.7, RED, "left half");
  expectColor(picture, 0.75, 0.25, GREEN, "top right");
  expectColor(picture, 0.75, 0.75, BLUE, "bottom right");
}

describe("a scanned PDF page drawn for the vision model (ADR 0085)", () => {
  it("draws a DCT image over the page, at the size the sizer gives and in the page's own proportions", async () => {
    const pdf = await scanPage(async (doc, page) => {
      const image = await doc.embedJpg(jpegPattern(400, 566));
      place(page, image.ref, { matrix: FULL_PAGE });
    });
    const picture = await drawn(pdf);
    // 400 x 566 pixels is the best scan on the page: it is not made larger.
    expect([picture.width, picture.height]).toEqual([
      400,
      Math.round(400 * (A4[1] / A4[0])),
    ]);
    expectPatternOverPage(picture);
    // The black square near the top left corner of the scan.
    expectColor(picture, 0.05, 0.035, BLACK, "square");
  });

  it("brings a large scan down to the long edge by area averaging, and keeps a thin line visible", async () => {
    // 2480 x 3508 is A4 at 300 dpi. A one-pixel black line over white would vanish
    // under nearest-neighbour sampling at this reduction; averaging keeps it grey.
    const w = 2480;
    const h = 3508;
    const pixels = new Uint8Array(w * h * 4).fill(255);
    for (let x = 0; x < w; x += 1) {
      const at = (1000 * w + x) * 4;
      pixels[at] = pixels[at + 1] = pixels[at + 2] = 0;
    }
    const pdf = await scanPage((doc, page) => {
      const ref = rawImage(
        doc,
        { Width: w, Height: h, ColorSpace: "DeviceRGB", BitsPerComponent: 8 },
        rgbOf(pixels),
      );
      place(page, ref, { matrix: FULL_PAGE });
    });
    const picture = await drawn(pdf);
    expect(Math.max(picture.width, picture.height)).toBeLessThanOrEqual(1568);
    const row = Math.round((1000 / h) * picture.height);
    const darkest = Math.min(
      ...[row - 1, row, row + 1].map((y) =>
        Math.min(...colorAt(picture, 0.5, y / picture.height)),
      ),
    );
    expect(darkest, "the line's row is darker than the page").toBeLessThan(200);
    expect(darkest, "but not black: it is averaged").toBeGreaterThan(20);
  }, 60_000);

  it("draws a Flate RGB image (a PNG inside the PDF)", async () => {
    const pdf = await scanPage(async (doc, page) => {
      const image = await doc.embedPng(pngPattern(300, 424));
      place(page, image.ref, { matrix: FULL_PAGE });
    });
    expectPatternOverPage(await drawn(pdf));
  });

  it("draws a 4:2:0 JPEG that Chromium encoded", async () => {
    const pdf = await scanPage(async (doc, page) => {
      const image = await doc.embedJpg(CHROMIUM_JPEG_420);
      place(page, image.ref, { matrix: FULL_PAGE });
    });
    expectPatternOverPage(await drawn(pdf));
  });

  it("draws a JBIG2 image, which pdf.js decodes with a wasm module from its own folder", async () => {
    const picture = await drawn(await jbig2BlackPage());
    expectColor(picture, 0.5, 0.5, BLACK, "the whole page is black");
  });

  it("draws a 1-bit grey image, a set bit being white", async () => {
    // 64 x 80, blocks of 8 x 8: white where block column and row sum to an even number.
    const w = 64;
    const h = 80;
    const rowBytes = w / 8;
    const bits = new Uint8Array(rowBytes * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (((x >> 3) + (y >> 3)) % 2 === 0) {
          const at = y * rowBytes + (x >> 3);
          bits[at] = (bits[at] ?? 0) | (0x80 >> (x & 7));
        }
      }
    }
    const pdf = await scanPage((doc, page) => {
      const ref = rawImage(
        doc,
        { Width: w, Height: h, ColorSpace: "DeviceGray", BitsPerComponent: 1 },
        bits,
      );
      place(page, ref, { matrix: FULL_PAGE });
    });
    const picture = await drawn(pdf);
    // Block (0, 0) is white, block (1, 0) is black: centres at 1/16 and 3/16 of the width.
    expectColor(picture, 1 / 16, 1 / 20, WHITE, "block 0,0");
    expectColor(picture, 3 / 16, 1 / 20, BLACK, "block 1,0");
    expectColor(picture, 1 / 16, 3 / 20, BLACK, "block 0,1");
  });

  it("draws an image mask in the fill colour in force, and leaves the rest of the page white", async () => {
    const w = 64;
    const h = 80;
    const rowBytes = w / 8;
    // A bit of 0 paints: the left half of every row paints, the right half does not.
    const bits = new Uint8Array(rowBytes * h);
    for (let y = 0; y < h; y += 1) {
      for (let b = rowBytes / 2; b < rowBytes; b += 1) {
        bits[y * rowBytes + b] = 0xff;
      }
    }
    const pdf = await scanPage((doc, page) => {
      const ref = rawImage(
        doc,
        { Width: w, Height: h, ImageMask: true, BitsPerComponent: 1 },
        bits,
      );
      place(page, ref, { matrix: FULL_PAGE, fill: BLUE });
    });
    const picture = await drawn(pdf);
    expectColor(picture, 0.25, 0.5, BLUE, "painted half, in the fill colour");
    expectColor(picture, 0.75, 0.5, WHITE, "unpainted half");
  });

  it("draws an image with a soft mask: the masked half shows the paper", async () => {
    const w = 50;
    const h = 50;
    const color = new Uint8Array(w * h * 3).fill(200);
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) mask[y * w + x] = x < 25 ? 255 : 0;
    }
    const pdf = await scanPage((doc, page) => {
      const maskRef = rawImage(
        doc,
        { Width: w, Height: h, ColorSpace: "DeviceGray", BitsPerComponent: 8 },
        mask,
      );
      const ref = rawImage(
        doc,
        {
          Width: w,
          Height: h,
          ColorSpace: "DeviceRGB",
          BitsPerComponent: 8,
          SMask: maskRef,
        },
        color,
      );
      place(page, ref, { matrix: [300, 0, 0, 300, 50, 442] });
    });
    const picture = await drawn(pdf);
    // The image covers x 50..350 and y 442..742 (up from the foot): its left half shows.
    expectColor(
      picture,
      120 / 595,
      1 - 592 / 842,
      [200, 200, 200],
      "visible half",
    );
    expectColor(picture, 280 / 595, 1 - 592 / 842, WHITE, "masked half");
  });

  it("draws an inline image, whose pixels are in the content stream", async () => {
    // 100 x 100, four quadrants: red and green above, blue and black below.
    const size = 100;
    const pixels = Buffer.alloc(size * size * 3);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const top = y < size / 2;
        const left = x < size / 2;
        const [r, g, b] = top ? (left ? RED : GREEN) : left ? BLUE : BLACK;
        pixels.set([r, g, b], (y * size + x) * 3);
      }
    }
    const pdf = await scanPage((doc, page) => {
      const content = Buffer.concat([
        Buffer.from(
          `q 400 0 0 400 100 300 cm BI /W ${String(size)} /H ${String(size)} /CS /RGB /BPC 8 ID `,
          "latin1",
        ),
        pixels,
        Buffer.from("\nEI Q", "latin1"),
      ]);
      page.node.set(
        PDFName.of("Contents"),
        doc.context.register(doc.context.stream(content)),
      );
    });
    const picture = await drawn(pdf);
    // The image covers x 100..500 and y 300..700 up from the foot.
    const at = (x: number, y: number) => [x / 595, 1 - y / 842] as const;
    expectColor(picture, ...at(200, 600), RED, "top left");
    expectColor(picture, ...at(400, 600), GREEN, "top right");
    expectColor(picture, ...at(200, 400), BLUE, "bottom left");
    expectColor(picture, ...at(400, 400), BLACK, "bottom right");
  });

  it("draws two images on one page, each where it was placed", async () => {
    const pdf = await scanPage(async (doc, page) => {
      const left = await doc.embedJpg(jpegPattern(200, 300));
      const right = await doc.embedPng(pngPattern(200, 300));
      place(page, left.ref, { matrix: [270, 0, 0, 400, 20, 200] });
      place(page, right.ref, { matrix: [270, 0, 0, 400, 305, 200] });
    });
    const picture = await drawn(pdf);
    // A point of an image: u across, v up from its foot, as the matrix takes it.
    const at = (x: number, y: number, u: number, v: number) =>
      [(x + u * 270) / 595, 1 - (y + v * 400) / 842] as const;
    for (const x of [20, 305]) {
      for (const [u, v] of [
        [0.25, 0.7],
        [0.75, 0.25],
        [0.75, 0.75],
      ] as const) {
        const [fx, fy] = at(x, 200, u, v);
        expectColor(
          picture,
          fx,
          fy,
          patternColor(u, 1 - v),
          `image at ${String(x)}`,
        );
      }
    }
    expectColor(picture, 297 / 595, 1 - 400 / 842, WHITE, "between them");
  });

  it("draws an image placed under a quarter turn", async () => {
    // [0 400 -270 0 500 200]: the image's width runs up the page, its height leftwards.
    const pdf = await scanPage(async (doc, page) => {
      const image = await doc.embedJpg(jpegPattern(200, 300));
      place(page, image.ref, { matrix: [0, 400, -270, 0, 500, 200] });
    });
    const picture = await drawn(pdf);
    // A point of the image (u across, v up from its foot) is at x = 500 - 270 v, y = 200 + 400 u.
    const where = (u: number, v: number) =>
      [(500 - 270 * v) / 595, 1 - (200 + 400 * u) / 842] as const;
    for (const [u, v] of [
      [0.25, 0.3],
      [0.75, 0.8],
      [0.75, 0.3],
    ] as const) {
      const [fx, fy] = where(u, v);
      expectColor(
        picture,
        fx,
        fy,
        patternColor(u, 1 - v),
        `u ${String(u)} v ${String(v)}`,
      );
    }
  });

  it("clips an image to a rectangle: outside it the page stays white", async () => {
    const pdf = await scanPage(async (doc, page) => {
      const image = await doc.embedJpg(jpegPattern(300, 424));
      place(page, image.ref, {
        matrix: FULL_PAGE,
        clipTo: [0, 0, 200, 200],
      });
    });
    const picture = await drawn(pdf);
    // The foot of the page, left side: inside the clip, in the red half.
    expectColor(picture, 100 / 595, 1 - 100 / 842, RED, "inside the clip");
    expectColor(picture, 400 / 595, 1 - 100 / 842, WHITE, "outside, right");
    expectColor(picture, 100 / 595, 1 - 500 / 842, WHITE, "outside, above");
  });

  it.each([
    {
      rotate: 90 as const,
      fx: 0.25,
      fy: 0.25,
      want: RED,
      label: "the left of the scan is now the top",
    },
    {
      rotate: 90 as const,
      fx: 0.75,
      fy: 0.75,
      want: GREEN,
      label: "top right of the scan is the foot, right",
    },
    {
      rotate: 90 as const,
      fx: 0.25,
      fy: 0.75,
      want: BLUE,
      label: "bottom right of the scan is the foot, left",
    },
    {
      rotate: 180 as const,
      fx: 0.75,
      fy: 0.75,
      want: RED,
      label: "the left of the scan is on the right",
    },
  ])(
    "draws a page with /Rotate $rotate as it is shown: $label",
    async ({ rotate, fx, fy, want, label }) => {
      const pdf = await scanPage(
        async (doc, page) => {
          const image = await doc.embedJpg(jpegPattern(300, 424));
          place(page, image.ref, { matrix: FULL_PAGE });
        },
        { rotate },
      );
      const picture = await drawn(pdf);
      if (rotate === 90) {
        expect(picture.width).toBeGreaterThan(picture.height);
      }
      expectColor(picture, fx, fy, want, label);
    },
  );

  it("refuses a PDF with a script before it draws anything", async () => {
    const result = await new PageImageProcess(SETTINGS).readPdfPage(
      await scanWithScript(),
      1,
    );
    expect(result).toMatchObject({
      kind: "refused",
      code: "active_content",
    });
    expect(result.kind === "refused" && result.findings).toContain(
      "open_action",
    );
  });

  it("refuses an image over the pixel cap that pdf.js left out, and does not send a blank page in its place", async () => {
    const pdf = await scanPage(async (doc, page) => {
      const image = await doc.embedJpg(jpegPattern(400, 566));
      place(page, image.ref, { matrix: FULL_PAGE });
    });
    const result = await new PageImageProcess({
      ...SETTINGS,
      pdf: { ...SETTINGS.pdf, maxImagePixels: 1_000 },
    }).readPdfPage(pdf, 1);
    expect(result).toMatchObject({ kind: "refused", code: "image_too_large" });
  });

  it("draws an image inside a form XObject under the form's own matrix", async () => {
    const pdf = await scanPage(async (doc, page) => {
      const image = await doc.embedJpg(jpegPattern(400, 566));
      const form = doc.context.register(
        doc.context.stream("q 595 0 0 842 0 0 cm /Im Do Q", {
          Type: "XObject",
          Subtype: "Form",
          BBox: [0, 0, 595, 842],
          // Half size, at the foot of the page.
          Matrix: [0.5, 0, 0, 0.5, 0, 0],
          Resources: { XObject: { Im: image.ref } },
        }),
      );
      const name = page.node.newXObject("Fm1", form);
      page.pushOperators(
        pushGraphicsState(),
        drawObject(name),
        popGraphicsState(),
      );
    });
    const picture = await drawn(pdf);
    expectColor(picture, 0.1, 0.75, RED, "bottom left quarter");
    expectColor(picture, 0.75, 0.25, WHITE, "top right stays paper");
  });

  it("refuses a JPEG whose own header declares far more pixels than its dictionary does", async () => {
    // pdf.js sizes the decode from the JPEG's frame header, not from the
    // dictionary, so a 16 x 16 dictionary must not get past the cap.
    const jpeg = Buffer.from(jpegPattern(16, 16));
    const sof = jpeg.indexOf(Buffer.from([0xff, 0xc0]));
    expect(sof).toBeGreaterThan(0);
    jpeg.writeUInt16BE(20_000, sof + 5);
    jpeg.writeUInt16BE(20_000, sof + 7);
    const pdf = await scanPage((doc, page) => {
      const ref = doc.context.register(
        doc.context.stream(jpeg, {
          Type: "XObject",
          Subtype: "Image",
          Width: 16,
          Height: 16,
          ColorSpace: "DeviceRGB",
          BitsPerComponent: 8,
          Filter: "DCTDecode",
        }),
      );
      place(page, ref, { matrix: FULL_PAGE });
    });
    const result = await new PageImageProcess(SETTINGS).readPdfPage(pdf, 1);
    expect(result).toMatchObject({ kind: "refused", code: "image_too_large" });
  });

  it("refuses a small image whose soft mask is far over the pixel cap", async () => {
    const n = 6_000;
    const pdf = await scanPage((doc, page) => {
      const mask = doc.context.register(
        doc.context.stream(deflateSync(Buffer.alloc(n * n, 255)), {
          Type: "XObject",
          Subtype: "Image",
          Width: n,
          Height: n,
          ColorSpace: "DeviceGray",
          BitsPerComponent: 8,
          Filter: "FlateDecode",
        }),
      );
      const ref = rawImage(
        doc,
        {
          Width: 2,
          Height: 2,
          ColorSpace: "DeviceRGB",
          BitsPerComponent: 8,
          SMask: mask,
        },
        new Uint8Array(12).fill(255),
      );
      place(page, ref, { matrix: FULL_PAGE });
    });
    const result = await new PageImageProcess(SETTINGS).readPdfPage(pdf, 1);
    expect(result).toMatchObject({ kind: "refused", code: "image_too_large" });
  });

  it("refuses a page with no picture on it, and a page that is not there", async () => {
    const blank = await pdfOfPages([{}]);
    expect(
      await new PageImageProcess(SETTINGS).readPdfPage(blank, 1),
    ).toMatchObject({ kind: "refused", code: "unreadable" });
    const one = await pdfOfPages([{ scan: true }]);
    expect(
      await new PageImageProcess(SETTINGS).readPdfPage(one, 2),
    ).toMatchObject({ kind: "refused", code: "unreadable" });
  });

  it("draws the page asked for of a mixed PDF", async () => {
    const pdf = await pdfOfPages([{ text: "Plain text page" }, { scan: true }]);
    expectPatternOverPage(await drawn(pdf, SETTINGS, 2));
  });
});

/** RGBA to the RGB bytes of a raw DeviceRGB image. */
function rgbOf(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, o = 0; i < rgba.length; i += 4, o += 3) {
    out[o] = rgba[i] ?? 0;
    out[o + 1] = rgba[i + 1] ?? 0;
    out[o + 2] = rgba[i + 2] ?? 0;
  }
  return out;
}
