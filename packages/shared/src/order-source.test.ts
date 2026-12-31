import { describe, expect, it } from "vitest";
import { sprSourceOf, taskSourceOf } from "./order-source.js";

describe("sprSourceOf", () => {
  it("knows a sample by its running number, from 9001 on", () => {
    expect(sprSourceOf("SPR-20270115-0001")).toBe("stored");
    expect(sprSourceOf("SPR-20270115-9000")).toBe("stored");
    expect(sprSourceOf("SPR-20270115-9001")).toBe("sample");
    expect(sprSourceOf("SPR-20270115-10250")).toBe("sample");
  });

  it("takes nothing but an SPR's number for a sample SPR", () => {
    for (const other of [
      "PI-20270115-9001",
      "SO-20270115-9001",
      "SPR-0001",
      "SPR-9001",
      "",
    ])
      expect(sprSourceOf(other), other).toBe("stored");
  });
});

describe("taskSourceOf", () => {
  const ref = (recordNo: string) => ({ recordNo });

  it("takes a task about an order for what its order is, whatever SPR it names", () => {
    expect(taskSourceOf({ orderNo: "SO-0001", ref: null })).toBe("sample");
    expect(
      taskSourceOf({ orderNo: "SO-0001", ref: ref("SPR-20270115-0001") }),
    ).toBe("sample");
    expect(
      taskSourceOf({
        orderNo: "SO-20270115-0001",
        ref: ref("SPR-20270115-9001"),
      }),
    ).toBe("stored");
  });

  it("asks the SPR's number when a task names no order", () => {
    expect(taskSourceOf({ orderNo: null, ref: ref("SPR-20270115-0001") })).toBe(
      "stored",
    );
    expect(taskSourceOf({ orderNo: null, ref: ref("SPR-20270115-9002") })).toBe(
      "sample",
    );
  });

  it("takes a task that names neither for a stored record", () => {
    expect(taskSourceOf({ orderNo: null })).toBe("stored");
    expect(taskSourceOf({ orderNo: null, ref: null })).toBe("stored");
  });
});
