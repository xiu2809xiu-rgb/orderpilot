// The menus (#728), broken on purpose, to see which browser test notices each.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const SEARCH = W + "components/common/SearchMenu.tsx";
const BREAKS = {
  "broken-e": [
    [
      "the lit row of a dropdown keeps the pale accent",
      W + "components/ui/menuSkin.ts",
      `"focus:bg-(--dx-hover-bg)`,
      `"focus:text-primary focus:bg-(--dx-hover-bg)`,
    ],
    [
      "a form's list wider than its field on a phone",
      W + "components/form/LookupControl.tsx",
      `min-w-[min(20rem,calc(100vw-5.125rem))]`,
      `min-w-80`,
    ],
    [
      "the page does not hear the pointer move",
      W + "lib/pointing.ts",
      `  window.addEventListener("pointermove", mark(true), options);\n`,
      ``,
    ],
    [
      "a list to search stands across the middle of its field",
      SEARCH,
      `        align="start"\n`,
      ``,
    ],
  ],
  "broken-f": [
    [
      "the lit row of a list to search keeps the pale accent",
      W + "components/ui/command.tsx",
      `data-[selected=true]:text-accent-foreground`,
      `data-[selected=true]:text-primary`,
    ],
    [
      "the closed field keeps its ring after a choice with the mouse",
      W + "components/ui/select.tsx",
      `        "in-data-pointing:focus-visible:border-input in-data-pointing:focus-visible:ring-0",\n`,
      ``,
    ],
    [
      "a phone's columns end between two rows",
      W + "components/common/data-table/ColumnSettings.tsx",
      `pointer-coarse:max-h-[min(22.5rem,`,
      `pointer-coarse:max-h-[min(24rem,`,
    ],
  ],
  "broken-g": [
    [
      "the tick beside a number takes half of the free room",
      SEARCH,
      `option.code === undefined && "ml-auto"`,
      `"ml-auto"`,
    ],
    [
      "the page does not remember that the mouse was used",
      W + "main.tsx",
      `watchPointing();\n`,
      `void watchPointing;\n`,
    ],
    [
      "a laptop's eleven columns do not all fit",
      W + "components/common/data-table/ColumnSettings.tsx",
      `listClassName="max-h-[min(24.5rem,`,
      `listClassName="max-h-[min(23rem,`,
    ],
  ],
};
const variant = process.argv[2];
for (const [name, breaks] of Object.entries(BREAKS)) {
  if (variant !== "try" && variant !== name) continue;
  for (const [what, file, from, to] of breaks) {
    const text = readFileSync(file, "utf8");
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
