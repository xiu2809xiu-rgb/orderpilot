import { describe, expect, it } from "vitest";
import { zipOf } from "@/test/zip";
import { ArrivingFiles } from "./arrivingFiles";

const words = (text: string) => new TextEncoder().encode(text);
/** A spreadsheet is a ZIP itself, with headers and an end of its own. */
const sheet = zipOf([
  ["xl/workbook.xml", words("<workbook/>")],
  ["xl/sheet1.xml", words("<sheet/>")],
]).bytes;
const FILES = [
  ["SO-0001/01 Customer PO PO-LK-4100.pdf", words("%PDF-1.7 the PO")],
  ["SO-0001/02 Packing list PL-1.xlsx", sheet],
  // An empty file has a header and a name, and nothing else.
  ["SO-0001/03 Other.csv", words("")],
  ["Index.pdf", words("%PDF-1.7 the index")],
] as const;
const pack = zipOf(FILES);

function fed(bytes: Uint8Array, size = bytes.length): ArrivingFiles {
  const arriving = new ArrivingFiles();
  for (let at = 0; at < bytes.length; at += size) {
    arriving.add(bytes.subarray(at, at + size));
  }
  return arriving;
}

describe("the files of a pack while it comes in", () => {
  it.each([1, 2, 7, 21, 22, 23, 29, 30, 31, 64, 10_000])(
    "are counted as soon as each is here whole, in pieces of %i bytes",
    (size) => {
      const arriving = new ArrivingFiles();
      for (let at = 0; at < pack.bytes.length; at += size) {
        arriving.add(pack.bytes.subarray(at, at + size));
        const here = pack.ends.filter((end) => end <= at + size);
        expect(arriving.count).toBe(here.length);
      }
      expect(arriving.count).toBe(4);
      expect(arriving.isWhole).toBe(true);
    },
  );

  it("are found also when a header carries more than the name", () => {
    const { bytes, ends } = zipOf(FILES, { extra: 9 });
    for (const [index, end] of ends.entries()) {
      expect(fed(bytes.subarray(0, end - 1)).count).toBe(index);
      expect(fed(bytes.subarray(0, end)).count).toBe(index + 1);
    }
    expect(fed(bytes).isWhole).toBe(true);
  });

  it("are whole only with the very last byte", () => {
    for (let length = 0; length < pack.bytes.length; length += 1) {
      const short = pack.bytes.subarray(0, length);
      expect([length, fed(short).isWhole]).toEqual([length, false]);
      expect([length, fed(short, 5).isWhole]).toEqual([length, false]);
    }
    expect(fed(pack.bytes).isWhole).toBe(true);
  });

  it("are not whole when the list names another number of them than came in", () => {
    const one = [["Index.pdf", words("%PDF-1.7")]] as const;
    expect(fed(zipOf(one).bytes).isWhole).toBe(true);
    for (const says of [0, 2]) {
      expect(fed(zipOf(one, { says }).bytes).isWhole).toBe(false);
    }
  });

  it("are none in what is no ZIP", () => {
    const page = fed(
      words("<html>The web server cannot be reached now.</html>"),
    );
    expect([page.count, page.isWhole]).toEqual([0, false]);
  });
});
