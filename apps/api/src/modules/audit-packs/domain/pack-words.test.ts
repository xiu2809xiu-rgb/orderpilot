import { AUDIT_PACK_LEFT_OUT } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  LEFT_OUT_WORDS,
  amountInWords,
  dayInWords,
  momentInWords,
  monthInWords,
} from "./pack-words.js";

const shown = (value: string) => ({
  field: "order.amount",
  classification: "confidential" as const,
  masked: false,
  value,
  reason: null,
});

describe("a day and a time", () => {
  it("are written as the app writes them", () => {
    expect(dayInWords("2026-12-07")).toBe("7 Dec 2026");
    expect(dayInWords("2026-09-30")).toBe("30 Sept 2026");
    expect(monthInWords("2026-12")).toBe("December 2026");
  });

  it("are Singapore's, where it is already the next day", () => {
    const evening = new Date("2026-12-31T16:05:00Z");
    expect(dayInWords(evening)).toBe("1 Jan 2027");
    expect(momentInWords(evening)).toBe("1 Jan 2027, 00:05");
    expect(momentInWords(new Date("2026-12-31T15:59:59Z"))).toBe(
      "31 Dec 2026, 23:59",
    );
  });
});

describe("an amount", () => {
  it.each([
    ["7", "USD 7.00"],
    ["999.5", "USD 999.50"],
    ["1000", "USD 1,000.00"],
    ["1234567.89", "USD 1,234,567.89"],
  ])("of %s has its cents and its commas", (value, words) => {
    expect(amountInWords("USD", shown(value))).toBe(words);
  });

  it("that is hidden shows neither its figure nor its currency", () => {
    const hidden = { ...shown("7862.10"), masked: true, value: null };
    expect(amountInWords("USD", hidden)).toBe("Amount hidden");
    expect(amountInWords("USD", { ...shown("7862.10"), masked: true })).toBe(
      "Amount hidden",
    );
  });
});

it("says for every reason why a paper has no file", () => {
  for (const why of AUDIT_PACK_LEFT_OUT) {
    const { row, says } = LEFT_OUT_WORDS[why];
    expect(row.length, why).toBeLessThan(26);
    expect(says, why).toMatch(/^[A-Z].+\.$/);
  }
});
