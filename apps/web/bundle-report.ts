import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import type { Plugin } from "vite";

/**
 * Writes which modules each chunk holds, and a weight for each, to the Vite
 * cache folder, so `pnpm budget` can name what fills the entry chunk. It stays
 * out of dist: the image serves dist, and nobody needs this there.
 */
export const BUNDLE_REPORT = "bundle-report.json";

/**
 * A module of a chunk: a readable name, its gzipped source size, and whether
 * it is a helper that the build tools added themselves.
 */
interface ReportedModule {
  module: string;
  weight: number;
  helper?: boolean;
}

/** Every chunk's modules. */
export type BundleReport = Record<string, ReportedModule[]>;

const PACKAGES = "/node_modules/";

/** Virtual modules start with a NUL byte, and some ids carry a query. */
function asPath(id: string): string {
  return id.replace(/^\0/, "").replace(/\?.*$/, "").replaceAll("\\", "/");
}

/** The package path for a dependency, the repository path for our code. */
export function moduleName(id: string, repoRoot: string): string {
  const clean = asPath(id);
  const inPackage = clean.lastIndexOf(PACKAGES);
  if (inPackage >= 0) return clean.slice(inPackage + PACKAGES.length);
  const root = asPath(repoRoot);
  return clean.startsWith(`${root}/`) ? clean.slice(root.length + 1) : clean;
}

/**
 * Whether Rolldown or Vite added the module itself: it is neither in a package
 * nor in this repository. The readable name alone does not tell, because
 * vite is a package too.
 */
export function isHelper(id: string, repoRoot: string): boolean {
  const clean = asPath(id);
  return !clean.includes(PACKAGES) && !clean.startsWith(`${asPath(repoRoot)}/`);
}

export function bundleReport(repoRoot: string): Plugin {
  let cacheDir = "";
  return {
    name: "orderpilot-bundle-report",
    apply: "build",
    configResolved(config) {
      cacheDir = config.cacheDir;
    },
    generateBundle(_options, bundle) {
      const report: BundleReport = {};
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        report[chunk.fileName] = Object.entries(chunk.modules)
          .map(([id, rendered]) => ({
            module: moduleName(id, repoRoot),
            weight: rendered.code
              ? gzipSync(rendered.code).length
              : rendered.renderedLength,
            ...(isHelper(id, repoRoot) ? { helper: true } : {}),
          }))
          .filter((entry) => entry.weight > 0);
      }
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(path.join(cacheDir, BUNDLE_REPORT), JSON.stringify(report));
    },
  };
}
