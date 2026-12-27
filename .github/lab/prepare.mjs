// Two faults of the 36 px circle that the browser test must notice (#725).
import { readFileSync, writeFileSync } from "node:fs";
const FILE = "apps/web/src/components/parts/UserAvatar.tsx";
const BREAKS = {
  letters16: [
    [
      FILE,
      `36: { circle: "size-9 p-px", letters: "fs-12" }`,
      `36: { circle: "size-9 p-px", letters: "fs-16" }`,
    ],
  ],
  dot: [
    [
      FILE,
      `className="absolute top-[10%] left-[90%] -translate-x-1/2 -translate-y-1/2"`,
      `className="absolute top-[16%] left-[84%] -translate-x-1/2 -translate-y-1/2"`,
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
      console.log(n === 1 ? "ok  " : `${n} MATCHES`, name);
      continue;
    }
    if (n !== 1) throw new Error(`${name}: ${n} matches`);
    writeFileSync(file, text.split(from).join(to));
  }
  if (variant === name) console.log("changed on purpose:", name);
}
