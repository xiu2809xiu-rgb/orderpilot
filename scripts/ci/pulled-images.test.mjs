// Guards the list the "Pulled images" job scans: an image missed here is an image
// nobody scans, so these tests lean towards that failure.

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { imagesIn, pulledImages } from "./pulled-images.mjs";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

test("both stacks' pulled images are listed, once each", () => {
  const images = pulledImages(root);
  for (const name of [
    "pgvector/pgvector:",
    "redis:",
    "axllent/mailpit:",
    "caddy:",
    "postgres:",
    "amazon/aws-cli:",
  ]) {
    assert.ok(
      images.some((image) => image.startsWith(name)),
      `${name} is missing from ${images.join(", ")}`,
    );
  }
  assert.equal(new Set(images).size, images.length);
});

test("our own images, images named from a variable and otel-lgtm are left out", () => {
  const images = pulledImages(root);
  assert.equal(
    images.filter(
      (image) =>
        image.startsWith("orderpilot/") ||
        image.includes("${") ||
        image.startsWith("grafana/otel-lgtm:"),
    ).length,
    0,
    images.join(", "),
  );
});

test("an image line is read with its digest, quoted or not, and a comment is not an image", () => {
  assert.deepEqual(
    imagesIn(
      [
        "services:",
        "  a:",
        "    image: caddy:2.11-alpine@sha256:abc",
        '    image: "redis:8"',
        "    image: 'postgres:18' # a note",
        "    # image: not-this:1",
        "image: not-indented:1",
        "    image: ${REGISTRY_PREFIX}-web:${IMAGE_TAG}",
        "    image: orderpilot/api:local",
      ].join("\n"),
    ),
    ["caddy:2.11-alpine@sha256:abc", "redis:8", "postgres:18"],
  );
});
