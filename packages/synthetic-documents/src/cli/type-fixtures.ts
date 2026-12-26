import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { generateTypeFixtureFiles } from "../type-fixtures.js";

// Writes the three fixtures of the document-type figure (an air waybill, a bill
// of lading and a quotation) into a folder: the first argument, by default
// apps/api/test/fixtures/documents. They are committed, and a test makes them
// again and compares the bytes, so run this only when the drawing changes.
const folder = resolve(process.argv[2] ?? "apps/api/test/fixtures/documents");
const files = await generateTypeFixtureFiles();
for (const file of files) {
  await writeFile(resolve(folder, file.name), file.bytes);
}
console.log(`${String(files.length)} files in ${folder}`);
