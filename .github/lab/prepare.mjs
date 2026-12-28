// Spark's panel (#728), broken on purpose: each break should fail its own test of spark-panel.spec.ts.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const S = W + "features/directions/spark/";
const BREAKS = {
  "broken-a": [
    [
      "the strip of open records is not followed",
      S + "usePanelPlace.ts",
      `for (const box of [page, dock]) if (box) watcher.observe(box);`,
      `if (dock) watcher.observe(dock);`,
    ],
    [
      "the card at the foot is not looked at",
      S + "usePanelPlace.ts",
      `say(FOOT, strip && strip.height > 0 ? window.innerHeight - strip.top : 0);`,
      `say(FOOT, strip ? 0 : 0);`,
    ],
    [
      "it slides under reduced motion too",
      S + "spark.css",
      `@media (prefers-reduced-motion: no-preference) {\n  .spark-panel {`,
      `@media all {\n  .spark-panel {`,
    ],
    [
      "the orb is large",
      S + "spark.css",
      `  flex: none;\n  width: 36px;`,
      `  flex: none;\n  width: 60px;`,
    ],
    [
      "maximised it lies over the side menu",
      S + "spark.css",
      `width: calc(100% - var(--spark-left, 0px) - 1.5rem);`,
      `width: calc(100% - 1.5rem);`,
    ],
    [
      "on a phone it touches the left edge",
      S + "spark.css",
      `  .spark-size {\n    display: none;\n  }`,
      `  .spark-size {\n    display: none;\n  }\n  .spark-panel {\n    left: 0;\n  }`,
    ],
    [
      "what dictation says stands under the box again (away from over it)",
      S + "SparkPanel.tsx",
      `              <DictationStatus\n                dictation={dictation}\n                language={languageGloss}\n                languageChanged={dictation.changedTo !== null}\n              />\n              <SparkPrompt`,
      `              <SparkPrompt`,
    ],
    [
      "what dictation says stands under the box again (under it)",
      S + "SparkPanel.tsx",
      `              <p className="fs-12 text-muted-foreground">{t("note")}</p>`,
      `              <DictationStatus\n                dictation={dictation}\n                language={languageGloss}\n                languageChanged={dictation.changedTo !== null}\n              />\n              <p className="fs-12 text-muted-foreground/50">{t("note")}</p>`,
    ],
    [
      "a press leaves the hint",
      W + "components/common/useHoverTip.ts",
      `    if (aroundAButton) el.addEventListener("pointerdown", close);\n`,
      ``,
    ],
  ],
  "broken-b": [
    [
      "it starts higher than the page",
      S + "usePanelPlace.ts",
      `say(TOP, top);`,
      `say(TOP, top - 20);`,
    ],
    [
      "it does not come in from the edge",
      S + "spark.css",
      `    animation: spark-in var(--spark-ms, 380ms)\n      var(--spark-ease, var(--ease-out)) backwards;`,
      `    animation: none;`,
    ],
    [
      "the hint comes back with the focus",
      W + "components/common/useHoverTip.ts",
      `      if (aroundAButton && isPointing()) return;\n`,
      `      if (aroundAButton && isPointing()) arm();\n`,
    ],
    [
      "the language has a fixed width",
      S + "voice/DictationLanguagePicker.tsx",
      `  "w-auto border-transparent`,
      `  "w-24 border-transparent`,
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
