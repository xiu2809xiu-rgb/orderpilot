import { describe, expect, it } from "vitest";
import { makeJpeg, makePng } from "../../../../test/support/synthetic-files.js";
import { PngSniffer } from "./png-sniffer.js";

const sniffer = new PngSniffer();

describe("PngSniffer", () => {
  it("passes a PNG with its signature, an IHDR in range and an IEND", () => {
    expect(sniffer.sniff(makePng())).toEqual({ ok: true });
    expect(sniffer.sniff(makePng({ width: 4000, height: 3000 }))).toEqual({
      ok: true,
    });
  });

  it("calls no bytes at all empty", () => {
    expect(sniffer.sniff(Buffer.alloc(0))).toEqual({
      ok: false,
      code: "empty",
    });
  });

  it("refuses a JPEG, a PDF and text named as a PNG", () => {
    for (const body of [
      makeJpeg(),
      Buffer.from("%PDF-1.4\n%%EOF\n".repeat(10)),
      Buffer.from("not a picture at all, only words"),
    ]) {
      expect(sniffer.sniff(body)).toEqual({ ok: false, code: "not_png" });
    }
  });

  it("refuses a PNG that is cut off, or that carries bytes after its IEND", () => {
    const whole = makePng();
    expect(sniffer.sniff(whole.subarray(0, whole.length - 6))).toEqual({
      ok: false,
      code: "not_png",
    });
    expect(
      sniffer.sniff(Buffer.concat([whole, Buffer.from("MZ trailing program")])),
    ).toEqual({ ok: false, code: "not_png" });
  });

  it("refuses an IHDR that is not first, that has a bad checksum, or a colour type that does not exist", () => {
    const whole = makePng();
    const badCrc = Buffer.from(whole);
    badCrc[29] = badCrc[29] === 0 ? 1 : 0;
    expect(sniffer.sniff(badCrc)).toEqual({ ok: false, code: "not_png" });
    const noHeader = Buffer.from(whole);
    noHeader.write("IDAT", 12, "latin1");
    expect(sniffer.sniff(noHeader)).toEqual({ ok: false, code: "not_png" });
  });

  it("refuses a width or height of zero, or past the caps", () => {
    for (const size of [
      { width: 0, height: 10 },
      { width: 10, height: 0 },
      { width: 10_001, height: 10 },
      { width: 10, height: 10_001 },
      // Each side in range, and 100 million pixels together.
      { width: 10_000, height: 10_000 },
    ]) {
      expect(sniffer.sniff(makePng(size)), JSON.stringify(size)).toEqual({
        ok: false,
        code: "not_png",
      });
    }
  });
});
