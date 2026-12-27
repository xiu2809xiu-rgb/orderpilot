// Deliberate faults that only a browser can see (#723), two in each variant, each for its own test.
import { readFileSync, writeFileSync } from "node:fs";
const H = "apps/web/src/features/directions/screens/home/";
const BREAKS = {
  three: [
    // The lines are laid out one by one again.
    [
      H + "home.css",
      `  .home-lines {
    display: grid;`,
      `  .home-lines {
    display: block;`,
    ],
    // The rule of all the dots is as strong as it was.
    [
      H + "home.css",
      `.home-timeline :where(.home-entry:not(.home-more, [data-mark="none"]))::after {`,
      `.home-timeline .home-entry:not(.home-more, [data-mark="none"])::after {`,
    ],
  ],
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
