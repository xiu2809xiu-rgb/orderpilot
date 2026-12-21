import { describe, expect, it } from "vitest";
import documents from "../locales/en/documents.json";
import intake from "../locales/en/directions-intake.json";
import { sizeText } from "./sizeText";

const t = (key: string, options?: Record<string, unknown>) =>
  `${key}:${String(options?.size)}`;

describe("sizeText", () => {
  it("says bytes under 1 KB, KB to the nearest whole, and MB with one decimal", () => {
    expect(sizeText(t, 13)).toBe("files.bytes:13");
    expect(sizeText(t, 86_016)).toBe("files.size:84");
    expect(sizeText(t, 2.4 * 1024 * 1024)).toBe("files.sizeMb:2.4");
  });

  it("starts MB a little early so 1,048,000 bytes is not 1024 KB", () => {
    expect(sizeText(t, 1_048_064)).toBe("files.sizeMb:1.0");
    expect(sizeText(t, 1_048_063)).toBe("files.size:1023");
  });

  it("finds its three keys in every namespace that passes it", () => {
    for (const ns of [documents, intake]) {
      expect(Object.keys(ns.files)).toEqual(
        expect.arrayContaining(["bytes", "size", "sizeMb"]),
      );
    }
  });
});
