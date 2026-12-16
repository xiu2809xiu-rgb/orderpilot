import { describe, expect, it } from "vitest";
import { parseResetArgs } from "./two-step-reset-args.js";

describe("parseResetArgs", () => {
  it("takes one email", () => {
    expect(parseResetArgs(["a.b@example.test"])).toEqual({
      ok: true,
      email: "a.b@example.test",
    });
  });

  it("drops a leading -- that pnpm passes on", () => {
    expect(parseResetArgs(["--", "a.b@example.test"])).toEqual({
      ok: true,
      email: "a.b@example.test",
    });
  });

  it("refuses no argument", () => {
    expect(parseResetArgs([])).toMatchObject({ ok: false });
    expect(parseResetArgs(["--"])).toMatchObject({ ok: false });
  });

  it("refuses an extra argument", () => {
    expect(parseResetArgs(["a@example.test", "b@example.test"])).toMatchObject({
      ok: false,
    });
    expect(parseResetArgs(["--", "a@example.test", "--force"])).toMatchObject({
      ok: false,
    });
  });

  it("refuses what is not an email", () => {
    expect(parseResetArgs(["not-an-email"])).toMatchObject({ ok: false });
    expect(parseResetArgs([""])).toMatchObject({ ok: false });
  });
});
