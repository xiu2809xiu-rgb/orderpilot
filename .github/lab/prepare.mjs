// The ring's movement (#729), broken on purpose, to see that the changed test in tests/saves.spec.ts notices.
import { readFileSync, writeFileSync } from "node:fs";
const CSS = "apps/web/src/components/common/progress-button.css";
const BUTTON = "apps/web/src/components/common/ProgressButton.tsx";
const BREAKS = {
  "broken-a": [
    [
      "the ring turns for everybody, also with less motion",
      BUTTON,
      `motion-safe:animate-spin`,
      `animate-spin`,
    ],
  ],
  "broken-b": [
    [
      "with less motion the mark still comes in and the tick is drawn",
      CSS,
      `  .pg-mark,\n  .pg-tick path {\n    animation: none;\n  }\n`,
      ``,
    ],
  ],
  "broken-c": [
    [
      "the ring stands still for everybody",
      BUTTON,
      `<LoaderCircle className="motion-safe:animate-spin" />`,
      `<LoaderCircle />`,
    ],
  ],
};
const variant = process.argv[2];
for (const [name, breaks] of Object.entries(BREAKS)) {
  if (variant !== "try" && variant !== name) continue;
  for (const [what, file, from, to] of breaks) {
    const text = readFileSync(file, "utf8").split("\r\n").join("\n");
    const n = text.split(from).length - 1;
    if (variant === "try") {
      console.log(n === 1 ? "ok  " : `${n} MATCHES`, name, what);
      continue;
    }
    if (n !== 1) throw new Error(`${name} ${what}: ${n} matches`);
    writeFileSync(file, text.split(from).join(to));
  }
  if (variant === name) console.log("changed on purpose:", name);
}
