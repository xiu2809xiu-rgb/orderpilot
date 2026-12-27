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
// 5. The migrate service runs `prisma migrate deploy` and then
//    `dist/database/markers/record-migration-markers.js`, in that order, so a
//    release records the audit events of what its migrations changed (#466).
// 6. Redis runs as its own user. With every capability dropped, root cannot write
//    to /data, so Redis restarts for ever and the api never starts.
// 7. The daily AI limits and the prices reach the containers. A name that is not
//    passed is ignored without a word, however the server's .env sets it.
// 8. The API leaves the background jobs to the worker. It would read documents
//    too otherwise, and a long read is what the worker keeps away from it.
// 9. The API's health check does not ask the database. One question every ten
//    seconds would keep Neon awake, and its free hours are counted (ADR 0112).

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FILE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../infra/deploy/docker-compose.prod.yml",
);

const AI_LIMITS = [
  "AI_DAILY_CALL_LIMIT",
  "AI_DAILY_COST_LIMIT_USD",
  "AI_PRICE_INPUT_USD_PER_MTOK",
  "AI_PRICE_OUTPUT_USD_PER_MTOK",
  "AI_VISION_PRICE_INPUT_USD_PER_MTOK",
  "AI_VISION_PRICE_OUTPUT_USD_PER_MTOK",
];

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
  let redisUser = "";
  let apiCheck = "";
  let inServices = false;
  for (const line of lines) {
    if (/^services:/.test(line)) inServices = true;
    else if (/^\S/.test(line)) inServices = false;
    const name = /^ {2}([a-z][a-z0-9-]*):\s*$/.exec(line);
    if (inServices && name) service = name[1] ?? "";
    if (inServices && /^\s+ports:/.test(line) && service !== "caddy") {
      problems.push(`${service} publishes a port; only caddy may`);
    }
    const user = /^ {4}user:\s*(\S+)/.exec(line);
    if (inServices && service === "redis" && user) redisUser = user[1] ?? "";
    const health = /127\.0\.0\.1:3000(\/health\/[a-z]+)/.exec(line);
    if (inServices && service === "api" && health) apiCheck = health[1] ?? "";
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
  if (redisUser !== "redis") {
    problems.push(
      "redis must run as `user: redis`: root cannot write to /data here",
    );
  }
  for (const name of AI_LIMITS) {
    if (!lines.some((line) => line.startsWith(`  ${name}:`))) {
      problems.push(
        `${name} is not passed to the containers, so the server's .env cannot set it`,
      );
    }
  }
  if (!lines.includes('  API_RUNS_JOBS: "false"')) {
    problems.push(
      'API_RUNS_JOBS must be "false": the worker runs the background jobs',
    );
  }
  if (apiCheck !== "/health/live") {
    problems.push(
      "the api's health check must ask /health/live: the image's own asks the database, which then never sleeps",
    );
  }
  if (lines.some((line) => /^\s+S3_ENDPOINT:/.test(line))) {
    problems.push("S3_ENDPOINT is set: the demo uses a real bucket");
  }
  if (lines.some((line) => /^ {2}(postgres|minio):/.test(line))) {
    problems.push(
      "a postgres or minio service: the database is Neon, documents are in a bucket",
    );
  }
  const migrate = migrateCommand(lines);
  const deploy = migrate.indexOf("prisma migrate deploy");
  const markers = migrate.indexOf(
    "dist/database/markers/record-migration-markers.js",
  );
  if (deploy < 0 || markers < deploy) {
    problems.push(
      "migrate must run prisma migrate deploy, then dist/database/markers/record-migration-markers.js",
    );
  }
  return problems;
}

/**
 * The text of the migrate service's `command`, which spans lines.
 * @param {string[]} lines The compose file without comment lines.
 * @returns {string} The command, or an empty string when there is none.
 */
function migrateCommand(lines) {
  const start = lines.findIndex((line) => /^ {2}migrate:\s*$/.test(line));
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}\S/.test(line));
  const body = (end < 0 ? rest : rest.slice(0, end)).join("\n");
  const command = /^ {4}command:([\s\S]*?)(?=^ {4}\S|$(?![\s\S]))/m.exec(body);
  return command?.[1] ?? "";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const problems = checkCompose(readFileSync(FILE, "utf8"));
  for (const problem of problems) console.error(`deploy: ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log("deploy: docker-compose.prod.yml follows the rules");
}
