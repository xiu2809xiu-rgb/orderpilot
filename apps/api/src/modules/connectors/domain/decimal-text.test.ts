import { describe, expect, it } from "vitest";
import { moneyText, quantityText } from "./decimal-text.js";
import { ConnectorError } from "./system-connector.js";

describe("moneyText", () => {
  it("writes two decimals", () => {
    expect(moneyText(12.5)).toBe("12.50");
    expect(moneyText(0)).toBe("0.00");
    expect(moneyText(350)).toBe("350.00");
    expect(moneyText(1234567.891)).toBe("1234567.89");
    expect(moneyText(-5)).toBe("-5.00");
  });

  it("does not write a negative zero", () => {
    expect(moneyText(-0)).toBe("0.00");
    expect(moneyText(-0.001)).toBe("0.00");
  });

  it("refuses a value that is not a plain number", () => {
    for (const value of [Number.NaN, Infinity, -Infinity, 1e21]) {
      expect(() => moneyText(value)).toThrow(ConnectorError);
    }
    try {
      moneyText(Number.NaN);
    } catch (error) {
      expect(error).toMatchObject({ reason: "bad-shape", retryable: false });
    }
  });
});

describe("quantityText", () => {
  it("writes a whole number as it is", () => {
    expect(quantityText(350)).toBe("350");
    expect(quantityText(0)).toBe("0");
    expect(quantityText(-0)).toBe("0");
    expect(quantityText(-4)).toBe("-4");
  });

  it("writes at most five decimals and trims trailing zeros", () => {
    expect(quantityText(2.5)).toBe("2.5");
    expect(quantityText(0.125)).toBe("0.125");
    expect(quantityText(1.123456789)).toBe("1.12346");
    expect(quantityText(3.000001)).toBe("3");
    expect(quantityText(-0.000001)).toBe("0");
  });

  it("refuses NaN and Infinity", () => {
    for (const value of [Number.NaN, Infinity, -Infinity]) {
      expect(() => quantityText(value)).toThrow(ConnectorError);
    }
  });
});
