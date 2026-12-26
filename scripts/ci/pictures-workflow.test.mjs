// Guards the pictures workflow (ADR 0107). It builds and runs the branch it is
// started on and takes text a person typed, so what it may not do matters.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
/** @param {string} file */
const read = (file) => readFileSync(path.join(root, file), "utf8");

const lines = read(".github/workflows/pictures.yml")
  .split("\n")
  .filter((line) => !line.trim().startsWith("#"));
const code = lines.join("\n");

/** The keys directly under a top-level key, such as the events under `on:`. */
/** @param {string} key */
const keysUnder = (key) => {
  const start = lines.indexOf(`${key}:`);
  assert.notEqual(start, -1, key);
  const keys = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const found = /^ {2}([\w-]+):(.*)$/.exec(line);
    if (found) keys.push(`${found[1]}:${found[2]}`);
  }
  return keys;
};

test("it starts only by hand", () => {
  assert.deepEqual(keysUnder("on"), ["workflow_dispatch:"]);
});

test("it may read the repository and nothing else, and holds no secret", () => {
  assert.deepEqual(keysUnder("permissions"), ["contents: read"]);
  assert.equal(code.split("permissions:").length, 2);
  for (const word of ["secrets.", "github.token", "GITHUB_TOKEN"]) {
    assert.equal(code.includes(word), false, word);
  }
  assert.match(code, /persist-credentials: false/);
});

// Not only the two inputs: a branch's name is typed by a person too.
test("no expression lands in a script, so nothing a person typed does", () => {
  const filled = lines.filter((line) => line.includes("${{"));
  assert.ok(filled.length >= 6);
  for (const line of filled) {
    assert.match(
      line,
      /^(?:run-name| {2}group| {6}(?:GIT_SHA|PICTURE_SET|PICTURE_SOURCE)| {10}name): /,
    );
  }
});

test("every action is pinned to the commit that ci.yml pins", () => {
  const ci = read(".github/workflows/ci.yml");
  const uses = lines.filter((line) => line.trim().startsWith("uses:"));
  assert.ok(uses.length >= 5);
  for (const line of uses) {
    assert.match(line, /@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    assert.ok(ci.includes(line.trim()), line.trim());
  }
});

test("the lines it uncomments for Business Central are in .env.example", () => {
  const names = /\(BC_\(([A-Z_|]+)\)=\)/.exec(code)?.[1]?.split("|") ?? [];
  assert.ok(names.length >= 6);
  const example = read(".env.example").split("\n");
  for (const name of names) {
    assert.ok(
      example.some((line) => line.startsWith(`# BC_${name}=`)),
      name,
    );
  }
  assert.ok(example.some((line) => line.startsWith("MASTER_DATA_SOURCE=")));
});

test("every set has a name the workflow accepts", () => {
  const folder = path.join(root, "apps/e2e/pictures");
  assert.ok(existsSync(folder));
  const files = readdirSync(folder);
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.match(file, /^[a-z0-9-]+\.pictures\.ts$/);
  }
});
