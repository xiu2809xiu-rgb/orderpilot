// #705: one more break for the browser tests that changed their role.
import { readFileSync, writeFileSync } from "node:fs";
const file = "apps/web/src/features/audit/AuditPage.tsx";
const was = "      <ChainCheckCard />\n";
const text = readFileSync(file, "utf8");
if (process.argv[2] === "broken-tools") {
  if (text.split(was).length !== 2)
    throw new Error("the place is not there once");
  // The word comes from no word file, so the build's own check of literal text (a unit test) is not asked.
  writeFileSync(
    file,
    text.split(was).join(`      <button type="button">Export</button>\n${was}`),
  );
  console.log("broken", file);
}
