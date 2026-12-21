// Guards the rules of infra/deploy/docker-compose.prod.yml that a review can miss
// (P-24, ADR 0086). It reads the file as text, with no dependencies:
//
//   node scripts/deploy/check-deploy-files.mjs
//
// 1. Only caddy publishes a port, because Docker's rules bypass the host firewall.
// 2. No image uses :latest, and every third-party image is pinned by digest.
// 3. No S3_ENDPOINT: the live demo uses a real bucket, not MinIO.
// 4. No postgres service: the database is Neon (the one postgres image is the
//    backup tool, under the "tools" profile).

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FILE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../infra/deploy/docker-compose.prod.yml",
);

/**
 * @param {string} text The compose file.
 * @returns {string[]} The problems found, empty when it is fine.
 */
export function checkCompose(text) {
  /** @type {string[]} */
  const problems = [];
  const lines = text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"));

  let service = "";
  let inServices = false;
  for (const line of lines) {
    if (/^services:/.test(line)) inServices = true;
    else if (/^\S/.test(line)) inServices = false;
    const name = /^ {2}([a-z][a-z0-9-]*):\s*$/.exec(line);
    if (inServices && name) service = name[1] ?? "";
    if (inServices && /^\s+ports:/.test(line) && service !== "caddy") {
      problems.push(`${service} publishes a port; only caddy may`);
    }
    const image = /^\s+image:\s*(\S+)/.exec(line);
    if (image?.[1]) {
      const ref = image[1];
      const ours = ref.startsWith("${REGISTRY_PREFIX");
      if (ref.includes(":latest")) problems.push(`${service} uses :latest`);
      if (!ours && !ref.includes("@sha256:")) {
        problems.push(`${service} image ${ref} is not pinned by digest`);
      }
    }
  }
  if (lines.some((line) => /^\s+S3_ENDPOINT:/.test(line))) {
    problems.push("S3_ENDPOINT is set: the demo uses a real bucket");
  }
  if (lines.some((line) => /^ {2}(postgres|minio):/.test(line))) {
    problems.push(
      "a postgres or minio service: the database is Neon, documents are in a bucket",
    );
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const problems = checkCompose(readFileSync(FILE, "utf8"));
  for (const problem of problems) console.error(`deploy: ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log("deploy: docker-compose.prod.yml follows the rules");
}
