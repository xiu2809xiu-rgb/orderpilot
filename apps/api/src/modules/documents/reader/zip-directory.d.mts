export interface ZipEntry {
  readonly name: string;
  readonly flags: number;
  readonly method: number;
  readonly compressedSize: number;
  /** What the directory says the entry unpacks to. Not proven until it is unpacked. */
  readonly size: number;
  readonly offset: number;
}

export type ZipDirectory =
  | {
      readonly ok: true;
      readonly entries: readonly ZipEntry[];
      readonly directoryOffset: number;
    }
  | {
      readonly ok: false;
      readonly reason:
        | "no_end"
        | "zip64"
        | "multi_disk"
        | "bad_directory"
        | "too_many_entries";
    };

export function readZipDirectory(
  bytes: Uint8Array,
  maxEntries: number,
): ZipDirectory;

export function packedBytesOf(
  bytes: Uint8Array,
  entry: ZipEntry,
  directoryOffset: number,
): Uint8Array | null;
