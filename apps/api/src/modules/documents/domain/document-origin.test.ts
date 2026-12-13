import { describe, expect, it } from "vitest";
import { documentOriginOf } from "./document-origin.js";

describe("documentOriginOf", () => {
  it("is synthetic only when the deployment says synthetic and the person stated the file is", () => {
    expect(documentOriginOf("synthetic", true)).toBe("synthetic");
  });

  it("is real when the person did not state the file is synthetic", () => {
    expect(documentOriginOf("synthetic", false)).toBe("real");
  });

  it("is real when the deployment's data is real, whatever the person stated", () => {
    expect(documentOriginOf("real", true)).toBe("real");
  });

  it("is real when neither says synthetic", () => {
    expect(documentOriginOf("real", false)).toBe("real");
  });
});
