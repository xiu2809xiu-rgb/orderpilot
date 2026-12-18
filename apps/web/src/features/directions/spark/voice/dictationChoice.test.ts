import { beforeEach, describe, expect, it } from "vitest";
import { hasDictatedHere, keepChoice } from "./dictationChoice";

const PERSON = "00000000-0000-4000-8000-000000000004";

beforeEach(() => {
  localStorage.clear();
});

describe("hasDictatedHere", () => {
  it("is false for no one and for a person with nothing kept", () => {
    expect(hasDictatedHere(undefined)).toBe(false);
    expect(hasDictatedHere(PERSON)).toBe(false);
  });

  it("is true for a kept consent to the service", () => {
    keepChoice(PERSON, "service", "en");
    expect(hasDictatedHere(PERSON)).toBe(true);
  });

  it("is true for an older English device value", () => {
    localStorage.setItem(`op.spark.dictation.${PERSON}`, "device");
    expect(hasDictatedHere(PERSON)).toBe(true);
  });

  it("is true for the set-up of any language's pack", () => {
    keepChoice(PERSON, "device", "ta");
    expect(hasDictatedHere(PERSON)).toBe(true);
  });

  it("is not true for another person's choice, or for an unknown value", () => {
    keepChoice("someone-else", "service", "en");
    localStorage.setItem(`op.spark.dictation.${PERSON}`, "maybe");
    expect(hasDictatedHere(PERSON)).toBe(false);
  });
});
