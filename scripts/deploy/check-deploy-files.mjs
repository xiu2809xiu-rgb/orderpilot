// Guards the rules of infra/deploy that a review can miss (P-24, ADR 0086). All but
// 11 are docker-compose.prod.yml's. It reads the files as text, with no dependencies:
//
//   node scripts/deploy/check-deploy-files.mjs
//
// 1. Only caddy publishes a port, because Docker's rules bypass the host firewall.
// 2. No image uses :latest, and every third-party image is pinned by digest.
// 3. No S3_ENDPOINT: the live demo uses a real bucket, not MinIO.
// 4. No postgres service: the database is Neon (the one postgres image is the
//    backup tool, under the "tools" profile).
// 5. The migrate service runs `prisma migrate deploy`, then
//    `dist/database/markers/record-migration-markers.js` and then
//    `dist/database/permissions/give-new-permissions.js`. So a release records the
//    audit events of what its migrations changed (#466), and a new default
//    permission reaches the roles, because it never runs the seed (#804). Each runs
//    only if the one before it worked, or the new version would start on a database
//    whose migration failed.
// 6. Redis runs as its own user. With every capability dropped, root cannot write
//    to /data, so Redis restarts for ever and the api never starts.
// 7. The daily AI limits and the prices reach the containers. A name that is not
//    passed is ignored without a word, however the server's .env sets it.
// 8. The API leaves the background jobs to the worker. It would read documents
//    too otherwise, and a long read is what the worker keeps away from it.
// 9. The API's health check does not ask the database. One question every ten
//    seconds would keep Neon awake, and its free hours are counted (ADR 0112).
// 10. The API and the worker have `restart: always`. The reset of the demo stops
//     them for a moment, and a server that restarts then would not start them
//     again otherwise (ADR 0126).
// 11. Every file that the server uses goes there: deploy.yml copies it with each
//     release, and bootstrap.sh on the first day. A script that only one of them
//     names is missing on a server, or stays as it was there.
// 12. The server has a test inbox, and the API is told where it is. Without the
//     address nobody can send a message, and without the inbox every one fails. It
//     drops each message after a day, also when the nightly reset is held
//     (ADR 0104, #812).
// 13. Every service has a limit on its memory, because the server has 2 GB for all
//     of them, and every one drops the rights that it does not need.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FOLDER = resolve(ROOT, "infra/deploy");

/** What stays at home, or is put in its place once, by hand. */
const NOT_COPIED = [
  "README.md",
  "bootstrap.sh",
  "orderpilot-backup.service",
  "orderpilot-backup.timer",
];

/** What a release does to the database. It stops at a step that fails. */
const MIGRATE = [
  "node_modules/.bin/prisma migrate deploy",
  "node dist/database/markers/record-migration-markers.js",
  "node dist/database/permissions/give-new-permissions.js",
].join(" && ");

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
  /** @type {string[]} */
  const comeBack = [];
  /** @type {Map<string, string[]>} */
  const services = new Map();
  let inServices = false;
  for (const line of lines) {
    if (/^services:/.test(line)) inServices = true;
    else if (/^\S/.test(line)) inServices = false;
    const name = /^ {2}([a-z][a-z0-9-]*):\s*$/.exec(line);
    if (inServices && name) {
      service = name[1] ?? "";
      services.set(service, []);
    }
    if (inServices) services.get(service)?.push(line);
    if (inServices && /^\s+ports:/.test(line) && service !== "caddy") {
      problems.push(`${service} publishes a port; only caddy may`);
    }
    const user = /^ {4}user:\s*(\S+)/.exec(line);
    if (inServices && service === "redis" && user) redisUser = user[1] ?? "";
    if (inServices && line === "    restart: always") comeBack.push(service);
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
  for (const name of ["api", "worker"]) {
    if (!comeBack.includes(name)) {
      problems.push(
        `${name} must have \`restart: always\`: the reset of the demo stops it for a moment`,
      );
    }
  }
  if (!lines.includes("  SMTP_HOST: mailpit")) {
    problems.push(
      "SMTP_HOST must be mailpit: without it nobody can send a message",
    );
  }
  const inbox = services.get("mailpit");
  if (!inbox) {
    problems.push(
      "there is no mailpit service, so every message that is sent fails",
    );
  } else if (!inbox.includes("      MP_MAX_AGE: 1d")) {
    problems.push(
      "mailpit must have `MP_MAX_AGE: 1d`: a message stays for ever when the nightly reset is held",
    );
  }
  for (const [name, own] of services) {
    if (!own.some((line) => line.startsWith("    mem_limit: "))) {
      problems.push(
        `${name} has no mem_limit: the server has 2 GB for all of them`,
      );
    }
    if (!own.includes("    <<: *hardened") && !own.includes("    cap_drop:")) {
      problems.push(`${name} keeps rights that it does not need`);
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
  // With its quotes, so that nothing stands before or after it.
  if (!migrateCommand(lines).includes(`"${MIGRATE}"`)) {
    problems.push(`migrate must run exactly "${MIGRATE}"`);
  }
  return problems;
}

/**
 * @param {string[]} names The files of infra/deploy.
 * @param {string} workflow deploy.yml, which copies them with each release.
 * @param {string} bootstrap bootstrap.sh, which copies them on the first day.
 * @returns {string[]} The problems found, empty when it is fine.
 */
export function checkCopies(names, workflow, bootstrap) {
  const code = workflow
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");
  const sent = [...code.matchAll(/infra\/deploy\/([\w.-]+)/g)].map(
    (match) => match[1],
  );
  const first = /^for f in (.+); do$/m.exec(bootstrap)?.[1]?.split(" ") ?? [];
  return names
    .filter((name) => !NOT_COPIED.includes(name))
    .flatMap((name) => [
      ...(sent.includes(name) ? [] : [`deploy.yml does not copy ${name}`]),
      ...(first.includes(name) ? [] : [`bootstrap.sh does not copy ${name}`]),
    ]);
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
  const problems = [
    ...checkCompose(
      readFileSync(resolve(FOLDER, "docker-compose.prod.yml"), "utf8"),
    ),
    ...checkCopies(
      readdirSync(FOLDER),
      readFileSync(resolve(ROOT, ".github/workflows/deploy.yml"), "utf8"),
      readFileSync(resolve(FOLDER, "bootstrap.sh"), "utf8"),
    ),
  ];
  for (const problem of problems) console.error(`deploy: ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log("deploy: infra/deploy follows the rules");
}
