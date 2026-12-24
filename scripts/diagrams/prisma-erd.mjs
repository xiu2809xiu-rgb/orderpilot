// Writes the data model diagrams from the Prisma schema, so the picture cannot
// drift from the models. Plain Node, no dependency: it reads the schema text
// itself instead of loading Prisma, which keeps `pnpm diagrams` independent of
// the API's install (ADR 0103).
//
// Usage:
//   node scripts/diagrams/prisma-erd.mjs

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const SCHEMA_DIR = "apps/api/prisma/schema";
export const SOURCE_DIR = "docs/diagrams/src";
export const WHOLE_NAME = "data-model.mmd";

/**
 * @typedef {{
 *   name: string,
 *   type: string,
 *   optional: boolean,
 *   list: boolean,
 *   attrs: string,
 * }} Field
 * @typedef {{ name: string, fields: Field[], blockAttrs: string[] }} Model
 */

/**
 * Cuts a trailing `//` comment, leaving any `//` inside a string alone.
 *
 * @param {string} line
 * @returns {string}
 */
function stripComment(line) {
  let inString = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') inString = !inString;
    if (!inString && char === "/" && line[i + 1] === "/") {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Reads the models of one schema file, in file order. Enums, generators and the
 * datasource are skipped: an enum-typed field keeps the enum's name as its type.
 *
 * @param {string} text
 * @returns {Model[]}
 */
export function parseModels(text) {
  /** @type {Model[]} */
  const models = [];
  /** @type {Model | null} */
  let current = null;
  let skipping = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw).trim();
    if (line === "") continue;
    if (current === null && !skipping) {
      const start = /^model\s+(\w+)\s*\{$/.exec(line);
      if (start?.[1] !== undefined) {
        current = { name: start[1], fields: [], blockAttrs: [] };
      } else if (line.endsWith("{")) {
        skipping = true;
      }
      continue;
    }
    if (line === "}") {
      if (current !== null) models.push(current);
      current = null;
      skipping = false;
      continue;
    }
    if (current === null) continue;
    if (line.startsWith("@@")) {
      current.blockAttrs.push(line);
      continue;
    }
    const field = /^(\w+)\s+(\w+)(\?|\[\])?(?:\s+(.*))?$/.exec(line);
    if (field?.[1] === undefined || field[2] === undefined) continue;
    current.fields.push({
      name: field[1],
      type: field[2],
      optional: field[3] === "?",
      list: field[3] === "[]",
      attrs: field[4] ?? "",
    });
  }
  return models;
}

/**
 * @param {string} list The inside of `[a, b]`.
 * @returns {string[]}
 */
function names(list) {
  return list
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

/**
 * @param {string} attrs
 * @param {string} attr Such as "@id".
 * @returns {boolean}
 */
function hasAttr(attrs, attr) {
  return attrs.split(/\s+/).some((token) => token === attr);
}

/**
 * The field names inside the brackets of a block attribute such as `@@id([a, b])`.
 *
 * @param {Model} model
 * @param {string} kind "@@id" or "@@unique".
 * @returns {string[][]}
 */
function blockColumns(model, kind) {
  return model.blockAttrs.flatMap((attr) => {
    if (!attr.startsWith(`${kind}(`)) return [];
    const inside = /\[([^\]]*)\]/.exec(attr);
    return inside?.[1] === undefined ? [] : [names(inside[1])];
  });
}

/**
 * @typedef {{
 *   child: string,
 *   parent: string,
 *   label: string,
 *   optional: boolean,
 *   one: boolean,
 *   columns: string[],
 * }} Relation
 */

/**
 * The relations a model holds the foreign key for. The other side of a relation
 * carries no columns, so reading only this side draws each relation once.
 *
 * @param {Model} model
 * @param {Set<string>} modelNames
 * @returns {Relation[]}
 */
function relationsOf(model, modelNames) {
  const single = new Set([
    ...model.fields
      .filter((f) => hasAttr(f.attrs, "@id") || hasAttr(f.attrs, "@unique"))
      .map((f) => f.name),
    ...[...blockColumns(model, "@@id"), ...blockColumns(model, "@@unique")]
      .filter((cols) => cols.length === 1)
      .flatMap((cols) => cols),
  ]);
  return model.fields.flatMap((field) => {
    if (!modelNames.has(field.type)) return [];
    const relation = /@relation\(([^)]*)\)/.exec(field.attrs);
    const fields = /fields:\s*\[([^\]]*)\]/.exec(relation?.[1] ?? "");
    if (fields?.[1] === undefined) return [];
    const columns = names(fields[1]);
    const byName = model.fields.filter((f) => columns.includes(f.name));
    return [
      {
        child: model.name,
        parent: field.type,
        label: field.name,
        optional: byName.some((f) => f.optional),
        one: columns.length === 1 && single.has(columns[0] ?? ""),
        columns,
      },
    ];
  });
}

/**
 * @param {Relation} rel
 * @returns {string}
 */
function relationLine(rel) {
  const left = rel.one ? "|o" : "}o";
  const right = rel.optional ? "o|" : "||";
  return `  ${rel.child} ${left}--${right} ${rel.parent} : "${rel.label}"`;
}

/**
 * @param {Model} model
 * @param {Relation[]} relations The relations this model holds.
 * @param {Set<string>} known Every model name of the schema.
 * @returns {string[]}
 */
function entityLines(model, relations, known) {
  const primary = new Set([
    ...model.fields.filter((f) => hasAttr(f.attrs, "@id")).map((f) => f.name),
    ...blockColumns(model, "@@id").flat(),
  ]);
  const unique = new Set([
    ...model.fields
      .filter((f) => hasAttr(f.attrs, "@unique"))
      .map((f) => f.name),
    ...blockColumns(model, "@@unique").flat(),
  ]);
  const foreign = new Set(relations.flatMap((rel) => rel.columns));
  const lines = [`  ${model.name} {`];
  for (const field of model.fields) {
    // A field typed by a model, on either side of a relation, is a line, not a column.
    if (known.has(field.type)) continue;
    const marks = [
      primary.has(field.name) ? "PK" : "",
      foreign.has(field.name) ? "FK" : "",
      unique.has(field.name) ? "UK" : "",
    ].filter((mark) => mark !== "");
    const type = `${field.type}${field.list ? "[]" : ""}`;
    const tail = [marks.join(", "), field.optional ? '"optional"' : ""]
      .filter((part) => part !== "")
      .join(" ");
    lines.push(`    ${type} ${field.name}${tail === "" ? "" : ` ${tail}`}`);
  }
  lines.push("  }");
  return lines;
}

/**
 * One `erDiagram` for the given models. A relation to a model outside the list
 * is left out.
 *
 * @param {Model[]} models
 * @param {{ title: string, allModels?: Model[] }} options `allModels` is every
 *   model of the schema, so a field can be told from a relation to a model that
 *   sits in another file.
 * @returns {string}
 */
export function buildErd(models, options) {
  const known = new Set((options.allModels ?? models).map((m) => m.name));
  const here = new Set(models.map((m) => m.name));
  const lines = [
    "---",
    `title: ${options.title}`,
    "---",
    "%% Generated by scripts/diagrams/prisma-erd.mjs. Do not edit: run pnpm diagrams.",
    "erDiagram",
  ];
  const relations = [];
  for (const model of models) {
    const mine = relationsOf(model, known);
    lines.push(...entityLines(model, mine, known));
    relations.push(...mine.filter((rel) => here.has(rel.parent)));
  }
  for (const rel of relations) lines.push(relationLine(rel));
  return `${lines.join("\n")}\n`;
}

/**
 * Every data model source: the whole schema, then one diagram per schema file
 * that holds models, in file name order.
 *
 * @param {string} schemaDir
 * @returns {Map<string, string>} file name to text
 */
export function generateAll(schemaDir) {
  const files = readdirSync(schemaDir)
    .filter((name) => name.endsWith(".prisma"))
    .sort();
  const perFile = files.map((name) => ({
    name,
    models: parseModels(readFileSync(join(schemaDir, name), "utf8")),
  }));
  const all = perFile.flatMap((file) => file.models);
  const out = new Map();
  out.set(
    WHOLE_NAME,
    buildErd(all, {
      title:
        "Data model, every table (enums left out; generated from the Prisma schema)",
    }),
  );
  for (const file of perFile) {
    if (file.models.length === 0) continue;
    const base = file.name.replace(".prisma", "");
    out.set(
      `data-model-${base}.mmd`,
      buildErd(file.models, {
        title: `Data model, ${base}.prisma (relations to other files left out; generated)`,
        allModels: all,
      }),
    );
  }
  return out;
}

/**
 * @param {string} [root]
 * @returns {string[]} the files written
 */
export function main(root = process.cwd()) {
  const dir = join(root, SOURCE_DIR);
  mkdirSync(dir, { recursive: true });
  const written = [];
  for (const [name, text] of generateAll(join(root, SCHEMA_DIR))) {
    writeFileSync(join(dir, name), text);
    written.push(name);
  }
  console.log(`prisma-erd: wrote ${written.length} data model sources.`);
  return written;
}

if (import.meta.main) main();
