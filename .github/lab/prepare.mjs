// Deliberate faults of the settings page (#724) that only a browser can see, one in each variant.
import { readFileSync, writeFileSync } from "node:fs";
const BREAKS = {
  bar: [
    ["apps/web/src/app/shell/shell.css", `  scrollbar-gutter: stable;\n`, ``],
  ],
  narrow: [
    [
      "apps/web/src/app/pages/SettingsPage.tsx",
      `<div className="min-w-0">`,
      `<div className="max-w-[44rem] min-w-0">`,
    ],
  ],
  gap: [
    [
      "apps/web/src/app/pages/SettingsPage.tsx",
      `grid gap-s3 md:grid-cols-[15rem_minmax(0,1fr)]`,
      `grid gap-s5 md:grid-cols-[15rem_minmax(0,1fr)]`,
    ],
  ],
};
const variant = process.argv[2];
for (const [name, breaks] of Object.entries(BREAKS)) {
  if (variant !== "try" && variant !== name) continue;
  for (const [file, from, to] of breaks) {
    const text = readFileSync(file, "utf8");
    const n = text.split(from).length - 1;
    if (variant === "try") {
      console.log(
        n === 1 ? "ok  " : `${n} MATCHES`,
        name,
        from.slice(0, 60).replace(/\n/g, " "),
      );
      continue;
    }
    if (n !== 1) throw new Error(`${name}: ${n} matches`);
    writeFileSync(file, text.split(from).join(to));
  }
  if (variant === name) console.log("broken on purpose:", name);
}
