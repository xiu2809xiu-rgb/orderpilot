// Deliberate faults of a person's circle (#725) that only a browser can see, one in each variant, and a run that prints the margins.
import { readFileSync, writeFileSync } from "node:fs";
const BREAKS = {
  letters: [
    [
      "apps/web/src/components/parts/UserAvatar.tsx",
      `36: { circle: "size-9 p-px", letters: "fs-12" }`,
      `36: { circle: "size-9 p-px", letters: "fs-14" }`,
    ],
  ],
  place: [
    [
      "apps/web/src/app/pages/settings/ProfileAvatar.tsx",
      `absolute top-[10%] left-[90%]`,
      `absolute top-[18%] left-[82%]`,
    ],
  ],
  margin: [
    [
      "apps/e2e/tests/availability.spec.ts",
      `    const radius = disc.width / 2 + corner.rim;
`,
      `    const radius = disc.width / 2 + corner.rim;
    console.log("MARGIN", what, (distanceTo(ink, x, y) - radius).toFixed(2));
`,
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
  if (variant === name) console.log("changed on purpose:", name);
}
