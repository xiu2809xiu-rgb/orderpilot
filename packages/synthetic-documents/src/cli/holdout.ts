import { resolve } from "node:path";
import { writeHoldoutFolder } from "../holdout-folder.js";

// Writes the hold-out documents of the accuracy harness into one folder (the
// first argument, by default eval-out/holdout at the repository root): the POs
// of the field figure, and the PIs, packing lists and invoices of the
// document-type figure. The folder is git-ignored: the files are made again on
// every run, and are the same every time. Files it left on an earlier run are
// removed first, so a stale document can never be scored in place of a missing
// one.
const folder = resolve(process.argv[2] ?? "eval-out/holdout");
const { pos, others } = await writeHoldoutFolder(folder);
console.log(
  `${String(pos)} hold-out POs and ${String(others)} hold-out PIs, packing lists and invoices (${String((pos + others) * 2)} files) in ${folder}`,
);
