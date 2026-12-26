import { describe, expect, it } from "vitest";
import { z } from "zod";
import { describeIssues } from "./describe-issues.js";
import { ConnectorError } from "./system-connector.js";

describe("describeIssues", () => {
  const schema = z.object({
    number: z.string(),
    rows: z.array(z.object({ qty: z.number() })),
  });

  it("writes the path and the code of each issue, an index as *", () => {
    const result = schema.safeParse({ number: 5, rows: [{ qty: "x" }] });
    if (result.success) throw new Error("expected a failure");
    expect(describeIssues(result.error)).toBe(
      "number: invalid_type; rows.*.qty: invalid_type",
    );
  });

  it("never carries a value out of the input", () => {
    const result = schema.safeParse({
      number: { a: "POISON-<script>-7731" },
      rows: [],
    });
    if (result.success) throw new Error("expected a failure");
    expect(describeIssues(result.error)).not.toContain("POISON");
  });

  it("stops at five issues", () => {
    const wide = z.object({
      a: z.string(),
      b: z.string(),
      c: z.string(),
      d: z.string(),
      e: z.string(),
      f: z.string(),
      g: z.string(),
    });
    const result = wide.safeParse({});
    if (result.success) throw new Error("expected a failure");
    expect(describeIssues(result.error).split("; ")).toHaveLength(5);
  });
});

describe("ConnectorError.diagnostic", () => {
  it("is null unless given, and leaves the message fixed", () => {
    expect(new ConnectorError("timeout", true).diagnostic).toBeNull();
    const error = new ConnectorError(
      "bad-shape",
      false,
      undefined,
      "a: invalid_type",
    );
    expect(error.diagnostic).toBe("a: invalid_type");
    expect(error.message).not.toContain("invalid_type");
  });
});
