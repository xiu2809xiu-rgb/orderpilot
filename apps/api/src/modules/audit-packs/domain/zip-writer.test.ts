import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readZipDirectory } from "../../documents/reader/zip-directory.mjs";
import { filesIn } from "../testing/pack-reading.contract.js";
import { ZipWriter } from "./zip-writer.js";

const words = (text: string) => new TextEncoder().encode(text);
const AT = new Date("2026-12-30T16:05:09Z");

/** An archive of these files, put together from its pieces. */
function archiveOf(
  files: readonly (readonly [path: string, text: string, leading?: boolean])[],
  at = AT,
): Buffer {
  const zip = new ZipWriter();
  const pieces = files.flatMap(([path, text, leading = false]) => [
    ...zip.add(path, words(text), at, { leading }),
  ]);
  return Buffer.concat([...pieces, zip.end()]);
}

describe("an archive", () => {
  it("holds each file as it was, under its own path", () => {
    const files = filesIn(
      archiveOf([
        ["SO-0001/01 Customer PO.pdf", "the first"],
        ["SO-0001/02 Packing list.pdf", ""],
        ["Other papers/01 Köln 包.pdf", "the third"],
      ]),
    );
    expect(
      [...files].map(([path, bytes]) => [path, Buffer.from(bytes).toString()]),
    ).toEqual([
      ["SO-0001/01 Customer PO.pdf", "the first"],
      ["SO-0001/02 Packing list.pdf", ""],
      ["Other papers/01 Köln 包.pdf", "the third"],
    ]);
  });

  it("lists a leading file first, though it was written last", () => {
    const files = filesIn(
      archiveOf([
        ["b.pdf", "b"],
        ["a.pdf", "a"],
        ["Index.pdf", "the index", true],
      ]),
    );
    expect([...files.keys()]).toEqual(["Index.pdf", "b.pdf", "a.pdf"]);
    expect(Buffer.from(files.get("Index.pdf") ?? []).toString()).toBe(
      "the index",
    );
  });

  it("says that it needs no more than version 2.0, that its names are UTF-8, and the sum of each file", () => {
    const archive = archiveOf([["包.pdf", "some bytes"]]);
    const directory = readZipDirectory(archive, 10);
    if (!directory.ok) throw new Error(directory.reason);
    const sum = crc32("some bytes");
    // In the header before the file, and in the list at the end.
    expect(archive.readUInt16LE(4)).toBe(20);
    expect(archive.readUInt16LE(6)).toBe(0x0800);
    expect(archive.readUInt32LE(14)).toBe(sum);
    const listed = directory.directoryOffset;
    // Who made it, and what it takes to open it.
    expect(archive.readUInt16LE(listed + 4)).toBe(20);
    expect(archive.readUInt16LE(listed + 6)).toBe(20);
    expect(directory.entries[0]?.flags).toBe(0x0800);
    expect(archive.readUInt32LE(listed + 16)).toBe(sum);
  });

  it.each([
    // 30 Dec, 16:05 UTC is five past midnight on the last day of the year in Singapore.
    ["in Singapore", AT, [2026, 12, 31, 0, 5, 8]],
    ["not before the format begins", new Date(0), [1980, 1, 1, 8, 0, 0]],
  ])("gives a file its day and time %s", (_name, at, expected) => {
    const archive = archiveOf([["a.pdf", "a"]], at);
    const time = archive.readUInt16LE(10);
    const day = archive.readUInt16LE(12);
    expect([
      (day >> 9) + 1980,
      (day >> 5) & 15,
      day & 31,
      time >> 11,
      (time >> 5) & 63,
      (time & 31) * 2,
    ]).toEqual(expected);
  });

  it("is still one when it holds nothing", () => {
    expect(filesIn(Buffer.from(new ZipWriter().end())).size).toBe(0);
  });
});

describe("an archive that the plain format cannot hold", () => {
  it("is refused at the file that is one too many", () => {
    const zip = new ZipWriter();
    const nothing = new Uint8Array();
    for (let count = 1; count < 0xffff; count += 1) {
      zip.add(String(count), nothing, AT);
    }
    expect(() => zip.add("one more", nothing, AT)).toThrow(RangeError);
  });

  it("is refused where its files weigh 4 GB", () => {
    const heavy = new Uint8Array(1);
    // Only its weight is made up: four real gigabytes would not fit a test.
    Object.defineProperty(heavy, "byteLength", { value: 0xffff_ff00 });
    const zip = new ZipWriter();
    expect(() => zip.add("a".repeat(300), heavy, AT)).toThrow(RangeError);
  });
});
