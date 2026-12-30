import {
  DOCUMENT_FIELD_SETS,
  DOCUMENT_TYPES_READ_NOW,
  READABLE_DOCUMENT_TYPES,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  ScriptedProvider,
  answer,
  harness,
} from "../../../test/support/gateway-harness.js";
import {
  rulePages,
  type RuleRowSpec,
} from "../../../test/support/rule-pages.js";
import type { AppConfig } from "../../config/app-config.js";
import { DocumentFieldsReader } from "./document-fields-reader.js";
import type { DocumentRecord } from "./document-types.js";
import { EXTRACT_PACKING_LIST_FEATURE } from "./domain/extraction/packing-list-prompt.js";
import { PoPromptRenderer } from "./domain/extraction/po-prompt.js";
import { EXTRACT_PO_FEATURE } from "./domain/extraction/po-prompt.js";
import {
  invoiceRuleMockScript,
  packingListRuleMockScript,
  piRuleMockScript,
} from "./field-rule-mock-scripts.js";
import { poRuleMockScript } from "./po-rule-mock-script.js";

const document = { id: "doc-1", attested: true } as unknown as DocumentRecord;

const PACKING_ROWS: RuleRowSpec[] = [
  [[8, "Packing List No.: PL-1001"]],
  [[8, "PO No.: QB-1001"]],
  [
    [6, "Part number"],
    [30, "Description"],
    [62, "Qty"],
    [72, "Cartons"],
  ],
  [
    [6, "QB-A"],
    [30, "A thing"],
    [62, "2"],
    [72, "1"],
  ],
  [
    [6, "QB-B"],
    [30, "Another thing"],
    [62, "3"],
    [72, "1"],
  ],
  [
    [50, "Total quantity"],
    [86, "5"],
  ],
];

const PO_ROWS: RuleRowSpec[] = [
  [[8, "PO No.: QB-1001"]],
  [
    [6, "Part number"],
    [30, "Description"],
    [62, "Qty"],
    [72, "Unit price"],
    [86, "Amount"],
  ],
  [
    [6, "QB-A"],
    [30, "A thing"],
    [62, "2"],
    [72, "5.00"],
    [86, "10.00"],
  ],
  [
    [70, "Total"],
    [86, "10.00"],
  ],
];

const PRICED_ROWS: RuleRowSpec[] = [
  [[8, "Quillon Bay Traders Ltd"]],
  [[8, "PI No.: PI-1001"]],
  [[8, "PO No.: QB-1001"]],
  [
    [6, "Part number"],
    [30, "Description"],
    [62, "Qty"],
    [72, "Unit price"],
    [86, "Amount"],
  ],
  [
    [6, "QB-A"],
    [30, "A thing"],
    [62, "2"],
    [72, "5.00"],
    [86, "10.00"],
  ],
  [
    [60, "Total (USD)"],
    [86, "10.00"],
  ],
];

const renderedOf = (pages: ReturnType<typeof rulePages>): string => {
  const out = new PoPromptRenderer().render(pages);
  if (!out.ok) throw new Error("not rendered");
  return out.text;
};

function setup(over: { origin?: "synthetic" | "real" } = {}) {
  const h = harness({ limits: { maxOutputTokens: 8_192 } });
  h.scripts.register(EXTRACT_PO_FEATURE, poRuleMockScript);
  h.scripts.register(EXTRACT_PACKING_LIST_FEATURE, packingListRuleMockScript);
  h.scripts.register("extract-pi", piRuleMockScript);
  h.scripts.register("extract-invoice", invoiceRuleMockScript);
  const config = {
    dataOrigin: over.origin ?? "synthetic",
  } as unknown as AppConfig;
  return { h, reader: new DocumentFieldsReader(h.gateway, config) };
}

describe("DocumentFieldsReader", () => {
  it("has a reader for every type that is read now", () => {
    const { reader } = setup();
    for (const type of DOCUMENT_TYPES_READ_NOW) {
      expect(reader.reads(type), type).toBe(true);
    }
  });

  it("fails loudly for a type with no reader, and makes no call (S1)", () => {
    const { h, reader } = setup();
    const pages = rulePages(PO_ROWS);
    const unread = READABLE_DOCUMENT_TYPES.filter((t) => !reader.reads(t));
    for (const type of unread) {
      expect(() =>
        reader.read(document, type, renderedOf(pages), pages, "t"),
      ).toThrow(RangeError);
    }
    expect(h.rows).toHaveLength(0);
  });

  it("asks for a packing list with its own feature and version, the server's origin, no actor and no tools (the unit half of S12)", async () => {
    const { h, reader } = setup();
    const pages = rulePages(PACKING_ROWS);
    const read = await reader.read(
      document,
      "PACKING_LIST",
      renderedOf(pages),
      pages,
      "trace-1",
    );
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]?.context).toEqual({
      feature: "extract-packing-list",
      promptVersion: "extract-packing-list/1",
      classification: "confidential",
      origin: "synthetic",
      actor: null,
      traceId: "trace-1",
      documentId: "doc-1",
    });
    expect(h.asked).toEqual([]);
    expect(read).toMatchObject({
      ok: true,
      readAs: "PACKING_LIST",
      mock: true,
      promptVersion: "extract-packing-list/1",
      lines: 2,
    });
  });

  it("assembles a packing list's answer with the packing list's set, not the PO's (S1, the second break)", async () => {
    const { reader } = setup();
    const pages = rulePages(PACKING_ROWS);
    const read = await reader.read(
      document,
      "PACKING_LIST",
      renderedOf(pages),
      pages,
      "t",
    );
    if (!read.ok) throw new Error("not read");
    const set = DOCUMENT_FIELD_SETS.PACKING_LIST;
    const keys = new Set<string>([
      ...set.headerKeys,
      ...set.lineFieldKeys,
      ...set.totalKeys,
    ]);
    expect(read.fields.length).toBeGreaterThan(0);
    for (const field of read.fields) {
      expect(keys.has(field.key), field.key).toBe(true);
    }
    expect(read.fields.find((f) => f.id === "totalQuantity")?.value).toBe("5");
    expect(read.fields.find((f) => f.id === "lines.quantity[1]")?.value).toBe(
      "3",
    );
  });

  it.each([
    ["PROFORMA_INVOICE", "extract-pi", "extract-pi/1", "PI No.: PI-1001"],
    [
      "SALES_INVOICE",
      "extract-invoice",
      "extract-invoice/1",
      "Invoice No.: INV-1001",
    ],
  ] as const)(
    "asks for a %s with its own feature and version, the server's origin, no actor and no tools (the unit half of S12), and assembles it with its own set (S1)",
    async (type, feature, promptVersion, numberLabel) => {
      const { h, reader } = setup();
      const pages = rulePages(
        PRICED_ROWS.map((row, at) => (at === 1 ? [[8, numberLabel]] : row)),
      );
      const read = await reader.read(
        document,
        type,
        renderedOf(pages),
        pages,
        "trace-1",
      );
      expect(h.rows).toHaveLength(1);
      expect(h.rows[0]?.context).toEqual({
        feature,
        promptVersion,
        // Its page may print an account to pay into (#633, ADR 0113).
        classification: "restricted",
        origin: "synthetic",
        actor: null,
        traceId: "trace-1",
        documentId: "doc-1",
      });
      expect(h.asked).toEqual([]);
      if (!read.ok) throw new Error("not read");
      expect(read).toMatchObject({ readAs: type, mock: true, promptVersion });
      const set = DOCUMENT_FIELD_SETS[type];
      const keys = new Set<string>([
        ...set.headerKeys,
        ...set.lineFieldKeys,
        ...set.totalKeys,
      ]);
      for (const field of read.fields) {
        expect(keys.has(field.key), field.key).toBe(true);
      }
      expect(read.fields.find((f) => f.id === "total")?.value).toBe("10.00");
    },
  );

  it.each(["PROFORMA_INVOICE", "SALES_INVOICE"] as const)(
    "sends the server's origin with the call of a %s, real when the server holds real data (S12)",
    async (type) => {
      const { h, reader } = setup({ origin: "real" });
      const pages = rulePages(PRICED_ROWS);
      await reader.read(document, type, renderedOf(pages), pages, "t");
      expect(h.rows[0]?.context.origin).toBe("real");
    },
  );

  const BILLED_TO_SPECTRA: RuleRowSpec[] = [
    [[8, "Bill to"]],
    [[8, "Spectra Demo Pte Ltd"]],
    [[8, "18 Demo Quay, #00-00"]],
  ];
  it.each([
    [
      "billed to Spectra, no note where the money goes to somebody else",
      BILLED_TO_SPECTRA,
      "Demo Vendor Ltd",
      0.8,
    ],
    [
      "billed to Spectra, a note where it goes to Spectra as well",
      BILLED_TO_SPECTRA,
      "Spectra Demo Pte Ltd",
      0.5,
    ],
    [
      'a note where only "Company name" says Spectra, which could be anybody\'s',
      [[[8, "Company name: Spectra Demo Pte Ltd"]]],
      "Demo Vendor Ltd",
      0.5,
    ],
  ] satisfies [string, RuleRowSpec[], string, number][])(
    "takes whose paper a PI is from its page: %s (#633)",
    async (_what, customer, payee, confidence) => {
      const { reader } = setup();
      const [, ...rest] = PRICED_ROWS;
      const pages = rulePages([
        ...customer,
        ...rest,
        [[8, `Beneficiary: ${payee}`]],
      ]);
      const read = await reader.read(
        document,
        "PROFORMA_INVOICE",
        renderedOf(pages),
        pages,
        "t",
      );
      if (!read.ok) throw new Error("not read");
      const name = read.fields.find((f) => f.id === "customerName");
      expect(name).toMatchObject({
        value: "Spectra Demo Pte Ltd",
        confidence,
      });
      expect(name?.reasons.includes("customer_is_supplier")).toBe(
        confidence === 0.5,
      );
    },
  );

  it("reads a PO with the PO's call", async () => {
    const { h, reader } = setup();
    const pages = rulePages(PO_ROWS);
    const read = await reader.read(
      document,
      "CUSTOMER_PO",
      renderedOf(pages),
      pages,
      "t",
    );
    expect(h.rows[0]?.context).toMatchObject({
      feature: "extract-po",
      promptVersion: "extract-po/3",
    });
    expect(read).toMatchObject({ ok: true, readAs: "CUSTOMER_PO" });
  });

  it("answers not ok when the answer holds more lines than the set allows", async () => {
    const cell = { found: false, text: "", at: [], certainty: "clear" };
    const tooMany = {
      header: {
        packingListNumber: cell,
        packingListDate: cell,
        poNumber: cell,
        customerName: cell,
        shipTo: cell,
      },
      lines: Array.from(
        { length: DOCUMENT_FIELD_SETS.PACKING_LIST.maxLines + 1 },
        () => ({
          partNumber: { ...cell, found: true, text: "QB-A", at: ["s1"] },
          description: cell,
          quantity: { ...cell, found: true, text: "2", at: ["s2"] },
        }),
      ),
      totals: { totalQuantity: cell },
      warnings: [],
    };
    const provider = new ScriptedProvider([answer(JSON.stringify(tooMany))]);
    const over = harness({ provider, limits: { maxOutputTokens: 8_192 } });
    const reader = new DocumentFieldsReader(over.gateway, {
      dataOrigin: "synthetic",
    } as unknown as AppConfig);
    const pages = rulePages(PACKING_ROWS);
    expect(
      await reader.read(
        document,
        "PACKING_LIST",
        renderedOf(pages),
        pages,
        "t",
      ),
    ).toEqual({ ok: false });
  });

  it.each([
    ["the deployment says real", "real", true],
    ["the upload was not stated synthetic", "synthetic", false],
  ] as const)(
    "sends the origin real when %s, and the policy refuses it before anything is sent (S12)",
    async (_why, origin, attested) => {
      const h = harness({
        decision: { allowed: false, rule: "r", reason: "no" },
      });
      h.scripts.register(
        EXTRACT_PACKING_LIST_FEATURE,
        packingListRuleMockScript,
      );
      const reader = new DocumentFieldsReader(h.gateway, {
        dataOrigin: origin,
      } as unknown as AppConfig);
      const pages = rulePages(PACKING_ROWS);
      await expect(
        reader.read(
          { ...document, attested },
          "PACKING_LIST",
          renderedOf(pages),
          pages,
          "t",
        ),
      ).rejects.toThrow();
      expect(h.destinationRefusals[0]?.context.origin).toBe("real");
      expect(h.rows.map((row) => row.status)).toEqual(["refused"]);
    },
  );
});
