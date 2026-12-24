import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, it } from "node:test";

import { checkDiagrams } from "./check-diagrams.mjs";
import { generateAll } from "./diagrams/prisma-erd.mjs";
import { stamped } from "./diagrams/stamp.mjs";

const SCRIPT = join(import.meta.dirname, "check-diagrams.mjs");
const SOURCE = "flowchart LR\n  a --> b\n";
const SCHEMA = "model A {\n  id String @id\n}\n";

describe("check-diagrams", () => {
  /** @type {string} */
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "diagrams-"));
    mkdirSync(join(root, "docs/diagrams/src"), { recursive: true });
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** @param {string} name @param {string} source @param {string} [svgSource] */
  const pair = (name, source, svgSource = source) => {
    writeFileSync(join(root, `docs/diagrams/src/${name}.mmd`), source);
    writeFileSync(
      join(root, `docs/diagrams/${name}.svg`),
      stamped("<svg/>", svgSource),
    );
  };

  it("passes a fresh pair", async () => {
    pair("flow", SOURCE);
    const result = await checkDiagrams(root);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
  });

  it("passes a source with Windows line ends against an LF stamp", async () => {
    pair("flow", SOURCE.replace(/\n/g, "\r\n"), SOURCE);
    assert.deepEqual((await checkDiagrams(root)).errors, []);
  });

  it("fails a stale stamp and names the file", async () => {
    pair("flow", SOURCE, "flowchart LR\n  a --> c\n");
    const { errors } = await checkDiagrams(root);
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? "", /flow\.svg is stale/);
  });

  it("fails a source with no SVG", async () => {
    writeFileSync(join(root, "docs/diagrams/src/lonely.mmd"), SOURCE);
    const { errors } = await checkDiagrams(root);
    assert.match(
      errors.join("\n"),
      /lonely\.mmd has no docs\/diagrams\/lonely\.svg/,
    );
  });

  it("fails an SVG with no source", async () => {
    writeFileSync(
      join(root, "docs/diagrams/orphan.svg"),
      stamped("<svg/>", SOURCE),
    );
    const { errors } = await checkDiagrams(root);
    assert.match(
      errors.join("\n"),
      /orphan\.svg has no docs\/diagrams\/src\/orphan\.mmd/,
    );
  });

  it("fails an SVG with no stamp", async () => {
    writeFileSync(join(root, "docs/diagrams/src/flow.mmd"), SOURCE);
    writeFileSync(join(root, "docs/diagrams/flow.svg"), "<svg/>");
    assert.match(
      (await checkDiagrams(root)).errors.join("\n"),
      /no source-sha256 stamp/,
    );
  });

  it("only warns, and exits 0, when the data model no longer matches the schema", () => {
    mkdirSync(join(root, "apps/api/prisma/schema"), { recursive: true });
    writeFileSync(join(root, "apps/api/prisma/schema/a.prisma"), SCHEMA);
    for (const [file, text] of generateAll(
      join(root, "apps/api/prisma/schema"),
    )) {
      pair(file.slice(0, -4), text);
    }
    const ok = spawnSync(process.execPath, [SCRIPT], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stderr.includes("warning"), false);

    writeFileSync(
      join(root, "apps/api/prisma/schema/a.prisma"),
      `${SCHEMA}model B {\n  id String @id\n}\n`,
    );
    const stale = spawnSync(process.execPath, [SCRIPT], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(stale.status, 0, stale.stderr);
    assert.match(
      stale.stderr,
      /data-model\.mmd no longer matches the Prisma schema/,
    );
    assert.match(stale.stderr, /pnpm diagrams/);
  });

  it("exits 1 and prints the command to run when a stamp is stale", () => {
    pair("flow", SOURCE, "other\n");
    const result = spawnSync(process.execPath, [SCRIPT], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /pnpm --dir tools\/diagrams install --frozen-lockfile/,
    );
  });
});
