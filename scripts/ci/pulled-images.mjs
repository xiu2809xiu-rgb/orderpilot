// Lists the images the two stacks pull from a registry, one per line, for the
// "Pulled images" job in .github/workflows/docker.yml (P-24 part 2). They are read
// from the compose files themselves, so an image added there is scanned without
// anyone remembering to list it. The images we build (orderpilot/...) are scanned
// by the "Docker images" job, and the live stack's own images (named from
// ${REGISTRY_PREFIX}) are those same builds pushed to GHCR.
//
// Usage: node scripts/ci/pulled-images.mjs

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const COMPOSE_FILES = [
  "docker-compose.yml",
  "infra/deploy/docker-compose.prod.yml",
];

// Grafana's otel-lgtm starts only on a developer's machine, under the compose
// profile "observability", and never on the server. It bundles Grafana, Loki,
// Tempo, Prometheus and a collector, whose own advisories would fail this job
// for a tool that holds no data of ours.
const LEFT_OUT = [/^grafana\/otel-lgtm:/];

/**
 * The pulled images named in one compose file's text: every `image:` value that
 * is neither one of ours nor built from a variable.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function imagesIn(text) {
  /** @type {string[]} */
  const found = [];
  for (const line of text.split("\n")) {
    const match = /^\s+image:\s*["']?([^"'\s#]+)/.exec(line);
    const image = match?.[1];
    if (!image) continue;
    if (image.includes("${") || image.startsWith("orderpilot/")) continue;
    if (LEFT_OUT.some((pattern) => pattern.test(image))) continue;
    found.push(image);
  }
  return found;
}

/**
 * Every pulled image of both stacks, once each, in a stable order.
 *
 * @param {string} root The repository's root folder.
 * @returns {string[]}
 */
export function pulledImages(root) {
  const all = COMPOSE_FILES.flatMap((file) =>
    imagesIn(readFileSync(path.join(root, file), "utf8")),
  );
  return [...new Set(all)].sort();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );
  for (const image of pulledImages(root)) console.log(image);
}
