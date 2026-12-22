import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { jsonSchemaOf } from "../../../ai/domain/json-schema.js";
import {
  packingListAnswerFromWire,
  packingListAnswerToWire,
  packingListWireAnswerSchema,
  type PackingListModelAnswer,
} from "./packing-list-wire-schema.js";

const cell = { text: "x", at: ["s1"], certainty: "probable" as const };

const answer: PackingListModelAnswer = {
  header: {
    packingListNumber: cell,
    packingListDate: null,
    poNumber: cell,
    customerName: null,
    shipTo: null,
  },
  lines: [{ partNumber: cell, description: null, quantity: cell }],
  totals: { totalQuantity: cell },
  warnings: ["other"],
};

/** A cell as long as the size estimate behind ADR 0096 decision 3 writes it: a part number's piece id and a two-piece description. */
const longCell = (text: string, pieces: number) => ({
  found: true,
  text,
  at: Array.from({ length: pieces }, (_, n) => `s${String(400 + n)}`),
  certainty: "clear" as const,
});

describe("the wire answer of extract-packing-list", () => {
  it("turns found false into null and keeps a found cell whole, in both directions", () => {
    const wire = packingListWireAnswerSchema.parse(
      packingListAnswerToWire(answer),
    );
    expect(wire.header.packingListDate.found).toBe(false);
    expect(packingListAnswerFromWire(wire)).toEqual(answer);
  });

  it("ignores the text, the pieces and the certainty of a cell that is not found", () => {
    const wire = packingListAnswerToWire(answer);
    const noisy = {
      ...wire,
      header: {
        ...wire.header,
        shipTo: {
          found: false,
          text: "made up",
          at: ["s9"],
          certainty: "clear",
        },
      },
    };
    expect(
      packingListAnswerFromWire(packingListWireAnswerSchema.parse(noisy)).header
        .shipTo,
    ).toBeNull();
  });

  it("holds no union, no nullable and no bound a provider refuses", () => {
    const text = JSON.stringify(jsonSchemaOf(packingListWireAnswerSchema));
    expect(text).not.toContain("anyOf");
    expect(text).not.toContain('"null"');
    for (const word of ["minLength", "maxLength", "maxItems", "minimum"]) {
      expect(text).not.toContain(word);
    }
  });

  it("answers in the order of the set's own keys, and no price key", () => {
    const wire = packingListAnswerToWire(answer);
    const set = DOCUMENT_FIELD_SETS.PACKING_LIST;
    expect(Object.keys(wire.header)).toEqual([...set.headerKeys]);
    expect(Object.keys(wire.lines[0] ?? {})).toEqual([...set.lineKeys]);
    expect(Object.keys(wire.totals)).toEqual([...set.totalKeys]);
  });

  it("keeps a full answer at the set's line limit under 15,000 characters, written compactly (S11)", () => {
    const set = DOCUMENT_FIELD_SETS.PACKING_LIST;
    const line = {
      partNumber: longCell("HDWZZ0120EZSTA", 1),
      description: longCell(
        "TP-Link Wireless Access Point Wi-Fi 6 Dual Band",
        2,
      ),
      quantity: longCell("1200", 1),
    };
    const full = {
      header: {
        packingListNumber: longCell("PL-20260707-0041", 1),
        packingListDate: longCell("07 Jul 2026", 1),
        poNumber: longCell("PO-BD-4380-2026", 1),
        customerName: longCell("Dhaka Digital Solutions Limited", 1),
        shipTo: longCell(
          "Dhaka Digital Solutions Limited\nHouse 12 Road 5 Gulshan\nDhaka 1212\nBangladesh",
          4,
        ),
      },
      lines: Array.from({ length: set.maxLines }, () => line),
      totals: { totalQuantity: longCell("142000", 1) },
      warnings: [] as string[],
    };
    const parsed = packingListWireAnswerSchema.parse(full);
    expect(parsed.lines).toHaveLength(40);
    expect(JSON.stringify(parsed).length).toBeLessThan(15_000);
  });
});
