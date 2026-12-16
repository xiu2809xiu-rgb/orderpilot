import { describe, expect, it } from "vitest";
import { checkKind, differenceTone } from "./checkKind";

describe("the kind of a check", () => {
  it("is the kind the check names, over its outcome's own", () => {
    expect(checkKind({ outcome: "fail", chipKind: "warning" })).toBe("warning");
    expect(checkKind({ outcome: "pass", chipKind: "info" })).toBe("info");
  });

  it("is the outcome's own kind when the check names none", () => {
    expect(checkKind({ outcome: "pass" })).toBe("success");
    expect(checkKind({ outcome: "fail" })).toBe("destructive");
    expect(checkKind({ outcome: "pending" })).toBe("warning");
    expect(checkKind({ outcome: "overdue" })).toBe("destructive");
  });
});

describe("the tone of the checks that did not pass", () => {
  it("is none when nothing differs", () => {
    expect(differenceTone([])).toBeNull();
  });

  it("is amber when every difference is a warning", () => {
    expect(differenceTone(["warning"])).toBe("warning");
    expect(differenceTone(["warning", "warning"])).toBe("warning");
  });

  it("is red as soon as one difference is a failure", () => {
    expect(differenceTone(["warning", "destructive"])).toBe("destructive");
    expect(differenceTone(["destructive"])).toBe("destructive");
  });
});
