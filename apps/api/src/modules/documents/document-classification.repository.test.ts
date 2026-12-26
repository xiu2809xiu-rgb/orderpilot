import { describe, expect, it, vi } from "vitest";
import { Prisma } from "../../generated/prisma/client.js";
import type { DocumentClassification as Row } from "../../generated/prisma/client.js";
import { classificationOf } from "./document-classification.repository.js";

const AT = new Date("2026-12-22T01:00:00.000Z");

const row = (over: Partial<Row> = {}): Row => ({
  id: "00000000-0000-4000-8000-000000000001",
  documentId: "00000000-0000-4000-8000-000000000002",
  runNo: 1,
  mock: true,
  model: "mock",
  promptVersion: "classify-document/1",
  type: "PACKING_LIST",
  certainty: "clear",
  confidence: new Prisma.Decimal("0.95"),
  reasons: ["found_where_pointed"],
  evidence: "exact",
  segmentIds: ["p1-s1"],
  page: 1,
  box: [0.1, 0.1, 0.4, 0.05],
  createdAt: AT,
  decidedType: null,
  decidedById: null,
  decidedAt: null,
  ...over,
});

describe("reading the type row back, leniently", () => {
  it("reads a good row as it is, with no unknown reason", () => {
    const note = vi.fn();
    expect(classificationOf(row(), note)).toMatchObject({
      type: "PACKING_LIST",
      confidence: 0.95,
      reasons: ["found_where_pointed"],
      unknownReasons: false,
      evidence: "exact",
      box: [0.1, 0.1, 0.4, 0.05],
      decidedType: null,
    });
    expect(note).not.toHaveBeenCalled();
  });

  it("reads no row as none", () => {
    expect(classificationOf(null, vi.fn())).toBeNull();
  });

  it("drops an unknown reason, reports its code and sets unknownReasons", () => {
    const note = vi.fn();
    const read = classificationOf(
      row({ reasons: ["hidden_text_renamed", "reader_probable"] }),
      note,
    );
    expect(read?.reasons).toEqual(["reader_probable"]);
    expect(read?.unknownReasons).toBe(true);
    expect(note).toHaveBeenCalledTimes(1);
    expect(String(note.mock.calls[0]?.[0])).toContain("hidden_text_renamed");
  });

  it("reads an unknown evidence word as absent and a box that does not parse as none, keeping the confidence", () => {
    const read = classificationOf(
      row({ evidence: "guessed", box: [1, 2] }),
      vi.fn(),
    );
    expect(read?.evidence).toBe("absent");
    expect(read?.box).toBeNull();
    expect(read?.confidence).toBe(0.95);
  });

  it("reads an unknown type, decided type or certainty as no row at all, with a note", () => {
    for (const over of [
      { type: "SPR_FORM" },
      { decidedType: "SPR_FORM", decidedById: "x", decidedAt: AT },
      { certainty: "sure" },
    ]) {
      const note = vi.fn();
      expect(classificationOf(row(over), note)).toBeNull();
      expect(note).toHaveBeenCalledTimes(1);
    }
  });

  it("keeps a decision beside the reader's answer", () => {
    const read = classificationOf(
      row({
        decidedType: "OTHER",
        decidedById: "00000000-0000-4000-8000-0000000000a1",
        decidedAt: AT,
      }),
      vi.fn(),
    );
    expect(read).toMatchObject({ type: "PACKING_LIST", decidedType: "OTHER" });
  });
});
