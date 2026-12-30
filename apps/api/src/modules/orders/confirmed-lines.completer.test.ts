import { documentConfirmedDataSchema } from "@orderpilot/shared";
import { describe, expect, it, vi } from "vitest";
import { confirmedData } from "../../../test/support/events.js";
import { EventHandlers } from "../../events/event-handlers.js";
import type {
  PoMasterLists,
  PoMatchItem,
} from "../master-data/po-master-lists.js";
import { ConfirmedLinesCompleter } from "./confirmed-lines.completer.js";

const ITEMS: readonly PoMatchItem[] = [
  {
    no: "1001",
    partNumber: "KB-1001",
    vendorItemNo: "V-77",
    description: "Compact wireless keyboard",
  },
  {
    no: "2002",
    partNumber: "MS-2002",
    vendorItemNo: "V-88",
    description: "Silent optical mouse",
  },
];

const [base] = confirmedData().lines;
if (base === undefined) throw new RangeError("The example has a line.");

const line = (lineIndex: number, partNumber: string) => ({
  ...base,
  lineIndex,
  partNumber,
});

const description = (lineIndex: number, finalValue: string) => ({
  id: `lines.description[${String(lineIndex)}]`,
  key: "lines.description" as const,
  finalValue,
  readValue: finalValue,
  confidence: 0.9,
  reviewStatus: "CONFIRMED" as const,
  page: 1,
  box: null,
});

function setup(items = vi.fn(() => Promise.resolve(ITEMS))) {
  const handlers = new EventHandlers();
  const completer = new ConfirmedLinesCompleter(handlers, {
    items,
  } as unknown as PoMasterLists);
  return { completer, handlers, items };
}

describe("ConfirmedLinesCompleter", () => {
  it("registers itself for document.confirmed when the module starts", () => {
    const { completer, handlers } = setup();
    completer.onModuleInit();
    expect(handlers.completerOf("document.confirmed")).toBe(completer);
  });

  it("finds the item of each line by its number, and changes nothing else", async () => {
    const { completer } = setup();
    const data = confirmedData({
      lines: [line(0, "kb-1001"), line(3, "V-88")],
      fields: [description(0, "Compact wireless keyboard")],
    });
    const answer = await completer.complete(data);
    expect(answer).toEqual({
      ...data,
      lines: [
        { ...line(0, "kb-1001"), itemNo: "1001", matchStatus: "MATCHED" },
        { ...line(3, "V-88"), itemNo: "2002", matchStatus: "MATCHED" },
      ],
    });
    expect(documentConfirmedDataSchema.safeParse(answer).success).toBe(true);
  });

  it("calls a line possible, with no item, when only its description or a near number points to one", async () => {
    const { completer } = setup();
    const answer = await completer.complete(
      confirmedData({
        lines: [line(0, "UNKNOWN-9"), line(1, "MS-2003"), line(2, "UNKNOWN-9")],
        fields: [
          description(0, "Compact wireless keyboard"),
          description(2, "Laser printer toner"),
        ],
      }),
    );
    expect(answer.lines.map((l) => [l.matchStatus, l.itemNo])).toEqual([
      ["POSSIBLE", null],
      ["POSSIBLE", null],
      ["UNMATCHED", null],
    ]);
  });

  it("throws while master data cannot be read: a line is not unmatched because nobody could look", async () => {
    const { completer } = setup(
      vi.fn(() => Promise.reject(new Error("no answer"))),
    );
    await expect(completer.complete(confirmedData())).rejects.toThrow(
      "no answer",
    );
  });

  it("asks nobody for a document with no line", async () => {
    const { completer, items } = setup();
    const awb = confirmedData({
      documentType: "AWB",
      currency: null,
      lines: [],
    });
    await expect(completer.complete(awb)).resolves.toEqual(awb);
    expect(items).not.toHaveBeenCalled();
  });
});
