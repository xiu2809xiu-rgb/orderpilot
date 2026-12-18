import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LANGUAGE,
  DICTATION_LANGUAGES,
  isLanguageId,
  keepLanguage,
  languageTag,
  readLanguage,
} from "./dictationLanguage";

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("the dictation languages", () => {
  it("are exactly the five, with their tags", () => {
    expect(DICTATION_LANGUAGES.map((l) => [l.id, l.tag])).toEqual([
      ["en", "en-US"],
      ["zh", "zh-CN"],
      ["ms", "ms-MY"],
      ["ta", "ta-IN"],
      ["hi", "hi-IN"],
    ]);
    expect(DEFAULT_LANGUAGE).toBe("en");
    expect(languageTag("hi")).toBe("hi-IN");
  });

  it("know their own ids and nothing else", () => {
    expect(isLanguageId("ta")).toBe(true);
    expect(isLanguageId("fr")).toBe(false);
    expect(isLanguageId(undefined)).toBe(false);
  });

  it("are kept for one person, under a prefix of their own", () => {
    keepLanguage("a", "ta");
    expect(readLanguage("a")).toBe("ta");
    expect(readLanguage("b")).toBe("en");
    expect(localStorage.getItem("op.spark.dictationLang.a")).toBe("ta");
  });

  it("read as English when nothing, a stranger or a failing store is there", () => {
    expect(readLanguage(undefined)).toBe("en");
    localStorage.setItem("op.spark.dictationLang.a", "klingon");
    expect(readLanguage("a")).toBe("en");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readLanguage("a")).toBe("en");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => {
      keepLanguage("a", "zh");
    }).not.toThrow();
  });
});
