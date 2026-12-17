/**
 * Claude compiles an answer schema into a grammar before it answers, and it
 * refuses one whose grammar is too large with HTTP 400 "The compiled grammar
 * is too large" (issue #595). A schema that repeats one object compiles far
 * smaller when the object is written once under `$defs` and pointed to with
 * `$ref`: the PO answer, whose cell appears 20 times, was refused written out
 * (24 objects, 104 properties) and accepted shared (5 objects, 28 properties)
 * on 18 Dec 2026. Claude's structured outputs support `$ref` and `$defs`.
 */

type JsonObject = Record<string, unknown>;

/** Keywords whose values are data, never a schema to look into. */
const DATA_KEYWORDS = new Set([
  "enum",
  "const",
  "required",
  "default",
  "examples",
]);

function isPlainObject(node: unknown): node is JsonObject {
  return typeof node === "object" && node !== null && !Array.isArray(node);
}

function isObjectSchema(node: unknown): node is JsonObject {
  return (
    isPlainObject(node) &&
    node.type === "object" &&
    isPlainObject(node.properties)
  );
}

/** The same text for the same schema, whatever order its keys were written in. */
function canonicalOf(node: unknown): string {
  if (Array.isArray(node)) return `[${node.map(canonicalOf).join(",")}]`;
  if (!isPlainObject(node)) return JSON.stringify(node);
  const keys = Object.keys(node).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalOf(node[key])}`).join(",")}}`;
}

/**
 * The schemas directly inside one schema, each with how to put a new one in
 * its place. A `properties` map holds a schema under every key, whatever the
 * key is called, so a property named "enum" is still a schema.
 */
interface Child {
  readonly child: unknown;
  readonly inMap: boolean;
  readonly key: string;
}

function childrenOf(schema: JsonObject): Child[] {
  return Object.entries(schema).flatMap(([key, child]): Child[] => {
    if (DATA_KEYWORDS.has(key)) return [];
    return [
      { child, inMap: key === "properties" && isPlainObject(child), key },
    ];
  });
}

/** Calls `visit` on every object schema under the root, the root excluded. */
function eachObjectSchema(
  node: unknown,
  isRoot: boolean,
  visit: (schema: JsonObject) => void,
): void {
  if (Array.isArray(node)) {
    for (const item of node) eachObjectSchema(item, false, visit);
    return;
  }
  if (!isPlainObject(node)) return;
  if (!isRoot && isObjectSchema(node)) visit(node);
  for (const { child, inMap } of childrenOf(node)) {
    if (inMap && isPlainObject(child)) {
      for (const property of Object.values(child)) {
        eachObjectSchema(property, false, visit);
      }
    } else {
      eachObjectSchema(child, false, visit);
    }
  }
}

/**
 * The schema with every object that appears more than once written once,
 * under `$defs`, and a `$ref` in each place it appeared. A schema with no
 * repeated object, or one that already has definitions, is returned as it is.
 */
export function withSharedDefinitions(schema: JsonObject): JsonObject {
  if ("$defs" in schema || "definitions" in schema) return schema;
  const seen = new Map<string, number>();
  eachObjectSchema(schema, true, (object) => {
    const key = canonicalOf(object);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  });
  const repeated = new Set(
    [...seen].filter(([, times]) => times > 1).map(([key]) => key),
  );
  if (repeated.size === 0) return schema;

  const definitions: JsonObject = {};
  const nameOf = new Map<string, string>();
  const rewrite = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(rewrite);
    if (!isPlainObject(node)) return node;
    if (isObjectSchema(node)) {
      const key = canonicalOf(node);
      if (repeated.has(key)) {
        let name = nameOf.get(key);
        if (name === undefined) {
          name = `shared${String(nameOf.size + 1)}`;
          nameOf.set(key, name);
          definitions[name] = rewriteInside(node);
        }
        return { $ref: `#/$defs/${name}` };
      }
    }
    return rewriteInside(node);
  };
  const rewriteInside = (schemaNode: JsonObject): JsonObject => {
    const out: JsonObject = { ...schemaNode };
    for (const { child, inMap, key } of childrenOf(schemaNode)) {
      out[key] =
        inMap && isPlainObject(child)
          ? Object.fromEntries(
              Object.entries(child).map(([name, property]) => [
                name,
                rewrite(property),
              ]),
            )
          : rewrite(child);
    }
    return out;
  };
  // The root is never replaced: it is what the request names.
  return { $defs: definitions, ...rewriteInside(schema) };
}
