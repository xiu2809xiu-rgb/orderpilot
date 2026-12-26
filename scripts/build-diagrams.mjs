// Renders every Mermaid source under docs/diagrams/src to an SVG beside it, with
// the SHA-256 of the source in a first-line comment. `pnpm diagrams:check` reads
// that stamp, so CI can tell a stale picture without a browser (ADR 0103).
//
// Mermaid and the browser driver live in tools/diagrams, outside the pnpm
// workspace. This script has no dependency of its own: it borrows them from there.
//
// Usage:
//   pnpm --dir tools/diagrams install --frozen-lockfile
//   pnpm diagrams

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { main as generateDataModels } from "./diagrams/prisma-erd.mjs";
import { stamped } from "./diagrams/stamp.mjs";

export const DIAGRAMS_DIR = "docs/diagrams";
const TOOLS_DIR = "tools/diagrams";

// One fixed set of settings, so two runs on one machine give the same bytes.
const MERMAID_CONFIG = {
  startOnLoad: false,
  htmlLabels: false,
  // ER boxes are drawn by rough.js, which seeds itself at random unless told.
  handDrawnSeed: 1,
  theme: "neutral",
  securityLevel: "strict",
  fontFamily: "Arial, Helvetica, sans-serif",
  flowchart: {
    htmlLabels: false,
    useMaxWidth: false,
    wrappingWidth: 420,
    nodeSpacing: 40,
    rankSpacing: 70,
  },
  sequence: {
    useMaxWidth: false,
    mirrorActors: false,
    wrap: true,
    width: 170,
    actorMargin: 40,
  },
  er: { useMaxWidth: false },
};

// The slice of playwright-core this script uses. The package lives in
// tools/diagrams, outside this project's type roots, so it is described here.
/**
 * @typedef {{
 *   setContent: (html: string) => Promise<void>,
 *   addScriptTag: (options: { path: string }) => Promise<unknown>,
 *   evaluate: <A, R>(fn: (arg: A) => R | Promise<R>, arg: A) => Promise<R>,
 * }} Page
 * @typedef {{
 *   route: (glob: string, handler: (route: { abort: () => Promise<void> }) => Promise<void>) => Promise<void>,
 *   newPage: () => Promise<Page>,
 * }} Context
 * @typedef {{ newContext: () => Promise<Context>, close: () => Promise<void> }} Browser
 * @typedef {{ launch: (options: { channel?: string }) => Promise<Browser> }} Chromium
 */

/**
 * The global the Mermaid script defines in the page.
 *
 * @typedef {{
 *   initialize: (config: object) => void,
 *   render: (id: string, text: string) => Promise<{ svg: string }>,
 * }} MermaidGlobal
 */

/**
 * Opens the browser the tool installed with, then the Chromium that Playwright
 * cached for the end-to-end tests, then Edge or Chrome. Nothing is downloaded.
 *
 * @param {Chromium} chromium
 * @returns {Promise<Browser>}
 */
async function launchBrowser(chromium) {
  /** @type {unknown[]} */
  const failures = [];
  for (const options of [{}, { channel: "msedge" }, { channel: "chrome" }]) {
    try {
      return await chromium.launch(options);
    } catch (error) {
      failures.push(error);
    }
  }
  throw new Error(
    "No browser could start: neither Playwright's Chromium nor Edge nor Chrome.\n" +
      "Install one with `pnpm --dir apps/e2e exec playwright install chromium`.",
    { cause: failures[0] },
  );
}

/**
 * @param {string} root
 * @param {Map<string, string>} sources name (no extension) to Mermaid text
 * @returns {Promise<Map<string, string>>} name to stamped SVG
 */
async function render(root, sources) {
  const toolsPackage = join(root, TOOLS_DIR, "package.json");
  const mermaidFile = join(
    root,
    TOOLS_DIR,
    "node_modules/mermaid/dist/mermaid.min.js",
  );
  if (!existsSync(mermaidFile)) {
    throw new Error(
      "Mermaid is not installed. Run: pnpm --dir tools/diagrams install --frozen-lockfile",
    );
  }
  /** @type {{ chromium: Chromium }} */
  const { chromium } = createRequire(toolsPackage)("playwright-core");
  const browser = await launchBrowser(chromium);
  try {
    const context = await browser.newContext();
    // The page loads Mermaid from disk and needs nothing else. Refusing every
    // request makes that a fact, not a hope.
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await page.setContent("<!doctype html><html><body></body></html>");
    await page.addScriptTag({ path: mermaidFile });
    await page.evaluate((config) => {
      /** @type {{ mermaid: MermaidGlobal }} */ (
        /** @type {unknown} */ (globalThis)
      ).mermaid.initialize(config);
    }, MERMAID_CONFIG);
    const out = new Map();
    for (const [name, source] of sources) {
      const svg = await page.evaluate(
        async ({ id, text }) => {
          const result = await /** @type {{ mermaid: MermaidGlobal }} */ (
            /** @type {unknown} */ (globalThis)
          ).mermaid.render(id, text);
          return result.svg;
        },
        { id: `diagram-${name}`, text: source },
      );
      out.set(name, stamped(svg, source));
    }
    return out;
  } finally {
    await browser.close();
  }
}

/**
 * @param {string} [root]
 */
export async function main(root = process.cwd()) {
  generateDataModels(root);
  const dir = join(root, DIAGRAMS_DIR);
  const srcDir = join(dir, "src");
  const sources = new Map(
    readdirSync(srcDir)
      .filter((file) => file.endsWith(".mmd"))
      .sort()
      .map((file) => [
        file.slice(0, -4),
        readFileSync(join(srcDir, file), "utf8"),
      ]),
  );
  mkdirSync(dir, { recursive: true });
  const svgs = await render(root, sources);
  for (const [name, svg] of svgs) writeFileSync(join(dir, `${name}.svg`), svg);
  console.log(
    `diagrams: rendered ${svgs.size} SVG files into ${DIAGRAMS_DIR}.`,
  );
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
