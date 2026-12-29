// Hold to confirm (#729, ADR 0124), broken on purpose: does hold-to-confirm.spec.ts notice?
import { readFileSync, writeFileSync } from "node:fs";
const S = "apps/web/src/";
const HOOK = `${S}components/common/useHold.ts`;
const LOOK = `${S}components/common/hold-button.css`;
export const BREAKS = {
  "broken-a": [
    [
      "it confirms while it is still down",
      HOOK,
      `    if (!isSecond) goLater("full", HOLD_MS);\n`,
      `    if (!isSecond) {\n      goLater("full", HOLD_MS);\n      window.setTimeout(onConfirm, HOLD_MS);\n    }\n`,
    ],
  ],
  "broken-b": [
    [
      "a finger is set free from the button, not from what it touched",
      HOOK,
      `      if (target instanceof Element && target.hasPointerCapture(pointerId))\n        target.releasePointerCapture(pointerId);\n`,
      `      if (event.currentTarget.hasPointerCapture(pointerId))\n        event.currentTarget.releasePointerCapture(pointerId);\n`,
    ],
    [
      "the fill does not grow, it is there at once",
      LOOK,
      `  transform: none;\n  transition: transform var(--hold-time) linear;\n`,
      `  transform: none;\n  transition: none;\n`,
    ],
    [
      "what it does not say takes no room",
      LOOK,
      `  opacity: 0;\n  visibility: hidden;\n`,
      `  display: none;\n`,
    ],
  ],
  "broken-c": [
    [
      "the page scrolls with the finger that holds it",
      LOOK,
      `  touch-action: none;\n`,
      ``,
    ],
    [
      "with less motion it looks full from the first moment",
      LOOK,
      `    opacity: 0.5;\n`,
      `    opacity: 1;\n`,
    ],
    [
      "the second click of a double-click is a second press",
      HOOK,
      `export const ONE_PRESS_MS = 500;`,
      `export const ONE_PRESS_MS = 1;`,
    ],
  ],
  "broken-d": [
    [
      "the fill is light, so the white words on it are pale",
      LOOK,
      `  background: rgb(0 0 0 / 0.3);\n`,
      `  background: rgb(255 255 255 / 0.4);\n`,
    ],
    [
      "with less motion the shared rule cuts the movement, and it is seen for a frame",
      LOOK,
      `  .hold-fill,\n  [data-hold="holding"] > .hold-fill {\n    transition: none;\n  }\n`,
      ``,
    ],
    [
      "the click that ends a press counts as another press",
      HOOK,
      `    // Also when it did not count, so that the click which follows does not either.\n    upAt.current = now;\n    if (heldBy.current !== by) return;\n`,
      `    if (heldBy.current !== by) return;\n`,
    ],
  ],
  "broken-e": [
    [
      "sliding off does not take it back",
      HOOK,
      `    onPointerLeave(event: PointerEvent) {\n      if (heldBy.current === event.pointerId) giveUp();\n`,
      `    onPointerLeave(event: PointerEvent) {\n      if (event.pointerId < 0) giveUp();\n`,
    ],
    [
      "a first press stays when the focus goes",
      HOOK,
      `    onBlur: giveUp,\n`,
      ``,
    ],
  ],
  "broken-f": [
    [
      "Ctrl+Enter confirms a void at once",
      `${S}components/list-page/ReasonDialog.tsx`,
      `            if (hold) {\n              heldButton.current?.focus();\n              heldButton.current?.click();\n            } else void confirm();\n`,
      `            void confirm();\n`,
    ],
    [
      "one press copies a role's rights",
      `${S}features/governance/CopyRoleDialog.tsx`,
      `              <HoldButton\n                progress={copying ? "working" : "idle"}\n`,
      `              <HoldButton\n                ready={false}\n                progress={copying ? "working" : "idle"}\n`,
    ],
  ],
  "broken-g": [
    [
      "the fill lies under everything, so an accessibility check cannot judge the words",
      LOOK,
      `  background: rgb(0 0 0 / 0.3);\n`,
      `  background: rgb(0 0 0 / 0.3);\n  z-index: -1;\n`,
    ],
    [
      "the words have no place of their own over the fill",
      LOOK,
      `.hold-words {\n  position: relative;\n`,
      `.hold-words {\n`,
    ],
    [
      "a contrast theme paints over the bar",
      LOOK,
      `    forced-color-adjust: none;\n`,
      ``,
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
