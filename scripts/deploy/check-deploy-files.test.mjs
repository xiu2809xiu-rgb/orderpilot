import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkCompose } from "./check-deploy-files.mjs";

const real = readFileSync(
  new URL("../../infra/deploy/docker-compose.prod.yml", import.meta.url),
  "utf8",
);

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
    .replace("redis:8.10.2-alpine@sha256", "redis:8.10.2-alpine#")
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
