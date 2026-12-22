import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  HOLDOUT_PER_KIND,
  HOLDOUT_PER_LAYOUT,
  generateHoldoutFiles,
  generateHoldoutTypeFiles,
} from "./holdout.js";

/**
 * Every hold-out file the generators write: the POs and the PIs, packing lists
 * and invoices of the document-type figure. Anything else in the folder is left
 * alone.
 */
export const HOLDOUT_FILE_NAME = /^holdout-(po|pi|pl|inv)-.*\.(pdf|json)$/;

export interface HoldoutFolderCounts {
  perLayout?: number;
  perKind?: number;
}

/**
 * Writes the hold-out documents into one folder. Files it left on an earlier
 * run are removed first, whatever their kind, so a stale document can never be
 * scored in place of a missing one. Returns how many files it wrote.
 */
export async function writeHoldoutFolder(
  folder: string,
  counts: HoldoutFolderCounts = {},
): Promise<{ pos: number; others: number }> {
  await mkdir(folder, { recursive: true });
  for (const name of await readdir(folder)) {
    if (HOLDOUT_FILE_NAME.test(name)) await rm(resolve(folder, name));
  }
  const pos = await generateHoldoutFiles(
    counts.perLayout ?? HOLDOUT_PER_LAYOUT,
  );
  const others = await generateHoldoutTypeFiles(
    counts.perKind ?? HOLDOUT_PER_KIND,
  );
  for (const file of [...pos, ...others]) {
    await writeFile(resolve(folder, file.name), file.bytes);
  }
  return { pos: pos.length / 2, others: others.length / 2 };
}
