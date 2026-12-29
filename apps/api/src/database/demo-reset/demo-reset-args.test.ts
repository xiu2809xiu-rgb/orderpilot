import { describe, expect, it } from "vitest";
import { EXIT, USAGE, parseDemoResetArgs } from "./demo-reset-args.js";

describe("the arguments of the demo reset (#731)", () => {
  it.each(["check", "run"] as const)(
    "reads %s with the copy's name",
    (mode) => {
      expect(
        parseDemoResetArgs([mode, "--backup", "db-2026-12-29.dump"]),
      ).toEqual({ ok: true, mode, backup: "db-2026-12-29.dump" });
    },
  );

  it("takes the name of a second copy of the same day", () => {
    expect(
      parseDemoResetArgs(["run", "--backup", "db-2026-12-29T193001.dump"]),
    ).toMatchObject({ ok: true, backup: "db-2026-12-29T193001.dump" });
  });

  it.each([
    ["nothing", []],
    ["no copy", ["run"]],
    ["no name of a copy", ["run", "--backup"]],
    ["an unfinished copy", ["run", "--backup", "db-2026-12-29.dump.partial"]],
    ["a path", ["run", "--backup", "../db-2026-12-29.dump"]],
    ["another word", ["now", "--backup", "db-2026-12-29.dump"]],
    ["one word too many", ["run", "--backup", "db-2026-12-29.dump", "force"]],
  ])("refuses %s", (_what, argv) => {
    expect(parseDemoResetArgs(argv)).toEqual({ ok: false });
  });

  it("says each exit code", () => {
    for (const code of Object.values(EXIT)) {
      expect(USAGE).toMatch(new RegExp(`\\b${String(code)} `));
    }
  });
});
