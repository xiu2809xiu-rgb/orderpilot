import { describe, expect, it } from "vitest";
import { allFeatures } from "./registry";

describe("the feature registry", () => {
  it("lists each feature once, with its own path and namespace", () => {
    for (const key of ["id", "path", "namespace"] as const) {
      const values = allFeatures.map((feature) => feature[key]);
      expect(new Set(values).size, key).toBe(values.length);
    }
  });

  it("covers the web features named in the module ownership document", () => {
    expect(allFeatures.map((f) => f.id).sort()).toEqual(
      [
        "audit",
        "connectors",
        "constellation",
        "documents",
        "exceptions",
        "governance",
        "insights",
        "mapping",
        "master-data",
        "monitoring",
        "orders",
        "sprs",
        "workflows",
      ].sort(),
    );
  });
});
