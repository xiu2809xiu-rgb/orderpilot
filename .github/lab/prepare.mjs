// The menus (#728), broken on purpose, to see which browser test notices each.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const SEARCH = W + "components/common/SearchMenu.tsx";
const BREAKS = {
  "broken-a": [
    [
      "no line round the keyboard's row",
      W + "components/ui/menuSkin.ts",
      `focus-visible:inset-ring-2 focus-visible:inset-ring-ring `,
      ``,
    ],
    [
      "a list to search takes no notice of a low window",
      SEARCH,
      `max-h-[min(19.5rem,calc(var(--radix-popover-content-available-height)-3rem))] pointer`,
      `max-h-[19.5rem] pointer`,
    ],
    [
      "a field is as wide as its own words",
      W + "components/common/select-menu.css",
      `content: attr(data-labels);`,
      `content: "";`,
    ],
    [
      "More takes a row of its own on a phone",
      W + "components/common/data-table/data-table.css",
      `    width: 2.25rem;\n    flex: none;`,
      `    flex: 1 1 100%;`,
    ],
    [
      "the lit row of a dropdown keeps the pale accent",
      W + "components/ui/menuSkin.ts",
      `"focus:bg-(--dx-hover-bg)`,
      `"focus:text-primary focus:bg-(--dx-hover-bg)`,
    ],
    [
      "a field takes a margin in a form",
      W + "components/ui/select.tsx",
      `"m-0 flex w-full`,
      `"flex w-full`,
    ],
  ],
  "broken-b": [
    [
      "rows of 44 px for a mouse",
      W + "components/ui/menuSkin.ts",
      `px-2.5 py-1.5 text-sm`,
      `px-2.5 py-3 text-sm`,
    ],
    [
      "a menu may touch the window's edge",
      W + "components/ui/menuSkin.ts",
      `export const MENU_EDGE = 12;`,
      `export const MENU_EDGE = 0;`,
    ],
  ],
  "broken-c": [
    [
      "rows of 36 px for a finger",
      W + "components/ui/menuSkin.ts",
      ` pointer-coarse:min-h-11`,
      ``,
    ],
    [
      "a list that does not turn at the edge of the window",
      W + "components/ui/select.tsx",
      `        position={position}\n`,
      `        position={position}\n        avoidCollisions={false}\n`,
    ],
    [
      "the lit row of a list to search keeps the pale accent",
      W + "components/ui/command.tsx",
      `data-[selected=true]:text-accent-foreground`,
      `data-[selected=true]:text-primary`,
    ],
  ],
  "broken-d": [
    [
      "the last role is out of sight",
      W + "components/ui/select.tsx",
      `max-h-[min(24rem,`,
      `max-h-[min(22rem,`,
    ],
    [
      "a list twice as wide as a narrow field",
      W + "components/ui/select.tsx",
      `max-w-(--radix-select-content-available-width) origin`,
      `min-w-32 origin`,
    ],
    [
      "a form's list wider than its field on a phone",
      W + "components/form/LookupControl.tsx",
      `min-w-[min(20rem,calc(100vw-5.125rem))]`,
      `min-w-80`,
    ],
    [
      "a form's list ends between two rows on a phone",
      W + "components/form/LookupList.tsx",
      ` pointer-coarse:max-h-[min(15.5rem,var(--radix-popover-content-available-height))]`,
      ``,
    ],
    [
      "a list to search ends between two rows",
      SEARCH,
      `max-h-[min(19.5rem,`,
      `max-h-[min(18.75rem,`,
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
