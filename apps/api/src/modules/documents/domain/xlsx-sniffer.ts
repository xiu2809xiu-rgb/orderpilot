import { inflateRawSync } from "node:zlib";
import {
  packedBytesOf,
  readZipDirectory,
  type ZipEntry,
} from "../reader/zip-directory.mjs";
import type { SniffResult } from "./sniff-result.js";

/** What a workbook may declare before any of it is unpacked (ADR 0082). */
export interface ArchiveCaps {
  readonly maxEntries: number;
  /** The most one entry may unpack to, by the directory's own word. */
  readonly maxEntryBytes: number;
  /** The most all entries together may unpack to. */
  readonly maxUnpackedBytes: number;
  /** The most an entry may unpack to for each byte it takes, once it is past the floor. */
  readonly maxRatio: number;
  /** An entry under this many unpacked bytes is not held to the ratio: an empty sheet packs 100 to 1. */
  readonly ratioFloorBytes: number;
}

export const ARCHIVE_CAPS: ArchiveCaps = {
  maxEntries: 500,
  maxEntryBytes: 25 * 1_048_576,
  maxUnpackedBytes: 50 * 1_048_576,
  maxRatio: 100,
  ratioFloorBytes: 64 * 1_024,
};

const CONTENT_TYPES = "[Content_Types].xml";
const WORKBOOK = "xl/workbook.xml";
/** The content types part is a few kilobytes in any workbook; a megabyte is already odd. */
const CONTENT_TYPES_MAX = 1_048_576;
/** Entries that are archives (or nearly), whatever they say they hold. */
const ARCHIVE_EXTENSIONS = new Set([
  "zip",
  "jar",
  "7z",
  "rar",
  "gz",
  "tgz",
  "tar",
  "bz2",
  "xz",
  "xlsx",
  "xlsm",
  "xlsb",
  "docx",
  "pptx",
]);
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

const refuse = (
  code: Extract<SniffResult, { ok: false }>["code"],
  matched?: string,
): SniffResult => ({ ok: false, code, ...(matched ? { matched } : {}) });

/** A name that climbs out of its folder, starts at a root or uses the other kind of slash. */
function unsafeName(name: string): boolean {
  return (
    name === "" ||
    name.includes("\\") ||
    name.startsWith("/") ||
    /^[A-Za-z]:/.test(name) ||
    name.split("/").includes("..") ||
    name.includes("\0")
  );
}

function extensionOf(name: string): string {
  const base = name.split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot === -1 ? "" : base.slice(dot + 1).toLowerCase();
}

/** Macros and embedded objects, by the name of the part. */
function macroFinding(lower: string): string | null {
  if (lower.endsWith("vbaproject.bin")) return "vba_project";
  if (
    lower.startsWith("xl/macrosheets/") ||
    lower.startsWith("xl/dialogsheets/")
  ) {
    return "macro_sheet";
  }
  if (lower.startsWith("xl/embeddings/") || lower.startsWith("xl/activex/")) {
    return "embedded_object";
  }
  return null;
}

/**
 * A workbook by its bytes, judged from the ZIP's central directory before any
 * entry is unpacked: the directory must be whole, its count, declared sizes
 * and ratios within the caps, no entry name may climb out of its folder, no
 * entry may be an archive, a macro project or an embedded object, and the
 * parts of a workbook must be there. Only `[Content_Types].xml`, bounded to a
 * megabyte, is unpacked, to see whether the workbook is macro-enabled.
 *
 * The sizes are the directory's word. The reader's child checks them again
 * against what each entry really unpacks to, so a directory that lies costs
 * one killed process and not the API.
 */
export class XlsxSniffer {
  constructor(private readonly caps: ArchiveCaps = ARCHIVE_CAPS) {}

  sniff(bytes: Buffer): SniffResult {
    if (bytes.length === 0) return { ok: false, code: "empty" };
    const directory = readZipDirectory(bytes, this.caps.maxEntries);
    if (!directory.ok) {
      return directory.reason === "too_many_entries"
        ? refuse("zip_bomb", "entries")
        : refuse("not_xlsx");
    }
    const names = new Set<string>();
    for (const entry of directory.entries) {
      const found = this.judgeName(entry, names);
      if (found !== null) return found;
    }
    const sized = this.judgeSizes(directory.entries);
    if (sized !== null) return sized;
    if (!names.has(CONTENT_TYPES) || !names.has(WORKBOOK)) {
      return refuse("not_xlsx");
    }
    return this.judgeContentTypes(
      bytes,
      directory.entries,
      directory.directoryOffset,
    );
  }

  private judgeName(entry: ZipEntry, seen: Set<string>): SniffResult | null {
    if (unsafeName(entry.name)) return refuse("not_xlsx", "entry_name");
    const lower = entry.name.toLowerCase();
    // Two entries of one name are read differently by different programs.
    if (seen.has(entry.name) || seen.has(lower))
      return refuse("not_xlsx", "duplicate_name");
    seen.add(entry.name);
    seen.add(lower);
    // Bit 0 is encryption; methods other than stored and deflated need other code.
    if ((entry.flags & 1) !== 0 || (entry.method !== 0 && entry.method !== 8)) {
      return refuse("not_xlsx", "entry_method");
    }
    const macro = macroFinding(lower);
    if (macro !== null) return refuse("macro", macro);
    if (ARCHIVE_EXTENSIONS.has(extensionOf(lower))) {
      return refuse("zip_bomb", "nested_archive");
    }
    return null;
  }

  private judgeSizes(entries: readonly ZipEntry[]): SniffResult | null {
    let total = 0;
    for (const entry of entries) {
      if (entry.size > this.caps.maxEntryBytes)
        return refuse("zip_bomb", "unpacked_size");
      total += entry.size;
      if (total > this.caps.maxUnpackedBytes)
        return refuse("zip_bomb", "unpacked_size");
      if (
        entry.size > this.caps.ratioFloorBytes &&
        entry.size > entry.compressedSize * this.caps.maxRatio
      ) {
        return refuse("zip_bomb", "ratio");
      }
    }
    return null;
  }

  private judgeContentTypes(
    bytes: Buffer,
    entries: readonly ZipEntry[],
    directoryOffset: number,
  ): SniffResult {
    const entry = entries.find((e) => e.name === CONTENT_TYPES);
    if (entry === undefined || entry.size > CONTENT_TYPES_MAX)
      return refuse("not_xlsx");
    const packed = packedBytesOf(bytes, entry, directoryOffset);
    if (packed === null) return refuse("not_xlsx");
    let text: string;
    try {
      const raw =
        entry.method === 0
          ? Buffer.from(packed)
          : inflateRawSync(packed, { maxOutputLength: CONTENT_TYPES_MAX });
      text = raw.toString("utf8").toLowerCase();
    } catch {
      return refuse("not_xlsx");
    }
    if (text.includes("macroenabled") || text.includes("vbaproject")) {
      return refuse("macro", "macro_enabled");
    }
    // An archive stored whole under an innocent name still starts as one.
    for (const other of entries) {
      if (other.method !== 0 || other.size < ZIP_MAGIC.length) continue;
      const head = packedBytesOf(bytes, other, directoryOffset)?.subarray(0, 4);
      if (head !== undefined && Buffer.from(head).equals(ZIP_MAGIC)) {
        return refuse("zip_bomb", "nested_archive");
      }
    }
    return { ok: true };
  }
}
