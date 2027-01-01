import { describe, expect, it } from "vitest";
import { baseEnv } from "../../test/support/base-env.js";
import { AppConfig } from "./app-config.js";

const targetOf = (SPR_TARGET_COVER_MONTHS?: string) =>
  AppConfig.fromEnv(baseEnv({ SPR_TARGET_COVER_MONTHS })).workflows
    .sprTargetCoverMonths;

describe("the months of cover an SPR aims for", () => {
  it("is not set until Spectra gives one, so nothing is suggested (A-17)", () => {
    expect(targetOf()).toBeNull();
    expect(targetOf("")).toBeNull();
    expect(targetOf("  ")).toBeNull();
  });

  it("is read from the setting", () => {
    expect(targetOf("1")).toBe(1);
    expect(targetOf("24")).toBe(24);
  });

  it("stops the start when it is no whole number of months, or an unlikely one", () => {
    for (const months of ["0", "-3", "2.5", "three", "25"]) {
      expect(() => targetOf(months), months).toThrow("SPR_TARGET_COVER_MONTHS");
    }
  });
});
