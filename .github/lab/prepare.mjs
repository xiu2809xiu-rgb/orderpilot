// Deliberate faults that only a browser can see (#723), two in each variant, each for its own test.
import { readFileSync, writeFileSync } from "node:fs";
const CSS = "apps/web/src/features/directions/screens/home/home.css";
const BREAKS = {
  one: [
    // The greeting is the largest text again.
    [
      CSS,
      `--dx-title-size: var(--type-20);`,
      `--dx-title-size: var(--type-32);`,
    ],
    // The names of the parts stand a little to the right of the title.
    [
      CSS,
      `.home-label {
  font-size: var(--type-14);`,
      `.home-label {
  margin-inline-start: 6px;
  font-size: var(--type-14);`,
    ],
  ],
  two: [
    // Five steps to a line, however wide the page is.
    [
      CSS,
      `grid-template-columns: repeat(9, minmax(0, 1fr));`,
      `grid-template-columns: repeat(5, minmax(0, 1fr));`,
    ],
    // A phone's page is wider than its window.
    [
      CSS,
      `.home-facts {
  display: flex;`,
      `.home-facts {
  min-width: 30rem;
  display: flex;`,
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
        from.slice(0, 50).replace(/\n/g, " "),
      );
      continue;
    }
    if (n !== 1) throw new Error(`${name}: ${n} matches`);
    writeFileSync(file, text.split(from).join(to));
  }
  if (variant === name) console.log("broken on purpose:", name);
}
