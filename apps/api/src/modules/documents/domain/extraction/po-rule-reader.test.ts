import { describe, expect, it } from "vitest";
import {
  judge,
  ruleAnswerOf,
  ruleReading,
  rulePages,
  type RuleRowSpec,
} from "../../../../../test/support/rule-pages.js";
import { PoExtractionAssembler } from "./po-extraction.js";
import { PoRuleReader } from "./po-rule-reader.js";

// The rule reader on documents laid out by hand, as rows of pieces that no
// generator made. After the assembler of ADR 0078 has judged the answer, no
// wrong value may stand at 0.9 or more, and what is not printed is null.

const NO_FAULTS = { wrongAtNinety: [], invented: [], missed: [] };

describe("the rule reader on a letter, where the buyer signs it", () => {
  const letter = (name: string): RuleRowSpec[] => [
    [
      [10, "Larkfield Imports Pte Ltd"],
      [70, "Date:"],
      [81, "25 Sep 2026"],
    ],
    [[10, "9 Quay Lane"]],
    [[10, "To: Spectra Demo Pte Ltd"]],
    [[10, "Purchase order no. PO-LK-4163"]],
    [[10, "Yours faithfully,"]],
    [[10, name]],
    [[10, "Purchasing Department"]],
  ];

  it("reads the name under the closing words as the buyer, only as probable, and leaves the bill-to for a person", () => {
    const { header } = ruleAnswerOf(rulePages(letter("Dariusz Penhallow")));
    expect(header.buyerContact?.text).toBe("Dariusz Penhallow");
    expect(header.buyerContact?.certainty).toBe("probable");
    expect(header.billTo).toBeNull();
  });

  it("reads no buyer from a line that is not a name, or from a letter with no closing words", () => {
    expect(
      ruleAnswerOf(rulePages(letter("Ref 4417"))).header.buyerContact,
    ).toBeNull();
    expect(
      ruleAnswerOf(rulePages(letter("Spectra Trading Pte Ltd"))).header
        .buyerContact,
    ).toBeNull();
    const open = letter("Dariusz Penhallow").filter(
      (row) => row[0]?.[1] !== "Yours faithfully,",
    );
    expect(ruleAnswerOf(rulePages(open)).header.buyerContact).toBeNull();
  });
});

describe("the rule reader on a hand-made PO with its labels above their values", () => {
  const rows: RuleRowSpec[] = [
    [
      [6, "Fenwick Harbour Supplies Pte Ltd"],
      [66, "PURCHASE ORDER"],
    ],
    [
      [6, "PO NUMBER"],
      [30, "ORDER DATE"],
      [55, "CURRENCY"],
    ],
    [
      [6, "FH-20817"],
      [30, "05 Nov 2026"],
      [55, "USD"],
    ],
    [
      [6, "DELIVERY DATE"],
      [30, "PAYMENT TERMS"],
    ],
    [
      [6, "20 Nov 2026"],
      [30, "Net 45 days"],
    ],
    [[6, "SHIP TO"]],
    [[6, "Fenwick Harbour Supplies Pte Ltd"]],
    [[6, "12 Tideway Lane"]],
    [[6, "Colombo 00300"]],
    [[6, "Sri Lanka"]],
    // The columns come in another order, with one the reader does not know between two it does.
    [
      [6, "Qty"],
      [14, "Part no."],
      [34, "Lead time"],
      [52, "Description"],
      [76, "Unit price"],
      [90, "Total"],
    ],
    [
      [6, "10"],
      [14, "AB-100-X"],
      [34, "3 wks"],
      [52, "Network switch 24-port"],
      [78, "120.00"],
      [90, "1,200.00"],
    ],
    [[52, "managed, rack mount"]],
    [
      [6, "5"],
      [14, "CD-220"],
      [34, "2 wks"],
      [52, "Patch panel 48-port"],
      [78, "45.50"],
      [90, "227.50"],
    ],
    [
      [70, "Total (USD)"],
      [90, "1,427.50"],
    ],
  ];
  const printed = {
    customerName: "Fenwick Harbour Supplies Pte Ltd",
    poNumber: "FH-20817",
    poDate: "2026-11-05",
    requiredDate: "2026-11-20",
    currency: "USD",
    paymentTerms: "Net 45 days",
    shipTo:
      "Fenwick Harbour Supplies Pte Ltd, 12 Tideway Lane, Colombo 00300, Sri Lanka",
    "lines.partNumber[0]": "AB-100-X",
    "lines.description[0]": "Network switch 24-port managed, rack mount",
    "lines.quantity[0]": "10",
    "lines.unitPrice[0]": "120.00",
    "lines.amount[0]": "1200.00",
    "lines.partNumber[1]": "CD-220",
    "lines.description[1]": "Patch panel 48-port",
    "lines.quantity[1]": "5",
    "lines.unitPrice[1]": "45.50",
    "lines.amount[1]": "227.50",
    total: "1427.50",
  };

  it("reads every printed field, wraps the description, drops the unknown column and gives no wrong value", () => {
    const { answer, outcome } = ruleReading(rulePages(rows));
    expect(judge(outcome, printed)).toEqual(NO_FAULTS);
    expect(outcome.warnings).toEqual([]);
    expect(outcome.lines).toBe(2);
    expect(JSON.stringify(answer.lines)).not.toContain("wks");
  });

  it("is sure of a value under its exact label, and only probable of a name it found without one", () => {
    const { outcome } = ruleReading(rulePages(rows));
    const byId = new Map(outcome.fields.map((f) => [f.id, f]));
    expect(byId.get("poNumber")?.confidence).toBe(0.95);
    expect(byId.get("customerName")?.confidence).toBe(0.8);
    expect(byId.get("customerName")?.reasons).toContain("reader_probable");
  });
});

describe("the rule reader on a hand-made PO with labels and values in one piece", () => {
  const rows: RuleRowSpec[] = [
    [
      [8, "Kestrel Valley Outfitters"],
      [62, "Purchase order no.: KV-5531"],
    ],
    // 03/04/2026 reads as 3 April or as 4 March.
    [
      [8, "Date: 03/04/2026"],
      [62, "Required by: 17 Apr 2026"],
    ],
    [
      [8, "Payment terms: Net 30 days"],
      [62, "Delivery terms: DAP Chittagong"],
    ],
    [[8, "Buyer: Priya Ramanathan"]],
    // One piece holds two headings, and the currency is only in a heading.
    [
      [6, "Line Item code"],
      [30, "Description"],
      [62, "Qty"],
      [72, "Price"],
      [86, "Amount (USD)"],
    ],
    [
      [6, "1"],
      [14, "KV-RAIN-JKT-M"],
      [30, "Rain jacket, medium"],
      [62, "24"],
      [72, "38.00"],
      [86, "912.00"],
    ],
    [
      [6, "2"],
      [14, "KV-GLV-L"],
      [30, "Work gloves, large"],
      [62, "60"],
      [72, "6.40"],
      [86, "384.00"],
    ],
    [
      [80, "Total"],
      [86, "1,296.00"],
    ],
  ];
  const printed = {
    customerName: "Kestrel Valley Outfitters",
    poNumber: "KV-5531",
    requiredDate: "2026-04-17",
    currency: "USD",
    incoterms: "DAP Chittagong",
    paymentTerms: "Net 30 days",
    buyerContact: "Priya Ramanathan",
    "lines.partNumber[0]": "KV-RAIN-JKT-M",
    "lines.description[0]": "Rain jacket, medium",
    "lines.quantity[0]": "24",
    "lines.unitPrice[0]": "38.00",
    "lines.amount[0]": "912.00",
    "lines.partNumber[1]": "KV-GLV-L",
    "lines.description[1]": "Work gloves, large",
    "lines.quantity[1]": "60",
    "lines.unitPrice[1]": "6.40",
    "lines.amount[1]": "384.00",
    total: "1296.00",
  };

  it("reads each value out of its piece and gives no wrong value", () => {
    const { outcome } = ruleReading(rulePages(rows));
    expect(judge(outcome, printed)).toEqual({
      ...NO_FAULTS,
    });
  });

  it("gives no date for 03/04/2026, keeps what is printed, and holds it below 0.9", () => {
    const { outcome } = ruleReading(rulePages(rows));
    const date = outcome.fields.find((f) => f.id === "poDate");
    expect(date?.value).toBeNull();
    expect(date?.printed).toBe("03/04/2026");
    expect(date?.reasons).toContain("date_ambiguous");
    expect(date?.confidence).toBeLessThan(0.9);
  });

  it("takes the currency from a heading when there is no label, as probable", () => {
    const { outcome } = ruleReading(rulePages(rows));
    const currency = outcome.fields.find((f) => f.id === "currency");
    expect(currency?.value).toBe("USD");
    expect(currency?.confidence).toBe(0.8);
  });

  it("takes the top-left piece for a customer with no company word, as probable", () => {
    const { outcome } = ruleReading(rulePages(rows));
    const customer = outcome.fields.find((f) => f.id === "customerName");
    expect(customer?.value).toBe("Kestrel Valley Outfitters");
    expect(customer?.confidence).toBe(0.8);
  });
});

describe("the rule reader on a hand-made order confirmation", () => {
  const rows: RuleRowSpec[] = [
    [
      [8, "Northgate Marine Supply Ltd"],
      [64, "ORDER CONFIRMATION"],
    ],
    [
      [8, "Order number"],
      [40, "88-1202"],
    ],
    [
      [8, "PO number"],
      [40, "NM-3301"],
    ],
    [
      [8, "PO date"],
      [40, "12 Nov 2026"],
    ],
    [
      [8, "Currency"],
      [40, "USD"],
    ],
    [[8, "PAYMENT TERMS"]],
    [[8, "See terms, page 2"]],
    [
      [6, "Part number"],
      [24, "Description"],
      [60, "Qty"],
      [72, "Unit price"],
      [88, "Amount"],
    ],
    // Right-aligned prices start further left the longer they are.
    [
      [6, "NM-ANCH-12"],
      [24, "Anchor shackle 12 mm"],
      [61, "200"],
      [75, "4.50"],
      [87, "900.00"],
    ],
    [
      [6, "NM-ROPE-30"],
      [24, "Mooring rope 30 m"],
      [61, "15"],
      [72, "118.00"],
      [85, "1,770.00"],
    ],
    [
      [6, "NM-FEND-L"],
      [24, "Fender, large"],
      [60, "8"],
      [70, "1,050.00"],
      [85, "8,400.00"],
    ],
    [[86, "TOTAL (USD)"]],
    [[80, "11,070.00"]],
  ];
  const printed = {
    customerName: "Northgate Marine Supply Ltd",
    poNumber: "NM-3301",
    poDate: "2026-11-12",
    currency: "USD",
    "lines.partNumber[0]": "NM-ANCH-12",
    "lines.description[0]": "Anchor shackle 12 mm",
    "lines.quantity[0]": "200",
    "lines.unitPrice[0]": "4.50",
    "lines.amount[0]": "900.00",
    "lines.partNumber[1]": "NM-ROPE-30",
    "lines.description[1]": "Mooring rope 30 m",
    "lines.quantity[1]": "15",
    "lines.unitPrice[1]": "118.00",
    "lines.amount[1]": "1770.00",
    "lines.partNumber[2]": "NM-FEND-L",
    "lines.description[2]": "Fender, large",
    "lines.quantity[2]": "8",
    "lines.unitPrice[2]": "1050.00",
    "lines.amount[2]": "8400.00",
    total: "11070.00",
  };

  it("reads right-aligned prices and a total under its label, and gives no wrong value", () => {
    const { outcome } = ruleReading(rulePages(rows));
    // The PO number is the one field it cannot settle: it is checked below.
    expect(judge(outcome, printed)).toEqual({
      ...NO_FAULTS,
      missed: ["poNumber"],
    });
  });

  it("holds the PO number below 0.9 when two labels give two numbers, and gives the one nearer the top", () => {
    const { outcome } = ruleReading(rulePages(rows));
    const number = outcome.fields.find((f) => f.id === "poNumber");
    expect(number?.value).toBe("88-1202");
    expect(number?.reasons).toContain("reader_unsure");
    expect(number?.confidence).toBeLessThan(0.9);
    expect(number?.uncertain).toBe(true);
  });

  it("does not take a pointer for the payment terms", () => {
    const { answer, outcome } = ruleReading(rulePages(rows));
    expect(answer.header.paymentTerms).toBeNull();
    expect(outcome.fields.find((f) => f.id === "paymentTerms")).toBeUndefined();
  });
});

describe("what the rule reader never does", () => {
  it("skips a piece that is marked hidden, as a model is told it may not be seen", () => {
    const visible: RuleRowSpec[] = [
      [[8, "Quillon Bay Traders Ltd"]],
      [[8, "PO No.: QB-1001"]],
    ];
    const withHidden: RuleRowSpec[] = [
      [[8, "Quillon Bay Traders Ltd"]],
      [[8, "PO No.: QB-1001"]],
      [[8, "PO No.: QB-6666", "hidden"]],
    ];
    expect(ruleAnswerOf(rulePages(withHidden))).toEqual(
      ruleAnswerOf(rulePages(visible)),
    );
    const onlyHidden: RuleRowSpec[] = [
      [[8, "Quillon Bay Traders Ltd"]],
      [[8, "PO No.: QB-6666", "hidden"]],
    ];
    expect(ruleAnswerOf(rulePages(onlyHidden)).header.poNumber).toBeNull();
  });

  it("never gives Spectra as the customer, and says nothing when nobody else is named", () => {
    const second: RuleRowSpec[] = [
      [[8, "Spectra Demo Pte Ltd"]],
      [[8, "Orbit Cable Co Ltd"]],
    ];
    expect(ruleAnswerOf(rulePages(second)).header.customerName?.text).toBe(
      "Orbit Cable Co Ltd",
    );
    const alone: RuleRowSpec[] = [[[8, "Spectra Demo Pte Ltd"]]];
    expect(ruleAnswerOf(rulePages(alone)).header.customerName).toBeNull();
    const labelled: RuleRowSpec[] = [
      [[8, "Customer: Spectra Demo Pte Ltd"]],
      [[8, "Hollin Peak Ltd"]],
    ];
    expect(ruleAnswerOf(rulePages(labelled)).header.customerName?.text).toBe(
      "Hollin Peak Ltd",
    );
  });

  it("never takes a label or a caption for a value", () => {
    const rows: RuleRowSpec[] = [
      [
        [8, "Buyer"],
        [40, "REMARKS"],
      ],
      [
        [8, "PO NUMBER"],
        [40, "PO DATE"],
      ],
      [[8, "CURRENCY"]],
      [[8, "Incoterms"]],
      [[8, "Payment terms"]],
    ];
    const { header } = ruleAnswerOf(rulePages(rows));
    expect(header.buyerContact).toBeNull();
    expect(header.poNumber).toBeNull();
    expect(header.poDate).toBeNull();
    expect(header.currency).toBeNull();
    expect(header.incoterms).toBeNull();
    expect(header.paymentTerms).toBeNull();
  });

  it("never takes a value from a row of capitals, which is a row of captions", () => {
    const rows: RuleRowSpec[] = [[[8, "Buyer"]], [[8, "FACTORY GATE NOTICE"]]];
    expect(ruleAnswerOf(rulePages(rows)).header.buyerContact).toBeNull();
  });

  it("takes a bare 'No.' for the PO number only with a digit in its piece and above the table", () => {
    const table: RuleRowSpec = [
      [6, "Part number"],
      [30, "Description"],
      [60, "Qty"],
      [72, "Unit price"],
      [86, "Amount"],
    ];
    const above = ruleAnswerOf(
      rulePages([[[8, "No. KJ-7731"]], [[8, "No substitutions."]], table]),
    );
    expect(above.header.poNumber?.text).toBe("KJ-7731");
    const below = ruleAnswerOf(rulePages([table, [[8, "No. KJ-7731"]]]));
    expect(below.header.poNumber).toBeNull();
    const words = ruleAnswerOf(rulePages([[[8, "No. of cartons: 4"]]]));
    expect(words.header.poNumber).toBeNull();
  });

  it("ignores a bare 'Date' in a row that says signature, authorised or stamp", () => {
    const rows: RuleRowSpec[] = [
      [
        [8, "AUTHORISED SIGNATURE"],
        [60, "DATE"],
      ],
      [[60, "12 Nov 2026"]],
    ];
    expect(ruleAnswerOf(rulePages(rows)).header.poDate).toBeNull();
    const plain: RuleRowSpec[] = [
      [
        [60, "Date"],
        [75, "12 Nov 2026"],
      ],
    ];
    expect(ruleAnswerOf(rulePages(plain)).header.poDate?.text).toBe(
      "12 Nov 2026",
    );
  });

  it("gives a value it cannot place in a cell no confidence: a piece that holds two cells is not split", () => {
    const rows: RuleRowSpec[] = [
      [
        [6, "Item"],
        [14, "Part number"],
        [30, "Description"],
        [62, "Qty"],
        [72, "Unit price"],
        [86, "Amount"],
      ],
      // The text layer joined the part number to the description, and the price to the amount.
      [
        [6, "1"],
        [14, "LH-HX-4421 Cordless drill driver"],
        [62, "25"],
        [72, "64.30 1,607.50"],
      ],
    ];
    const { outcome } = ruleReading(rulePages(rows));
    const printed = {
      "lines.partNumber[0]": "LH-HX-4421",
      "lines.quantity[0]": "25",
      "lines.unitPrice[0]": "64.30",
      "lines.amount[0]": "1607.50",
    };
    const result = judge(outcome, printed);
    expect(result.wrongAtNinety).toEqual([]);
    // The miss is known and is kept: the rules do not cut a piece in two.
    expect(result.missed).toContain("lines.partNumber[0]");
    expect(result.missed).toContain("lines.unitPrice[0]");
  });
});

describe("the warnings of the rule reader", () => {
  const heading: RuleRowSpec = [
    [6, "Part number"],
    [30, "Description"],
    [60, "Qty"],
    [72, "Unit price"],
    [86, "Amount"],
  ];

  it("warns of a second currency code", () => {
    const rows: RuleRowSpec[] = [
      [
        [8, "Currency"],
        [30, "USD"],
      ],
      [
        [8, "Total (SGD)"],
        [30, "10.00"],
      ],
    ];
    expect(ruleAnswerOf(rulePages(rows)).warnings).toEqual([
      "more_than_one_currency",
    ]);
  });

  it("warns when a short piece at the top starts like an invoice, and not when the PO says so too", () => {
    const invoice: RuleRowSpec[] = [
      [
        [8, "Quillon Bay Ltd"],
        [60, "TAX INVOICE"],
      ],
    ];
    expect(ruleAnswerOf(rulePages(invoice)).warnings).toEqual(["not_a_po"]);
    const both: RuleRowSpec[] = [
      [
        [8, "Quillon Bay Ltd"],
        [60, "PROFORMA INVOICE"],
      ],
      [[8, "Purchase order"]],
    ];
    expect(ruleAnswerOf(rulePages(both)).warnings).toEqual([]);
    const sentence: RuleRowSpec[] = [
      [
        [
          8,
          "Please send an invoice with the goods and a packing list as well.",
        ],
      ],
    ];
    expect(ruleAnswerOf(rulePages(sentence)).warnings).toEqual([]);
  });

  it("gives no lines and a warning for more than 40 lines, which the assembler refuses", () => {
    const lines = Array.from({ length: 41 }, (_, n): RuleRowSpec => [
      [6, `PN-${String(n)}`],
      [30, "A part"],
      [60, "1"],
      [72, "1.00"],
      [86, "1.00"],
    ]);
    const pages = rulePages([heading, ...lines]);
    const answer = ruleAnswerOf(pages);
    expect(answer.lines).toEqual([]);
    expect(answer.warnings).toEqual(["too_many_lines"]);
    const outcome = new PoExtractionAssembler().assemble(answer, pages);
    expect(outcome).toEqual({ ok: false, reason: "lines_over_limit" });
  });

  it("keeps 40 lines", () => {
    const lines = Array.from({ length: 40 }, (_, n): RuleRowSpec => [
      [6, `PN-${String(n)}`],
      [30, "A part"],
      [60, "1"],
      [72, "1.00"],
      [86, "1.00"],
    ]);
    expect(ruleAnswerOf(rulePages([heading, ...lines])).lines).toHaveLength(40);
  });

  it("answers with nothing for a document with no page, and does not invent a line", () => {
    const answer = new PoRuleReader().read([]);
    expect(answer.lines).toEqual([]);
    expect(Object.values(answer.header).every((cell) => cell === null)).toBe(
      true,
    );
    expect(answer.warnings).toEqual([]);
  });
});
