// The bundle budget: the JavaScript a first visit downloads, gzipped, stays at
// 250 KB or less. "Initial" means what index.html loads up front: its module
// script and its modulepreload links. Route chunks and the 3D chunks (P-23)
// load later, on demand, so they are outside the budget by design.
//
// It also names the largest modules in the initial files, overall and of our
// own code, so a story that grows the entry sees why. The module list comes
// from the report bundle-report.ts writes at build time.
//
// It also checks that the initial files are still the few that the groups in
// vite.config.ts make, with the packages in one and our own code in another
// (ADR 0137), that the developers-only text of unbuilt screens
// (src/locales/en/planned.json) is in no file of the build, that no initial
// file holds pdf.js (it loads only when a page of a document is drawn), and
// that dist holds no .mjs file (the web server has no type for one).
//
// Usage: node scripts/check-bundle-budget.mjs [distDir] [--files] [--report=file]

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

export const BUDGET_BYTES = 250_000;
export const TOP = 5;

/**
 * How many files the first load may come in. It is four: the entry, the
 * packages, our own code and the bundler's runtime. Two more leave room for a
 * change in the bundler; without the groups there are more than fifty.
 */
export const MAX_FILES = 6;

// Vite's cache folder, where bundle-report.ts writes. Not dist: dist is served.
const REPORT = path.join(
  import.meta.dirname,
  "../node_modules/.vite/bundle-report.json",
);

/** The JS files index.html loads at start-up, as paths relative to dist. */
export function initialScripts(html) {
  const found = new Set();
  const tags = html.match(/<(?:script|link)\b[^>]*>/g) ?? [];
  for (const tag of tags) {
    const isScript = tag.startsWith("<script") && /type="module"/.test(tag);
    const isPreload = /rel="modulepreload"/.test(tag);
    if (!isScript && !isPreload) continue;
    const src = /(?:src|href)="([^"]+)"/.exec(tag)?.[1];
    if (src?.endsWith(".js")) found.add(src.replace(/^\//, ""));
  }
  return [...found];
}

export function measureInitialJs(distDir) {
  const html = readFileSync(path.join(distDir, "index.html"), "utf8");
  const files = initialScripts(html).map((file) => ({
    file,
    gzipBytes: gzipSync(readFileSync(path.join(distDir, file))).length,
  }));
  const total = files.reduce((sum, entry) => sum + entry.gzipBytes, 0);
  return { files, total };
}

/** Every string of 20 characters or more in planned.json, which only a dev build loads. */
export function plannedSentences(json) {
  const found = [];
  const walk = (value) => {
    if (typeof value === "string") {
      if (value.length >= 20) found.push(value);
    } else if (value && typeof value === "object") {
      Object.values(value).forEach(walk);
    }
  };
  walk(json);
  return found;
}

function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesUnder(path.join(dir, entry.name))
      : [path.join(dir, entry.name)],
  );
}

/**
 * The text that is in pdf.js's own error message and survives minifying, so a
 * file that holds it holds pdf.js. Our own wrapper sets the same property.
 */
export const PDFJS_MARK = "GlobalWorkerOptions.workerSrc";

/** The initial files that hold pdf.js: it must load only when a page is drawn. */
export function findPdfJsInInitial(distDir, files) {
  return files
    .map(({ file }) => file)
    .filter((file) =>
      readFileSync(path.join(distDir, file), "utf8").includes(PDFJS_MARK),
    );
}

/**
 * Every .mjs file in a build. The web server's type table has no entry for
 * one, so a browser would refuse it as a worker: the build names such an asset
 * .js (vite.config.ts), and this finds one that slipped through.
 */
export function findModuleFiles(distDir) {
  return filesUnder(distDir).filter((file) => file.endsWith(".mjs"));
}

/** The files of a build that contain text meant for developers only. */
export function findPlannedText(distDir, plannedJson) {
  const sentences = plannedSentences(plannedJson);
  return filesUnder(distDir).filter((file) => {
    if (!/\.(js|json|html|css)$/.test(file)) return false;
    const text = readFileSync(file, "utf8");
    return sentences.some((sentence) => text.includes(sentence));
  });
}

/**
 * Shares each initial file's real gzip size among its modules by their
 * weights, then adds up each module across files. The result is an estimate:
 * gzip works on the whole file, not module by module. Returns null when the
 * report does not describe these files (it is from another build).
 */
export function moduleSizes(files, report) {
  const sizes = new Map();
  for (const { file, gzipBytes } of files) {
    const modules = report[file];
    if (!modules) return null;
    const weight = weightOf(modules);
    for (const entry of modules) {
      const share = weight > 0 ? (gzipBytes * entry.weight) / weight : 0;
      sizes.set(entry.module, (sizes.get(entry.module) ?? 0) + share);
    }
  }
  return [...sizes]
    .map(([module, gzipBytes]) => ({ module, gzipBytes }))
    .sort((a, b) => b.gzipBytes - a.gzipBytes);
}

/** Modules from this repository, not from a package. */
export function isOwnCode(module) {
  return !module.includes("node_modules") && /^(apps|packages)\//.test(module);
}

/** Our own code, and the icons it draws: a new icon comes with a change of ours. */
const isOurs = ({ module }) =>
  isOwnCode(module) || module.startsWith("lucide-react/");

/**
 * The initial files that hold our own code and packages together, each with
 * the modules that are astray there: the lighter of the two kinds. Packages
 * that share a file with our code are sent again at every release. A helper of
 * the build tools may stand in either file; the report marks it. Returns null
 * when the report does not describe these files.
 */
export function findMixedFiles(files, report) {
  const mixed = [];
  for (const { file } of files) {
    const modules = report[file];
    if (!modules) return null;
    const ours = modules.filter(isOurs);
    const packages = modules.filter((entry) => !isOurs(entry) && !entry.helper);
    if (ours.length === 0 || packages.length === 0) continue;
    const astray = weightOf(ours) < weightOf(packages) ? ours : packages;
    mixed.push({ file, astray: astray.map(({ module }) => module) });
  }
  return mixed;
}

/**
 * Whether the report tells our own code from the packages, so that a mix would
 * show: it knows some of each in the initial files, and it gives no module by
 * its full path. Such a module is a file of ours that the build did not find
 * below the repository's folder. That happens on Windows when somebody opens
 * the folder in other capitals than it has on disk.
 */
export function tellsKindsApart(files, report) {
  const modules = files.flatMap(({ file }) => report[file] ?? []);
  const known = modules.filter((entry) => !entry.helper);
  return (
    known.some(({ module }) => isOwnCode(module)) &&
    known.some((entry) => !isOurs(entry)) &&
    // The Windows form knows a path of Linux and macOS as well.
    !modules.some(({ module }) => path.win32.isAbsolute(module))
  );
}

function weightOf(modules) {
  return modules.reduce((sum, { weight }) => sum + weight, 0);
}

function kb(bytes) {
  return `${(bytes / 1000).toFixed(1)} KB`;
}

function readReport(file) {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** The first few of a list, and how many more there are. */
function firstFew(list) {
  const more = list.length - TOP;
  const few = list.slice(0, TOP).join(", ");
  return more > 0 ? `${few} and ${String(more)} more` : few;
}

function printModules(title, list) {
  console.log(title);
  for (const { module, gzipBytes } of list.slice(0, TOP)) {
    console.log(`  ${kb(gzipBytes).padStart(8)}  ${module}`);
  }
}

function main() {
  const args = process.argv.slice(2);
  const dist = path.resolve(
    args.find((arg) => !arg.startsWith("--")) ?? "dist",
  );
  const reportFile = args
    .find((arg) => arg.startsWith("--report="))
    ?.slice("--report=".length);
  const { files, total } = measureInitialJs(dist);
  if (files.length === 0) {
    console.error(`No initial scripts found in ${dist}/index.html.`);
    process.exit(1);
  }
  if (args.includes("--files")) {
    for (const { file, gzipBytes } of files) {
      console.log(`  ${file}: ${kb(gzipBytes)} gzip`);
    }
  }
  const over = total > BUDGET_BYTES;
  const margin = over
    ? `OVER the ${kb(BUDGET_BYTES)} budget by ${kb(total - BUDGET_BYTES)}`
    : `within the ${kb(BUDGET_BYTES)} budget, ${kb(BUDGET_BYTES - total)} to spare`;
  console.log(
    `Initial JS: ${kb(total)} gzip in ${String(files.length)} files, ${margin}.`,
  );
  const scattered = files.length > MAX_FILES;
  if (scattered) {
    console.log(
      `More than ${String(MAX_FILES)} initial files: small files pack badly, and each is a request.`,
    );
  }

  const report = readReport(reportFile ?? REPORT);
  const sizes = report ? moduleSizes(files, report) : null;
  const mixed = report ? findMixedFiles(files, report) : null;
  if (sizes) {
    printModules("Largest modules in it (gzip, estimated):", sizes);
    printModules(
      "Largest of our own code:",
      sizes.filter((entry) => isOwnCode(entry.module)),
    );
  }
  const told = mixed !== null && tellsKindsApart(files, report);
  const apart = told && mixed.length === 0;
  if (apart) {
    console.log("Our own code and the packages are in files of their own.");
  }
  if (mixed === null) {
    console.log(
      "What the initial files hold is not known: this build has no report. Run pnpm build, then pnpm budget.",
    );
  } else if (!told) {
    console.log(
      "The report does not tell our own code from the packages, so a mix would not show. Open the repository's folder by the name that it has on disk and build again. If that changes nothing, look at bundle-report.ts.",
    );
  }
  for (const { file, astray } of mixed ?? []) {
    console.log(
      `${file} holds our own code and packages together (${firstFew(astray)}), so every release sends all of it again.`,
    );
  }
  if (scattered || (mixed ?? []).length > 0) {
    console.log(
      'Look at codeSplitting.groups in vite.config.ts: "vendor" takes every package the entry imports but lucide-react, and "web" the rest (ADR 0137).',
    );
  }
  const planned = JSON.parse(
    readFileSync(
      path.resolve(import.meta.dirname, "../src/locales/en/planned.json"),
      "utf8",
    ),
  );
  const leaks = findPlannedText(dist, planned);
  console.log(
    leaks.length === 0
      ? "No developers-only text in the build."
      : `Developers-only text found in: ${leaks.join(", ")}`,
  );
  const pdfJs = findPdfJsInInitial(dist, files);
  console.log(
    pdfJs.length === 0
      ? "No pdf.js in the initial files."
      : `pdf.js found in the initial files: ${pdfJs.join(", ")}`,
  );
  const modules = findModuleFiles(dist);
  console.log(
    modules.length === 0
      ? "No .mjs file in the build."
      : `.mjs files in the build: ${modules.join(", ")}`,
  );
  if (
    over ||
    scattered ||
    !apart ||
    leaks.length > 0 ||
    pdfJs.length > 0 ||
    modules.length > 0
  ) {
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
