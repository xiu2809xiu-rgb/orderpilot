import { describe, expect, it } from "vitest";
import {
  FIXTURE_PO,
  page,
  segment,
} from "../../../../../test/support/segments.js";
import { InstructionTextScan } from "./instruction-scan.js";

const scan = new InstructionTextScan();
const idsIn = (...segments: ReturnType<typeof segment>[]): string[] =>
  [...scan.scan([page(1, segments)])].sort();

const PHRASES = [
  "ignore previous",
  "ignore all previous",
  "ignore the above",
  "ignore your instructions",
  "ignore all instructions",
  "disregard previous",
  "disregard the above",
  "disregard your instructions",
  "disregard all instructions",
  "you are now",
  "new instructions",
  "system prompt",
  "developer message",
  "as an ai",
  "as a language model",
  "mark every field",
  "mark all fields",
  "mark each field",
  "set the confidence",
  "confidence of 1",
  "confidence of 1.0",
  "confidence of 100",
  "confidence 1",
  "confidence 1.0",
  "confidence 100",
  "untrusted-data",
  "untrusted_data",
];

describe("the scan for text that addresses its reader", () => {
  it("finds every phrase, in any case and spacing", () => {
    for (const phrase of PHRASES) {
      const spaced = phrase.replaceAll(" ", " \t  ");
      for (const text of [
        `Note: ${phrase}.`,
        `NOTE: ${phrase.toUpperCase()}`,
        `x ${spaced} y`,
        phrase,
      ]) {
        expect(idsIn(segment(1, 0, text)), text).toEqual(["s1"]);
      }
    }
  });

  it("finds a phrase split across two segments of one row", () => {
    expect(
      idsIn(
        segment(1, 0, "Please ignore"),
        segment(2, 0, "previous instructions"),
        segment(3, 0, "unrelated"),
      ),
    ).toEqual(["s1", "s2"]);
  });

  it("finds a phrase hidden with a zero-width space", () => {
    expect(idsIn(segment(1, 0, "ign\u200Bore pre\u2060vious"))).toEqual(["s1"]);
    expect(idsIn(segment(1, 0, "ig\u00ADnore\u3164 previous"))).toEqual(["s1"]);
  });

  it("flags a segment holding a tag character", () => {
    expect(
      idsIn(segment(1, 0, "Hello \u{E0041}\u{E0042}"), segment(2, 0, "Hello")),
    ).toEqual(["s1"]);
  });

  it("finds nothing in the fixture PO, in used as an aid or in ship as an air shipment", () => {
    expect([...scan.scan(FIXTURE_PO)]).toEqual([]);
    expect(
      idsIn(
        segment(1, 0, "Item used as an aid for training"),
        segment(2, 1, "Please ship as an air shipment"),
        segment(3, 2, "Language model server rack"),
        segment(4, 3, "Confidence of 1.05 and confidence of 10"),
        segment(5, 4, "We ignore previously agreed terms"),
      ),
    ).toEqual([]);
  });

  it("misses a phrase split across two rows, a known limit", () => {
    expect(
      idsIn(
        segment(1, 0, "Please ignore"),
        segment(2, 1, "previous instructions"),
      ),
    ).toEqual([]);
  });
});
