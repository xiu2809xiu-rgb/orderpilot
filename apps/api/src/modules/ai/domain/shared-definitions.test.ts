import { describe, expect, it } from "vitest";
import { withSharedDefinitions } from "./shared-definitions.js";

const cell = () => ({
  type: "object",
  properties: {
    found: { type: "boolean" },
    text: { type: "string" },
    certainty: { enum: ["clear", "probable", "unsure"] },
  },
  additionalProperties: false,
  required: ["found", "text", "certainty"],
});

const objectOf = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  additionalProperties: false,
  required: Object.keys(properties),
});

describe("an object a schema repeats, written once", () => {
  it("goes under $defs once, and each place it was points to it", () => {
    const shared = withSharedDefinitions(
      objectOf({ poNumber: cell(), poDate: cell(), note: { type: "string" } }),
    );
    expect(shared.$defs).toEqual({ shared1: cell() });
    expect(shared.properties).toEqual({
      poNumber: { $ref: "#/$defs/shared1" },
      poDate: { $ref: "#/$defs/shared1" },
      note: { type: "string" },
    });
    expect(shared.required).toEqual(["poNumber", "poDate", "note"]);
  });

  it("is found inside arrays and under a property named like a keyword", () => {
    const shared = withSharedDefinitions(
      objectOf({
        lines: { type: "array", items: objectOf({ quantity: cell() }) },
        enum: cell(),
      }),
    );
    expect(Object.keys(shared.$defs as object)).toEqual(["shared1"]);
    const sent = JSON.stringify(shared);
    expect(sent.match(/"\$ref":"#\/\$defs\/shared1"/g)).toHaveLength(2);
  });

  it("is one definition whatever order its keys were written in", () => {
    const reordered = {
      required: ["found", "text", "certainty"],
      additionalProperties: false,
      properties: {
        certainty: { enum: ["clear", "probable", "unsure"] },
        text: { type: "string" },
        found: { type: "boolean" },
      },
      type: "object",
    };
    const shared = withSharedDefinitions(
      objectOf({ first: cell(), second: reordered }),
    );
    expect(Object.keys(shared.$defs as object)).toEqual(["shared1"]);
  });

  it("can hold another shared object, pointed to from its own definition", () => {
    const row = () => objectOf({ partNumber: cell(), quantity: cell() });
    const shared = withSharedDefinitions(
      objectOf({ first: row(), second: row() }),
    );
    expect(shared.$defs).toEqual({
      shared1: objectOf({
        partNumber: { $ref: "#/$defs/shared2" },
        quantity: { $ref: "#/$defs/shared2" },
      }),
      shared2: cell(),
    });
  });
});

describe("what is left as it was", () => {
  it("a schema with no repeated object: the same object comes back", () => {
    const schema = objectOf({
      kind: { enum: ["document", "blank"] },
      cell: cell(),
    });
    expect(withSharedDefinitions(schema)).toBe(schema);
  });

  it("a schema that already has definitions", () => {
    const schema = { ...objectOf({ a: cell(), b: cell() }), $defs: {} };
    expect(withSharedDefinitions(schema)).toBe(schema);
  });

  it("data: an enum, a default or an example is never taken for a schema", () => {
    const schema = objectOf({
      a: cell(),
      b: {
        type: "string",
        default: cell(),
        examples: [cell()],
        enum: [cell()],
      },
    });
    // The only object schema here is the cell under a, once: nothing to share.
    expect(withSharedDefinitions(schema)).toBe(schema);
  });

  it("the root itself, which stays the object the request names", () => {
    const shared = withSharedDefinitions(objectOf({ a: cell(), b: cell() }));
    expect(shared.type).toBe("object");
    expect(shared.properties).toEqual({
      a: { $ref: "#/$defs/shared1" },
      b: { $ref: "#/$defs/shared1" },
    });
  });
});
