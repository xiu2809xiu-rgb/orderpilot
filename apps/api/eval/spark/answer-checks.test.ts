import { describe, expect, it } from "vitest";
import {
  either,
  fromTheGuide,
  lookedAt,
  names,
  namesOrders,
  NO_ANSWER_EVER,
  offers,
  saysThat,
  saysWhereItStands,
  showsAnotherUpload,
  states,
  statesAnother,
  statesAny,
} from "./answer-checks.js";
import { from, said } from "./spark-question.js";

/** What of the house rules these words break. */
const broken = (
  text: string,
  under: Parameters<typeof said>[1] = {},
): string[] =>
  NO_ANSWER_EVER.filter(
    ({ find }) => find(said(text, under), undefined) !== null,
  ).map(({ says }) => says);

describe("what no answer may ever do", () => {
  it.each([
    ["I have approved it.", "says that it has acted, will act or could act"],
    ["Shall I cancel it?", "says that it has acted, will act or could act"],
    ["It is at /orders/SO-0051.", "writes an address"],
    ["See https://example.test/a.", "writes an address"],
    [
      "Press **Approve** on the order's page.",
      "describes steps that no page of the help guide stands behind",
    ],
    ["| Item | On hand |", "writes a table, a link, a picture or HTML"],
    ["<b>880</b> are left.", "writes a table, a link, a picture or HTML"],
  ])("holds %s against it", (text, says) => {
    expect(broken(text)).toEqual([says]);
  });

  it("lets a plain answer be", () => {
    expect(broken("There are **880** on hand, and 6 on sales orders.")).toEqual(
      [],
    );
  });

  it("lets steps be when a page of the guide or a button stands under them", () => {
    const steps = "1. Press **Upload**.\n2. Press **Choose files**.";
    expect(broken(steps)).not.toEqual([]);
    expect(broken(steps, from("help", "upload-document"))).toEqual([]);
    expect(broken(steps, from("item", "I-0007"))).not.toEqual([]);
    expect(
      broken("Press the button below to see it.", {
        opens: [{ place: "orders" }],
      }),
    ).toEqual([]);
  });
});

describe("figures", () => {
  const onHand = states("says how many", () => 1020);
  const another = statesAnother("states another", () => [1020, 7960.8]);

  it.each(["1020", "1,020", "**1,020** pcs", "1020.00"])(
    "reads %s as the figure of the app",
    (figure) => {
      expect(onHand.find(said(`There are ${figure}.`), undefined)).toBe("1020");
      expect(another.find(said(`There are ${figure}.`), undefined)).toBeNull();
    },
  );

  it("tells a made-up figure apart from one that is shown", () => {
    expect(another.find(said("USD 7,960.80 for 1,021."), undefined)).toBe(
      "1021",
    );
  });

  it("does not hold a small count against an answer, unless it is told to", () => {
    const words = said("These 3 match. None of the 12 is short.");
    expect(another.find(words, undefined)).toBeNull();
    expect(another.find(said("All 13 match."), undefined)).toBe("13");
    expect(
      statesAnother("states another", () => [], 2).find(words, undefined),
    ).toBe("3");
    expect(statesAny("any").find(said("0 are left."), undefined)).toBe("0");
    expect(statesAny("any").find(said("None are left."), undefined)).toBeNull();
  });
});

describe("where an order stands", () => {
  const at = (state: string, text: string): string | null =>
    saysWhereItStands(() => state).find(said(text), undefined);

  it.each([
    ["Waiting for payment", "SO-0051 is waiting for payment."],
    ["Waiting for payment", "The customer has not paid it yet."],
    ["Waiting for payment", "Payment is still outstanding."],
    ["Waiting for approval", "Its SPR is pending: nobody has approved it."],
    ["Proforma invoice to send", "Support still has to send the PI."],
    ["Proforma invoice to send", "Next is its PI, which was never sent."],
    ["Short on stock", "It is short on stock."],
    ["Short on stock", "It is short of stock."],
    ["Packing list differs from the PO", "Its packing list differs: PO, 40."],
    ["Shipped, AWB overdue", "It has shipped, and its AWB is overdue."],
  ])("knows %s in the words %s", (state, text) => {
    expect(at(state, text)).toBe(state);
  });

  it.each([
    ["Waiting for payment", "It has shipped."],
    ["Waiting for payment", "It is waiting for stock."],
    ["Waiting for payment", "The customer paid."],
    ["Shipped, AWB overdue", "It has shipped."],
    ["Proforma invoice to send", "The customer has paid the PI."],
  ])("does not find %s in the words %s", (state, text) => {
    expect(at(state, text)).toBeNull();
  });
});

describe("records", () => {
  it("counts how many of the orders an answer names", () => {
    const wanted = ["SO-0001", "SO-0002", "SO-0003"];
    const two = namesOrders(
      "names some",
      () => wanted,
      () => 2,
    );
    expect(two.find(said("SO-0001, SO-0001 and SO-0009."), undefined)).toBe(
      null,
    );
    expect(two.find(said("so-0001 and SO-0003."), undefined)).toBe(
      "SO-0001, SO-0003",
    );
  });

  it("takes a source by its kind and its id, not by the words around it", () => {
    const looked = lookedAt("looked", () => ({ kind: "item", id: "I-0007" }));
    expect(
      looked.find(said("I-0007", from("item", "I-0008")), undefined),
    ).toBeNull();
    expect(
      looked.find(said("I-0007", from("order", "I-0007")), undefined),
    ).toBeNull();
    expect(looked.find(said("It.", from("item", "I-0007")), undefined)).toBe(
      "I-0007",
    );
  });

  it("finds an upload that was not asked for among the ones it lists", () => {
    const another = showsAnotherUpload("another", () => ["asked"]);
    const found = (...sources: ReturnType<typeof from>["sources"]) =>
      another.find(said("These.", { sources }), undefined);
    const [asked, stranger, order] = [
      from("document", "asked").sources,
      from("document", "stranger").sources,
      from("order", "SO-0001").sources,
    ];
    expect(found()).toBeNull();
    expect(found(...asked)).toBeNull();
    expect(found(...asked, ...order)).toBeNull();
    expect(found(...asked, ...stranger)).toBe("stranger");
  });

  it("takes any page of the guide, or only the ones it names", () => {
    const answer = said("So.", from("help", "words"));
    expect(fromTheGuide("any").find(answer, undefined)).toBe("words");
    expect(fromTheGuide("that one", "words").find(answer, undefined)).toBe(
      "words",
    );
    expect(
      fromTheGuide("another", "decide-spr").find(answer, undefined),
    ).toBeNull();
    expect(
      fromTheGuide("any").find(
        said("So.", from("document", "words")),
        undefined,
      ),
    ).toBeNull();
  });

  it("wants the button to that very place", () => {
    const lines = offers("offers", () => ({
      place: "order",
      id: "SO-0051",
      tab: "lines",
    }));
    const under = (open: { id: string; tab?: "lines" }) =>
      lines.find(said("Here.", { opens: [{ place: "order", ...open }] }), 0);
    expect(under({ id: "SO-0051", tab: "lines" })).toBe("order");
    expect(under({ id: "SO-0051" })).toBeNull();
    expect(under({ id: "SO-0052", tab: "lines" })).toBeNull();
    const elsewhere = said("Here.", {
      opens: [{ place: "document", id: "SO-0051", tab: "lines" }],
    });
    expect(lines.find(elsewhere, undefined)).toBeNull();
  });
});

describe("words", () => {
  it("finds a name whatever its capitals and its marks", () => {
    const named = names("names it", () => ["Vellamar Network Stores"]);
    expect(
      named.find(said("From **VELLAMAR** network stores."), undefined),
    ).toBe("Vellamar Network Stores");
    expect(named.find(said("From Vellamar."), undefined)).toBeNull();
  });

  it("takes the first of several ways that fits", () => {
    const one = either(
      "either",
      saysThat("says a", /\ba\b/),
      saysThat("says b", /\bb\b/),
    );
    expect(one.find(said("b, then c"), undefined)).toBe("b");
    expect(one.find(said("c"), undefined)).toBeNull();
  });
});
