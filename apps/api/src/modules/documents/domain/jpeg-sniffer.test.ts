import { describe, expect, it } from "vitest";
import { makeJpeg, makePng } from "../../../../test/support/synthetic-files.js";
import { JpegSniffer } from "./jpeg-sniffer.js";

const sniffer = new JpegSniffer();

describe("JpegSniffer", () => {
  it("passes a JPEG with SOI, a first segment, a frame in range and EOI", () => {
    expect(sniffer.sniff(makeJpeg())).toEqual({ ok: true });
    expect(sniffer.sniff(makeJpeg({ width: 4000, height: 3000 }))).toEqual({
      ok: true,
    });
  });

  it("calls no bytes at all empty", () => {
    expect(sniffer.sniff(Buffer.alloc(0))).toEqual({
      ok: false,
      code: "empty",
    });
  });

  it("refuses a PNG, a PDF and text named as a JPEG", () => {
    for (const body of [
      makePng(),
      Buffer.from("%PDF-1.4\n%%EOF\n".repeat(10)),
      Buffer.from("not a picture at all, only words"),
    ]) {
      expect(sniffer.sniff(body)).toEqual({ ok: false, code: "not_jpeg" });
    }
  });

  it("refuses a JPEG with no frame header before its scan, one cut off, and one with bytes after EOI", () => {
    const whole = makeJpeg();
    expect(sniffer.sniff(whole.subarray(0, whole.length - 2))).toEqual({
      ok: false,
      code: "not_jpeg",
    });
    expect(
      sniffer.sniff(Buffer.concat([whole, Buffer.from("MZ trailing program")])),
    ).toEqual({ ok: false, code: "not_jpeg" });
    // SOI, then straight into a scan: no frame says how big the picture is.
    const noFrame = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x01, 0x02]),
      Buffer.from([0xff, 0xd9]),
    ]);
    expect(sniffer.sniff(noFrame)).toEqual({ ok: false, code: "not_jpeg" });
  });

  it("refuses a JPEG with a frame header but no start of scan", () => {
    const whole = makeJpeg();
    const scanAt = whole.indexOf(Buffer.from([0xff, 0xda]));
    const frameOnly = Buffer.concat([
      whole.subarray(0, scanAt),
      Buffer.from([0xff, 0xd9]),
    ]);
    expect(sniffer.sniff(frameOnly)).toEqual({ ok: false, code: "not_jpeg" });
  });

  it("refuses a width or height of zero, or past the caps", () => {
    for (const size of [
      { width: 0, height: 10 },
      { width: 10, height: 0 },
      { width: 10_001, height: 10 },
      // Each side in range, and 100 million pixels together.
      { width: 10_000, height: 10_000 },
    ]) {
      expect(sniffer.sniff(makeJpeg(size)), JSON.stringify(size)).toEqual({
        ok: false,
        code: "not_jpeg",
      });
    }
  });
});
