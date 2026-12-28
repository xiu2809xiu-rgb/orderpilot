// Save's ring and tick (#729), broken on purpose, to see that tests/saves.spec.ts notices.
// The Save test stops at its first fault, so each fault that only it can see has a build of its own.
import { readFileSync, writeFileSync } from "node:fs";
const CSS = "apps/web/src/components/common/progress-button.css";
const BUTTON = "apps/web/src/components/common/ProgressButton.tsx";
const PROGRESS = "apps/web/src/components/common/useProgress.ts";
const STATUS = "apps/web/src/components/common/workStatus.ts";
const TOASTER = "apps/web/src/components/common/Toaster.tsx";
const BAR = "apps/web/src/components/document-form/BarButton.tsx";
const UI = "apps/web/src/components/ui/button.tsx";
const PAGE = "apps/web/src/styles/index.css";
const BREAKS = {
  "broken-a": [
    [
      "save: grey while it works",
      UI,
      `aria-disabled:not-data-progress:bg-disabled! aria-disabled:not-data-progress:text-disabled-foreground!";\nconst OFF_QUIET`,
      `aria-disabled:bg-disabled! aria-disabled:text-disabled-foreground!";\nconst OFF_QUIET`,
    ],
    [
      "payment: the ring stands beside the words",
      CSS,
      `  position: absolute;\n  inset: 0;\n`,
      ``,
    ],
    [
      "refused: a tick after a failure as well",
      PROGRESS,
      `setDone(!working && !failed);`,
      `setDone(!working);`,
    ],
  ],
  "broken-b": [
    ["save: the icon stays beside the ring", CSS, `  display: none;\n`, ``],
    [
      "payment: the words are seen under the ring",
      CSS,
      `  -webkit-text-fill-color: transparent;\n`,
      ``,
    ],
  ],
  "broken-c": [
    [
      "save: the ring stands still",
      BUTTON,
      `<LoaderCircle className="motion-safe:animate-spin" />`,
      `<LoaderCircle />`,
    ],
    [
      "payment, less motion: no tick",
      PROGRESS,
      `setDone(!working && !failed);`,
      `setDone(false);`,
    ],
  ],
  "broken-d": [
    [
      "save: nobody hears of it",
      STATUS,
      `const SAY_AFTER_MS = 500;`,
      `const SAY_AFTER_MS = 500_000;`,
    ],
    [
      "payment: its name goes with its words",
      BUTTON,
      `      {children}\n    </Button>`,
      `      {shown && !startsWithIcon(children) ? null : children}\n    </Button>`,
    ],
    [
      "less motion: the page's rule is gone",
      PAGE,
      `      animation-duration: 0.01ms !important;\n      animation-iteration-count: 1 !important;\n`,
      ``,
    ],
    [
      "less motion: the ring turns for everybody",
      BUTTON,
      `motion-safe:animate-spin`,
      `animate-spin`,
    ],
  ],
  "broken-e": [
    [
      "save: every button that is off waits before it says so",
      CSS,
      `body:has([data-progress="working"])\n  button:is(`,
      `body\n  button:is(`,
    ],
  ],
  "broken-f": [
    [
      "save: the buttons that wait turn grey at once",
      CSS,
      `  transition-delay: 300ms;\n`,
      `  transition-delay: 0s;\n`,
    ],
  ],
  "broken-g": [
    [
      "save: the main button of the bar has no edge",
      BAR,
      `primary && "border border-transparent"`,
      `false`,
    ],
  ],
  "broken-h": [
    [
      "save: the message stands higher than its close button",
      TOASTER,
      `item.description ? "items-start" : "items-center"`,
      `"items-start"`,
    ],
  ],
  "broken-i": [
    [
      "save: the keyboard's place is lost",
      BUTTON,
      `        else onClick?.(event);\n`,
      `        else {\n          event.currentTarget.blur();\n          onClick?.(event);\n        }\n`,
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
