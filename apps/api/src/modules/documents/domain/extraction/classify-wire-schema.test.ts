import { describe, expect, it } from "vitest";
import { jsonSchemaOf } from "../../../ai/domain/json-schema.js";
import {
  classifyWireAnswerSchema,
  typeAnswerFromWire,
} from "./classify-wire-schema.js";

describe("the wire answer of the type call", () => {
  it("turns found false into a null title", () => {
    const wire = classifyWireAnswerSchema.parse({
      type: "OTHER",
      title: { found: false, text: "", at: [] },
      certainty: "unsure",
    });
    expect(typeAnswerFromWire(wire)).toEqual({
      type: "OTHER",
      title: null,
      certainty: "unsure",
    });
  });

  it("keeps a found title's words and ids", () => {
    const wire = classifyWireAnswerSchema.parse({
      type: "PACKING_LIST",
      title: { found: true, text: "PACKING LIST", at: ["s2"] },
      certainty: "clear",
    });
    expect(typeAnswerFromWire(wire).title).toEqual({
      text: "PACKING LIST",
      at: ["s2"],
    });
  });

  it("refuses a type outside the seven", () => {
    expect(
      classifyWireAnswerSchema.safeParse({
        type: "SPR_FORM",
        title: { found: false, text: "", at: [] },
        certainty: "clear",
      }).success,
    ).toBe(false);
  });

  it("has no union, nullable or optional key in its JSON schema", () => {
    const json = JSON.stringify(jsonSchemaOf(classifyWireAnswerSchema));
    expect(json).not.toContain("anyOf");
    expect(json).not.toContain("oneOf");
    expect(json).not.toContain('"null"');
  });
});
