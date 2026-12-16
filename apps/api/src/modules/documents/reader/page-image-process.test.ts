import { describe, expect, it } from "vitest";
import {
  decodeJpeg,
  jpegOf,
  paintPage,
  pngDeclaring,
  pngOf,
  withMetadata,
} from "../../../../test/support/scan-images.js";
import { ReaderFailedError } from "./pdf-reader-process.js";
import type { PageImageCaps } from "./page-image-messages.js";
import {
  PageImageProcess,
  type PageImageSettings,
} from "./page-image-process.js";
import { readPageImage } from "./page-image-read.mjs";

const CAPS: PageImageCaps = {
  maxEdge: 1568,
  maxTokens: 1568,
  longEdge: 1568,
  maxMegapixels: 24,
  maxBytes: 3_000_000,
};
const SETTINGS: PageImageSettings = {
  ...CAPS,
  timeoutMs: 20_000,
  heapMb: 512,
  pdf: {
    maxPages: 20,
    maxStreamBytes: 8 * 1_048_576,
    maxUnpackedBytes: 32 * 1_048_576,
    maxImagePixels: 24_000_000,
  },
};

const wrong = (name: string, over: Partial<PageImageSettings> = {}) =>
  new PageImageProcess(
    { ...SETTINGS, ...over },
    new URL(`./fixtures/${name}`, import.meta.url),
  );

describe("the page picture a vision model is shown", () => {
  it("turns an EXIF 6 photo upright and leaves none of its metadata", () => {
    // A 40 x 20 photo with a red mark top left; orientation 6 means "turn a quarter clockwise".
    const mark = [{ x: 0, y: 0, w: 6, h: 6, rgb: [230, 20, 20] as const }];
    const original = withMetadata(
      jpegOf(paintPage(40, 20, mark), 40, 20, 95),
      6,
      "GPS 1.30N 103.85E secret-camera",
    );
    const result = readPageImage("jpeg", original, CAPS) as {
      outcome: string;
      width: number;
      height: number;
      bytes: Uint8Array;
      orientation: number;
    };
    expect(result.outcome).toBe("image");
    expect(result.orientation).toBe(6);
    expect([result.width, result.height]).toEqual([20, 40]);
    const out = decodeJpeg(result.bytes);
    // Top left of the original is top right after a quarter turn clockwise.
    const at = (x: number, y: number): number[] => {
      const i = (y * out.width + x) * 4;
      return [out.data[i] ?? 0, out.data[i + 1] ?? 0, out.data[i + 2] ?? 0];
    };
    expect(at(17, 2)[0]).toBeGreaterThan(180);
    expect(at(17, 2)[1]).toBeLessThan(90);
    expect(at(2, 2)[1]).toBeGreaterThan(200);
    const text = Buffer.from(result.bytes).toString("latin1");
    expect(text).not.toContain("secret-camera");
    expect(text).not.toContain("Exif");
    expect(text).not.toContain("GPS");
  });

  it("scales a large page to the sized pixels and never above the long edge", () => {
    const bars = [{ x: 100, y: 100, w: 800, h: 40 }];
    const png = pngOf(paintPage(2481, 3508, bars), 2481, 3508);
    const result = readPageImage("png", png, CAPS) as {
      outcome: string;
      width: number;
      height: number;
      sourceWidth: number;
    };
    expect(result.outcome).toBe("image");
    expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(1568);
    expect(
      Math.ceil(result.width / 28) * Math.ceil(result.height / 28),
    ).toBeLessThanOrEqual(1568);
    expect(result.sourceWidth).toBe(2481);
  });

  it("never makes a small picture larger", () => {
    const png = pngOf(paintPage(300, 200, []), 300, 200);
    const result = readPageImage("png", png, CAPS) as {
      width: number;
      height: number;
    };
    expect([result.width, result.height]).toEqual([300, 200]);
  });

  it("refuses a header over the megapixel cap before it decodes a pixel", () => {
    const result = readPageImage("png", pngDeclaring(20_000, 20_000), CAPS) as {
      outcome: string;
      code: string;
    };
    expect(result).toMatchObject({
      outcome: "refused",
      code: "image_too_large",
    });
  });

  it("refuses a header that lies about its size, and a file that will not decode", () => {
    const lie = pngDeclaring(60, 60);
    expect(readPageImage("png", lie, CAPS)).toMatchObject({
      outcome: "refused",
    });
    expect(
      readPageImage("png", Buffer.from("not a png at all......."), CAPS),
    ).toMatchObject({ outcome: "refused", code: "unreadable" });
    expect(
      readPageImage("jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xd9]), CAPS),
    ).toMatchObject({ outcome: "refused", code: "unreadable" });
  });

  it("refuses a picture that stays over the byte cap after every quality step", () => {
    const noise = new Uint8Array(400 * 400 * 4);
    for (let i = 0; i < noise.length; i += 1) {
      noise[i] = i % 4 === 3 ? 255 : (i * 2654435761) % 251;
    }
    const png = pngOf(noise, 400, 400);
    expect(
      readPageImage("png", png, { ...CAPS, maxBytes: 2_000 }),
    ).toMatchObject({ outcome: "refused", code: "image_too_large" });
  });

  it("puts a transparent PNG on white", () => {
    const clear = new Uint8Array(20 * 20 * 4);
    const result = readPageImage("png", pngOf(clear, 20, 20), CAPS) as {
      bytes: Uint8Array;
    };
    const out = decodeJpeg(result.bytes);
    expect(out.data[0]).toBeGreaterThan(245);
    expect(out.data[1]).toBeGreaterThan(245);
  });
});

describe("the page-image process", () => {
  it("answers with the picture, in a child with an empty environment", async () => {
    const png = pngOf(paintPage(300, 200, []), 300, 200);
    const result = await new PageImageProcess(SETTINGS).read("png", png);
    expect(result.kind).toBe("image");
    if (result.kind === "image") {
      expect(result.image.mediaType).toBe("image/jpeg");
      expect([result.image.width, result.image.height]).toEqual([300, 200]);
    }
  }, 30_000);

  it("answers a refusal for a header over the cap", async () => {
    const result = await new PageImageProcess(SETTINGS).read(
      "png",
      pngDeclaring(20_000, 20_000),
    );
    expect(result).toEqual({
      kind: "refused",
      code: "image_too_large",
      findings: [],
    });
  }, 30_000);

  it("fails as timed_out when the child never answers", async () => {
    await expect(
      wrong("child-never-answers.mjs", { timeoutMs: 700 }).read(
        "png",
        pngOf(paintPage(8, 8, []), 8, 8),
      ),
    ).rejects.toMatchObject({ code: "timed_out" });
  }, 30_000);

  it("fails as crashed when the child exits with no answer", async () => {
    await expect(
      wrong("child-exits.mjs").read("png", pngOf(paintPage(8, 8, []), 8, 8)),
    ).rejects.toMatchObject({ code: "crashed" });
  }, 30_000);

  it("fails as bad_output when the child sends something that is not a result", async () => {
    const failure = await wrong("child-sends-garbage.mjs")
      .read("png", pngOf(paintPage(8, 8, []), 8, 8))
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ReaderFailedError);
    expect(failure).toMatchObject({ code: "bad_output" });
  }, 30_000);
});
