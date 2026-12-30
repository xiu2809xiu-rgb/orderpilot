import { describe, expect, it } from "vitest";
import { SPARK_QUESTIONS } from "./questions/index.js";
import { NotLikeThis, optionsOf } from "./run-options.js";

const typed = (line: string, env: Record<string, string> = {}) =>
  optionsOf(line.split(" ").filter(Boolean), env);

describe("what somebody types after pnpm eval:spark", () => {
  it("asks everything of the app on this computer when nothing is said", () => {
    expect(typed("")).toEqual({
      list: false,
      page: false,
      api: "http://localhost:3000",
      questions: SPARK_QUESTIONS,
    });
    expect(typed("", { API_PORT: "3107" }).api).toBe("http://localhost:3107");
  });

  it("takes a few questions, in their own order and once each", () => {
    for (const line of [
      "--only pay,approve,pay",
      "--only pay --only approve",
    ]) {
      expect(
        typed(line).questions.map(({ id }) => id),
        line,
      ).toEqual(["approve", "pay"]);
    }
    expect(() => typed("--only approve,aprove")).toThrow(
      'There is no question "aprove".',
    );
  });

  it("asks nobody but an app on this computer", () => {
    for (const address of [
      "http://127.0.0.1:3100",
      "http://[::1]:3100",
      "https://localhost",
    ]) {
      expect(typed(`--api ${address}`).api).toBe(address);
    }
    expect(typed("--api http://localhost:3100/some/path").api).toBe(
      "http://localhost:3100",
    );
    for (const address of [
      "https://orderpilotapp.com",
      "http://localhost.example.test",
      "http://192.168.1.4:3000",
      "localhost:3000",
      "nonsense",
    ]) {
      expect(() => typed(`--api ${address}`), address).toThrow(NotLikeThis);
    }
  });

  it("does not run in CI, but still says there what is asked", () => {
    for (const ci of ["true", "1"]) {
      expect(() => typed("", { CI: ci })).toThrow("CI is set");
      expect(typed("--list", { CI: ci }).list).toBe(true);
      expect(typed("--page", { CI: ci }).page).toBe(true);
    }
    for (const ci of ["", "0", "false"]) {
      expect(typed("", { CI: ci }).questions).toBe(SPARK_QUESTIONS);
    }
  });

  it("does not guess what an unknown word means", () => {
    expect(() => typed("--yes")).toThrow(NotLikeThis);
    expect(() => typed("--yes")).toThrow("--yes");
    expect(() => typed("all")).toThrow(NotLikeThis);
  });
});
