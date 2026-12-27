// Deliberate faults that only a browser can see (#723), two in each variant, each for its own test.
import { readFileSync, writeFileSync } from "node:fs";
const H = "apps/web/src/features/directions/screens/home/";
const BREAKS = {
  four: [
    // The timeline's words start further to the right than the other parts'.
    [
      H + "home.css",
      `  .home-timeline .home-part {
    column-gap: 0.75rem;
  }
`,
      ``,
    ],
    // The tip stands under the button again.
    [
      H + "TaskTip.tsx",
      `side={beside && wide ? "right" : "bottom"}`,
      `side={beside && wide ? "bottom" : "bottom"}`,
    ],
  ],
  five: [
    // The last value gets what is left over, and a narrow page has the columns too.
    [
      H + "home.css",
      `@container (min-width: 56rem) {
  .home-lines {`,
      `@container (min-width: 42rem) {
  .home-lines {`,
    ],
    [
      H + "home.css",
      `      fit-content(34rem) max-content max-content
      minmax(0, 1fr);`,
      `      fit-content(34rem) max-content minmax(0, 1fr);`,
    ],
    // A number breaks at its hyphens again.
    [
      H + "HomeLead.tsx",
      `className="inline-block max-w-full"`,
      `className="inline"`,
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
