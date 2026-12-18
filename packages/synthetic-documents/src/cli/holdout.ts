import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { generateHoldoutFiles } from "../holdout.js";

// Writes the hold-out POs of the accuracy harness into one folder (the first
// argument, by default eval-out/holdout at the repository root). The folder is
// git-ignored: the files are made again on every run, and are the same every
// time. Files it left on an earlier run are removed first, so a stale document
// can never be scored in place of a missing one.
const folder = resolve(process.argv[2] ?? "eval-out/holdout");
await mkdir(folder, { recursive: true });
for (const name of await readdir(folder)) {
  if (/^holdout-po-.*\.(pdf|json)$/.test(name)) {
    await rm(resolve(folder, name));
  }
}
const files = await generateHoldoutFiles();
for (const file of files) {
  await writeFile(resolve(folder, file.name), file.bytes);
}
console.log(
  `${String(files.length / 2)} hold-out POs (${String(files.length)} files) in ${folder}`,
);
