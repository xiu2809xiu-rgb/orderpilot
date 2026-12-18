import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appendHeard,
  availabilityOf,
  problemOf,
  speechConstructor,
  transcriptOf,
} from "./speech";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("finding the browser's recogniser", () => {
  it("is null where the browser has none", () => {
    expect(speechConstructor({})).toBeNull();
  });

  it("takes the standard name before the prefixed one, and either alone", () => {
    class Standard {
      readonly kind = "standard";
    }
    class Prefixed {
      readonly kind = "prefixed";
    }
    expect(
      speechConstructor({
        SpeechRecognition: Standard,
        webkitSpeechRecognition: Prefixed,
      }),
    ).toBe(Standard);
    expect(speechConstructor({ webkitSpeechRecognition: Prefixed })).toBe(
      Prefixed,
    );
  });

  it("ignores a name that is not a function", () => {
    expect(speechConstructor({ SpeechRecognition: {} })).toBeNull();
    expect(speechConstructor({ webkitSpeechRecognition: "yes" })).toBeNull();
  });

  it("looks on the window by default", () => {
    class Prefixed {
      readonly kind = "prefixed";
    }
    vi.stubGlobal("webkitSpeechRecognition", Prefixed);
    expect(speechConstructor()).toBe(Prefixed);
  });
});

describe("what available() said", () => {
  it("passes the three answers that mean something and reads all else as unavailable", () => {
    for (const answer of ["available", "downloadable", "downloading"]) {
      expect(availabilityOf(answer)).toBe(answer);
    }
    for (const answer of [undefined, null, true, "maybe", {}]) {
      expect(availabilityOf(answer)).toBe("unavailable");
    }
  });
});

describe("the words for a browser's error", () => {
  it.each([
    ["not-allowed", "blocked"],
    ["audio-capture", "noMicrophone"],
    ["no-speech", "noSpeech"],
    ["network", "network"],
    ["service-not-allowed", "unsupported"],
    ["language-not-supported", "languageUnsupported"],
    ["bad-grammar", "unexpected"],
    ["something-new", "unexpected"],
  ])("tells %s as %s", (code, problem) => {
    expect(problemOf(code)).toBe(problem);
  });

  it("says nothing for aborted: that is the person's own doing", () => {
    expect(problemOf("aborted")).toBeNull();
  });
});

describe("what was heard", () => {
  const part = (transcript: string, isFinal = false) => ({
    isFinal,
    length: 1,
    0: { transcript },
  });

  it("joins every part of the utterance and trims it", () => {
    expect(
      transcriptOf({
        results: Object.assign([part(" how many "), part("monitors ")], {
          length: 2,
        }),
      }),
    ).toBe("how many monitors");
  });

  it("is empty for a result with no alternative", () => {
    expect(
      transcriptOf({
        results: Object.assign([{ isFinal: true, length: 0 }], { length: 1 }),
      }),
    ).toBe("");
  });
});

describe("adding what was heard to what was typed", () => {
  it("puts one space between them, and none after a space or a newline", () => {
    expect(appendHeard("Hello", "there", 100).text).toBe("Hello there");
    expect(appendHeard("Hello ", "there", 100).text).toBe("Hello there");
    expect(appendHeard("Hello\n", "there", 100).text).toBe("Hello\nthere");
    expect(appendHeard("", "there", 100).text).toBe("there");
  });

  it("changes nothing for no words", () => {
    expect(appendHeard("Hello", "  ", 100)).toEqual({
      text: "Hello",
      cut: false,
    });
  });

  it("cuts at the limit and says so", () => {
    expect(appendHeard("abc", "defgh", 6)).toEqual({
      text: "abc de",
      cut: true,
    });
    expect(appendHeard("abc", "def", 7)).toEqual({
      text: "abc def",
      cut: false,
    });
  });

  it("never cuts what was already typed", () => {
    expect(appendHeard("abcdef", "more", 4)).toEqual({
      text: "abcdef",
      cut: true,
    });
  });
});
