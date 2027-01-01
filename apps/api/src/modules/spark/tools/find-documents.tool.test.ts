import { DOCUMENT_FOUND_PARTS_MAX } from "@orderpilot/shared";
import { describe, expect, it, vi } from "vitest";
import type { ToolContext } from "../../ai/domain/read-only-tool.js";
import {
  SPARK_FOUND_MAX,
  type DocumentSparkReadService,
  type SparkDocumentFind,
} from "../../documents/document-spark-read.service.js";
import type { DocumentActor } from "../../documents/document-types.js";
import { SparkRun } from "../spark-run.js";
import {
  findOf,
  IN_THE_DEMO,
  PAPER_ID,
  paperWith,
} from "../testing/spark-paper.contract.js";
import { findDocumentsTool } from "./find-documents.tool.js";
import {
  MAY_NOT_SEARCH_UPLOADS,
  NO_MATCHING_UPLOAD,
  NO_UPLOAD_AT_ALL,
  foundOutputOf,
  foundResultSchema,
} from "./spark-found-results.js";
import { MAX_RESULT_CHARACTERS } from "./spark-tool-results.js";

const actor: DocumentActor = {
  userId: "u-1",
  role: "SUPPORT",
  displayName: "Sam",
  demo: true,
  sessionId: "s-1",
};
const context: ToolContext = {
  actor: { userId: "u-1", role: "SUPPORT" },
  traceId: "t-1",
  signal: new AbortController().signal,
};

const paper = paperWith({
  foundParts: ["HX-MK-750B"],
  // Half past midnight on the 2nd in Singapore.
  uploadedAt: new Date("2027-01-01T16:30:00Z"),
});

function toolWith(answer: SparkDocumentFind, asking = actor) {
  const find = vi.fn(() => Promise.resolve(answer));
  const run = new SparkRun();
  const tool = findDocumentsTool(
    { find } as unknown as DocumentSparkReadService,
    run,
    asking,
  );
  const ask = (input: Record<string, unknown>) =>
    tool.execute(tool.inputSchema.parse(input), context);
  return { find, run, tool, ask };
}

describe("what find_documents may be asked", () => {
  const { tool } = toolWith(findOf([]));
  const wrong = (input: Record<string, unknown>) =>
    tool.inputSchema
      .safeParse(input)
      .error?.issues.map(({ path, message }) => [path.join("."), message]);

  it("takes nothing at all, or any of the filters of the Documents page", () => {
    expect(tool.inputSchema.parse({})).toEqual({});
    const all = {
      search: "PO 4500123 Quillon",
      type: "PACKING_LIST",
      state: "needs_review",
      documentDateFrom: "2026-12-01",
      documentDateTo: "2026-12-31",
    };
    expect(tool.inputSchema.parse(all)).toEqual(all);
    // "Since November" and "before December" leave the other end open.
    for (const one of [
      { documentDateFrom: "2026-11-01" },
      { documentDateTo: "2026-11-30" },
    ]) {
      expect(tool.inputSchema.parse(one)).toEqual(one);
    }
    // One day is a first and a last one.
    expect(
      wrong({ documentDateFrom: "2026-12-14", documentDateTo: "2026-12-14" }),
    ).toBeUndefined();
  });

  it("counts an empty text as left out, because a strict tool makes a model fill every field in", () => {
    const asked = tool.inputSchema.parse({
      search: "  ",
      type: "AWB",
      documentDateFrom: "",
      documentDateTo: " ",
    });
    expect(asked).toEqual({ type: "AWB" });
  });

  it("refuses a filter that does not exist, and never drops it", () => {
    for (const input of [
      { everyone: true },
      { limit: 5 },
      { customer: "Quillon" },
    ]) {
      expect(wrong(input)?.[0]?.[1]).toContain("Unrecognized key");
    }
  });

  it("refuses a code, a word for a day, one letter and two days the wrong way round, each with what is wrong", () => {
    expect(wrong({ state: "NEEDS_REVIEW" })?.[0]?.[0]).toBe("state");
    expect(wrong({ type: "INVOICE" })?.[0]?.[0]).toBe("type");
    expect(wrong({ documentDateFrom: "December" })?.[0]?.[0]).toBe(
      "documentDateFrom",
    );
    expect(wrong({ documentDateTo: "2026-02-30" })?.[0]?.[0]).toBe(
      "documentDateTo",
    );
    expect(wrong({ search: "x" })?.[0]?.[0]).toBe("search");
    expect(
      wrong({ documentDateFrom: "2026-12-31", documentDateTo: "2026-12-01" }),
    ).toEqual([
      ["documentDateTo", "documentDateTo is before documentDateFrom."],
    ]);
  });
});

describe("what find_documents answers", () => {
  it("reads through the gate as the person asking, and asks for one permission", async () => {
    const t = toolWith(findOf([paper]));
    expect(t.tool.permission).toBe("documents.read");
    await t.ask({ search: "PO 4500123" });
    expect(t.find).toHaveBeenCalledExactlyOnceWith(
      actor,
      { search: "PO 4500123" },
      "t-1",
    );
  });

  it("gives the model what is filed about a paper, and the day it came in as Singapore has it", async () => {
    const t = toolWith(findOf([paper], { matched: 12 }));
    expect(await t.ask({ search: "HX-MK-750B" })).toEqual({
      found: true,
      matched: 12,
      close: false,
      documents: [
        {
          id: PAPER_ID,
          name: "scan_0032.pdf",
          type: "PACKING_LIST",
          documentNo: "PK-5512",
          poNo: "4500123",
          company: "Quillon Trading Pte Ltd",
          customerNo: "C-0036",
          documentDate: "2026-12-14",
          state: "needs_review",
          orderNo: null,
          foundParts: ["HX-MK-750B"],
          uploadedOn: "2027-01-02",
          readByAi: true,
        },
      ],
    });
  });

  it("hands the app the paper to list and the button to all, with what was asked", async () => {
    const t = toolWith(findOf([paper], { matched: 12, close: true }));
    await t.ask({ search: "HX-MK-705B", type: "PACKING_LIST" });
    expect(t.run.sources).toEqual([
      {
        kind: "document",
        id: PAPER_ID,
        label: "Document scan_0032.pdf",
        found: {
          name: "scan_0032.pdf",
          type: "PACKING_LIST",
          documentNo: "PK-5512",
          poNo: "4500123",
          company: "Quillon Trading Pte Ltd",
          foundParts: ["HX-MK-750B"],
          search: "HX-MK-705B",
          close: true,
          readByAi: true,
        },
      },
    ]);
    expect(t.run.opens).toEqual([
      {
        place: "documents",
        find: {
          filters: { search: "HX-MK-705B", type: "PACKING_LIST" },
          matched: 12,
        },
      },
    ]);
  });

  const C36 = { customerNo: "C-0036" };
  const SO1 = { orderNo: "SO-20261202-0001" };
  it.each([
    ["Quillon", {}],
    ["C-0036", C36],
    ["c0036 invoice", C36],
    ["36", C36],
    ["3 invoice", {}],
    ["SO-20261202-0001", SO1],
    ["so 20261202", SO1],
    ["C-0036 SO-20261202-0001", { ...C36, ...SO1 }],
    ["C-0037", {}],
    [undefined, {}],
  ])(
    "hands the app the customer's and the order's number only for a search by it: %j",
    (search, shown) => {
      const { finding } = foundOutputOf(
        findOf([paperWith({ ...C36, ...SO1 })]),
        search === undefined ? {} : { search },
        IN_THE_DEMO,
      );
      const { customerNo, orderNo } = finding?.papers[0]?.found ?? {};
      expect({ customerNo, orderNo }).toEqual({
        customerNo: undefined,
        orderNo: undefined,
        ...shown,
      });
    },
  );

  it("says how much there was to look through when nothing matches, and leads to it", async () => {
    const t = toolWith({
      kind: "nothing",
      documents: 4,
      reading: 1,
      typeOpen: 2,
    });
    expect(await t.ask({ search: "PO 999" })).toEqual({
      found: false,
      message: NO_MATCHING_UPLOAD,
      lookedThrough: 4,
      beingRead: 1,
      typeNotConfirmed: 2,
    });
    expect(t.run.sources).toEqual([]);
    expect(t.run.opens).toEqual([{ place: "documents" }]);
  });

  it("says that there is no upload at all, and leads to the upload page where there is one", async () => {
    for (const [demo, opens] of [
      [true, [{ place: "upload" }]],
      // The page is a part of the demo. Any other sign-in has none.
      [false, []],
    ] as const) {
      const t = toolWith(
        { kind: "nothing", documents: 0, reading: 0, typeOpen: 0 },
        { ...actor, demo },
      );
      expect(await t.ask({})).toMatchObject({
        found: false,
        message: NO_UPLOAD_AT_ALL,
      });
      expect(t.run.opens).toEqual(opens);
    }
  });

  it("says why it was refused, and offers nothing", async () => {
    const t = toolWith({ kind: "refused" });
    expect(await t.ask({})).toEqual({
      found: false,
      refused: true,
      message: MAY_NOT_SEARCH_UPLOADS,
    });
    expect(t.run.sources).toEqual([]);
    expect(t.run.opens).toEqual([]);
  });
});

describe("the size of a result", () => {
  // A quote and a backslash cost two characters of JSON each, and nothing that
  // the gate lets through costs more.
  const long = '"\\'.repeat(200);
  const worst = findOf(
    Array.from({ length: SPARK_FOUND_MAX }, (_, at) =>
      paperWith({
        id: `${PAPER_ID.slice(0, -1)}${String(at)}`,
        name: long,
        type: "PROFORMA_INVOICE",
        documentNo: long,
        poNo: long,
        company: long,
        customerNo: long,
        orderNo: long,
        foundParts: Array.from(
          { length: DOCUMENT_FOUND_PARTS_MAX },
          () => long,
        ),
      }),
    ),
    { matched: 99_999, close: true },
  );

  it("keeps the longest papers there can be under the limit, whole and readable", () => {
    const { result, finding } = foundOutputOf(
      worst,
      { search: "x".repeat(100) },
      IN_THE_DEMO,
    );
    const json = JSON.stringify(result);
    expect(json.length).toBeLessThanOrEqual(MAX_RESULT_CHARACTERS);
    expect(foundResultSchema.parse(JSON.parse(json))).toEqual(result);
    // What the app stores fits its contract too, or the papers would be gone.
    const run = new SparkRun();
    if (finding !== null) run.addFinding(finding);
    expect(run.sources).toHaveLength(SPARK_FOUND_MAX);
  });

  it("cuts a name at 120 characters and a number at 40, and marks the cut", () => {
    const whole = { name: "n".repeat(120), poNo: "7".repeat(40) };
    const { result } = foundOutputOf(
      findOf([
        paperWith({ name: "n".repeat(121), poNo: "7".repeat(41) }),
        paperWith(whole),
      ]),
      {},
      IN_THE_DEMO,
    );
    expect(result).toMatchObject({
      documents: [
        { name: `${"n".repeat(119)}\u2026`, poNo: `${"7".repeat(39)}\u2026` },
        whole,
      ],
    });
  });

  it("calls a file with no name an upload", () => {
    const { finding } = foundOutputOf(
      findOf([paperWith({ name: "" })]),
      {},
      IN_THE_DEMO,
    );
    expect(finding?.papers[0]).toMatchObject({
      label: "Document upload",
      found: { name: "upload" },
    });
  });
});
