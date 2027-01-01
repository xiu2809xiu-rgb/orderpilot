import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { checkCompose, checkCopies } from "./check-deploy-files.mjs";

const FOLDER = new URL("../../infra/deploy/", import.meta.url);
const real = readFileSync(new URL("docker-compose.prod.yml", FOLDER), "utf8");

test("the real compose file passes", () => {
  assert.deepEqual(checkCompose(real), []);
});

test("a port on another service is refused", () => {
  const broken = real.replace(
    "  redis:\n    <<: *hardened\n",
    '  redis:\n    <<: *hardened\n    ports:\n      - "6379:6379"\n',
  );
  assert.notEqual(broken, real);
  assert.deepEqual(checkCompose(broken), [
    "redis publishes a port; only caddy may",
  ]);
});

test("a latest tag, an unpinned image, S3_ENDPOINT and a postgres service are refused", () => {
  const broken = `${real.replace("caddy:2.11-alpine@", "caddy:latest@")}`
    .replace("redis:8.12.2-alpine@sha256", "redis:8.12.2-alpine#")
    .replace("  S3_REGION:", "  S3_ENDPOINT: http://minio:9000\n  S3_REGION:")
    .replace(
      "\nservices:\n",
      "\nservices:\n  postgres:\n    image: postgres:18\n",
    );
  const problems = checkCompose(broken);
  assert.ok(problems.some((p) => p.includes("caddy uses :latest")));
  assert.ok(problems.some((p) => p.includes("redis image")));
  assert.ok(problems.some((p) => p.includes("S3_ENDPOINT")));
  assert.ok(problems.some((p) => p.includes("postgres or minio")));
});

test("redis without its own user is refused", () => {
  const broken = real.replace("    user: redis\n", "");
  assert.notEqual(broken, real);
  assert.deepEqual(checkCompose(broken), [
    "redis must run as `user: redis`: root cannot write to /data here",
  ]);
});

test("a limit or a price of the AI that does not reach the containers is refused", () => {
  for (const name of [
    "AI_DAILY_CALL_LIMIT",
    "AI_DAILY_COST_LIMIT_USD",
    "AI_PRICE_INPUT_USD_PER_MTOK",
    "AI_PRICE_OUTPUT_USD_PER_MTOK",
    "AI_VISION_PRICE_INPUT_USD_PER_MTOK",
    "AI_VISION_PRICE_OUTPUT_USD_PER_MTOK",
  ]) {
    const broken = real.replace(`  ${name}:\n`, "");
    assert.notEqual(broken, real, name);
    assert.deepEqual(checkCompose(broken), [
      `${name} is not passed to the containers, so the server's .env cannot set it`,
    ]);
  }
});

test("an API that keeps the background jobs beside the worker is refused", () => {
  for (const line of ['  API_RUNS_JOBS: "true"\n', ""]) {
    const broken = real.replace('  API_RUNS_JOBS: "false"\n', line);
    assert.notEqual(broken, real);
    assert.deepEqual(checkCompose(broken), [
      'API_RUNS_JOBS must be "false": the worker runs the background jobs',
    ]);
  }
});

test("a server without its test inbox, or an API that is not told of it, is refused", () => {
  const nowhere = real.replace("  SMTP_HOST: mailpit\n", "");
  assert.notEqual(nowhere, real);
  assert.deepEqual(checkCompose(nowhere), [
    "SMTP_HOST must be mailpit: without it nobody can send a message",
  ]);
  const noInbox = real.replace("\n  mailpit:\n", "\n  another:\n");
  assert.notEqual(noInbox, real);
  assert.deepEqual(checkCompose(noInbox), [
    "there is no mailpit service, so every message that is sent fails",
  ]);
  const forEver = real.replace("    environment:\n      MP_MAX_AGE: 1d\n", "");
  assert.notEqual(forEver, real);
  assert.deepEqual(checkCompose(forEver), [
    "mailpit must have `MP_MAX_AGE: 1d`: a message stays for ever when the nightly reset is held",
  ]);
});

/** @param {string} name @param {string} text What the service's part becomes. */
const withService = (name, text) => {
  const broken = real.replace(
    /** @type {string} */ (serviceOf(name)),
    () => text,
  );
  assert.notEqual(broken, real, name);
  return broken;
};
/** @param {string} name */
const serviceOf = (name) => {
  const from = real.indexOf(`\n  ${name}:\n`) + 1;
  assert.ok(from > 0, name);
  const own = /^ {2}\S.*\n(?: {4}.*\n|\n)*/.exec(real.slice(from));
  return own?.[0] ?? "";
};
const SERVICES = [
  "caddy",
  "web",
  "api",
  "worker",
  "redis",
  "mailpit",
  "migrate",
  "backup",
  "backup-upload",
];

test("a service with no limit on its memory is refused", () => {
  for (const name of SERVICES) {
    const own = serviceOf(name);
    const broken = withService(name, own.replace(/^ {4}mem_limit: .*\n/m, ""));
    assert.deepEqual(checkCompose(broken), [
      `${name} has no mem_limit: the server has 2 GB for all of them`,
    ]);
  }
});

test("a service that keeps rights that it does not need is refused", () => {
  for (const name of SERVICES) {
    const own = serviceOf(name);
    const open = own
      .replace("    <<: *hardened\n", "")
      .replace(/^ {4}cap_drop:\n {6}- ALL\n/m, "");
    assert.deepEqual(checkCompose(withService(name, open)), [
      `${name} keeps rights that it does not need`,
    ]);
  }
});

const HEALTH =
  "the api's health check must ask /health/live: the image's own asks the database, which then never sleeps";

test("a health check of the API that asks the database is refused", () => {
  const broken = real.replace("/health/live", "/health/ready");
  assert.notEqual(broken, real);
  assert.deepEqual(checkCompose(broken), [HEALTH]);
});

test("an API without a health check of its own is refused: the image's asks the database", () => {
  const broken = real.replace(
    /(max-old-space-size=384\n)[\s\S]*?( {4}depends_on:)/,
    "$1$2",
  );
  assert.notEqual(broken, real);
  assert.ok(broken.includes("  worker:"));
  assert.deepEqual(checkCompose(broken), [HEALTH]);
});

test("an API or a worker that a restart of the server would leave stopped is refused", () => {
  const ALWAYS = "    restart: always\n";
  const [head, api, rest, more] = real.split(ALWAYS);
  assert.equal(more, undefined);
  for (const [name, broken] of [
    ["api", `${head}${api}${ALWAYS}${rest}`],
    ["worker", `${head}${ALWAYS}${api}${rest}`],
  ]) {
    assert.deepEqual(checkCompose(String(broken)), [
      `${name} must have \`restart: always\`: the reset of the demo stops it for a moment`,
    ]);
  }
});

const WORKFLOW = readFileSync(
  new URL("../../.github/workflows/deploy.yml", import.meta.url),
  "utf8",
);
const BOOTSTRAP = readFileSync(new URL("bootstrap.sh", FOLDER), "utf8");

test("every file that the server uses is copied, on the first day and with each release", () => {
  const names = readdirSync(FOLDER);
  assert.ok(names.includes("reset-demo.sh"));
  assert.deepEqual(checkCopies(names, WORKFLOW, BOOTSTRAP), []);
});

test("a script that only one of the two copies is refused", () => {
  const names = ["reset-demo.sh", "README.md", "bootstrap.sh"];
  // A comment that names the file copies nothing.
  const workflow = `${WORKFLOW.split(" infra/deploy/reset-demo.sh").join("")}\n# infra/deploy/reset-demo.sh\n`;
  const bootstrap = BOOTSTRAP.replace(" reset-demo.sh", "");
  assert.notEqual(bootstrap, BOOTSTRAP);
  assert.deepEqual(checkCopies(names, workflow, BOOTSTRAP), [
    "deploy.yml does not copy reset-demo.sh",
  ]);
  assert.deepEqual(checkCopies(names, WORKFLOW, bootstrap), [
    "bootstrap.sh does not copy reset-demo.sh",
  ]);
  assert.deepEqual(checkCopies(names, WORKFLOW, ""), [
    "bootstrap.sh does not copy reset-demo.sh",
  ]);
});

const DEPLOY = "node_modules/.bin/prisma migrate deploy";
const MARKERS = "node dist/database/markers/record-migration-markers.js";
const PERMISSIONS = "node dist/database/permissions/give-new-permissions.js";
const STEPS = [DEPLOY, MARKERS, PERMISSIONS].join(" && ");
const MIGRATE = `migrate must run exactly "${STEPS}"`;

test("a migrate command without one of its three steps is refused", () => {
  for (const kept of [
    [MARKERS, PERMISSIONS],
    [DEPLOY, PERMISSIONS],
    [DEPLOY, MARKERS],
  ]) {
    const broken = real.replace(STEPS, kept.join(" && "));
    assert.notEqual(broken, real);
    assert.deepEqual(checkCompose(broken), [MIGRATE], kept.join(" && "));
  }
});

test("a migrate command with its steps in another order is refused", () => {
  for (const order of [
    [MARKERS, DEPLOY, PERMISSIONS],
    [DEPLOY, PERMISSIONS, MARKERS],
    [PERMISSIONS, DEPLOY, MARKERS],
  ]) {
    const broken = real.replace(STEPS, order.join(" && "));
    assert.notEqual(broken, real);
    assert.deepEqual(checkCompose(broken), [MIGRATE], order.join(" && "));
  }
});

test("a migrate command that goes on after a step has failed is refused", () => {
  for (const command of [
    `${DEPLOY}; ${MARKERS} && ${PERMISSIONS}`,
    `${DEPLOY} && ${MARKERS}; ${PERMISSIONS}`,
    `${DEPLOY} || true && ${MARKERS} && ${PERMISSIONS}`,
    `${STEPS} || true`,
  ]) {
    const broken = real.replace(STEPS, command);
    assert.notEqual(broken, real);
    assert.deepEqual(checkCompose(broken), [MIGRATE], command);
  }
});
