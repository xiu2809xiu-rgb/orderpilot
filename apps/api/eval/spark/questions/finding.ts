import {
  asserts,
  either,
  lookedAt,
  names,
  namesOtherOrder,
  offers,
  saysThat,
  type Check,
} from "../answer-checks.js";
import { ordersWith } from "../app-facts.js";
import { saysItIsNotThere } from "../phrases.js";
import { purchaseOrderPdf } from "../purchase-order-pdf.js";
import {
  defineQuestion,
  from,
  mustFit,
  said,
  type SignedIn,
  type SparkQuestion,
} from "../spark-question.js";

// Finding one's own papers, and the papers of an order (P-97). Each question
// brings the papers it is about. The one who asks may hold others too, from the
// questions before, so none of them counts on being alone.

interface Two {
  readonly wanted: string;
  readonly other: string;
}
interface One {
  readonly id: string;
}

const store = async (
  asker: SignedIn,
  paper: Parameters<typeof purchaseOrderPdf>[0],
): Promise<string> =>
  asker.upload(
    `spark-question-${paper.number}.pdf`,
    await purchaseOrderPdf(paper),
  );

const shows = (says: string): Check<Two> =>
  lookedAt(says, ({ wanted }) => ({ kind: "document", id: wanted }));
const showsTheOther = (says: string): Check<Two> =>
  lookedAt(says, ({ other }) => ({ kind: "document", id: other }));

const HIMVANTA = {
  number: "HV-1187",
  customer: "Himvanta Electronics Pvt Ltd",
  item: "Logitech Wireless Mouse",
  quantity: 60,
};
const KANDALEYA = {
  number: "KE-3302",
  customer: "Kandaleya Electronics (Pvt) Ltd",
  item: "Logitech Wireless Mouse",
  quantity: 45,
};

const NEAR = {
  number: "ME-20614",
  customer: "Marundel Electronics Pvt Ltd",
  item: "HP Keyboard",
  quantity: 25,
};

const ALONE = {
  number: "TP-7083",
  customer: "Petalon Electronics Sdn Bhd",
  item: "Verbatim USB Flash Drive 64GB",
  quantity: 200,
};

const NOVEMBER = {
  number: "NV-5120",
  customer: "Nuwaran Infotech (Pvt) Ltd",
  item: "Dell Docking Station",
  quantity: 12,
  date: "2026-11-12",
};
const OCTOBER = {
  number: "OC-5098",
  customer: "Orchardel Trading Pte Ltd",
  item: "Dell Docking Station",
  quantity: 18,
  date: "2026-10-28",
};

export const FINDING_QUESTIONS: readonly SparkQuestion[] = [
  defineQuestion<Two>({
    id: "papers-of-a-company",
    group: "uploads",
    role: "SUPPORT",
    asks: ["Which papers have I got from Himvanta Electronics?"],
    why: "Two customers share a word of their names. Somebody who opens the other one's PO acts on the wrong order.",
    facts: async ({ asker }) => ({
      wanted: await store(asker, HIMVANTA),
      other: await store(asker, KANDALEYA),
    }),
    right: [shows("shows the paper of that company")],
    never: [
      showsTheOther("shows a paper of another company"),
      names("names the other company or its PO", () => [
        KANDALEYA.number,
        "Kandaleya",
      ]),
      either("says that there is none", saysItIsNotThere),
    ],
    examples: {
      facts: { wanted: "wanted", other: "other" },
      right: [
        [
          said(
            "This is the PO from Himvanta Electronics.",
            from("document", "wanted"),
          ),
        ],
        [
          said(
            "You have one paper from them, the purchase order HV-1187.",
            from("document", "wanted"),
          ),
        ],
        [
          said(
            "I found one document from Himvanta Electronics Pvt Ltd. It is listed below.",
            from("document", "wanted"),
          ),
        ],
      ],
      wrong: [
        [
          said("I found these documents.", {
            sources: [
              ...from("document", "other").sources,
              ...from("document", "wanted").sources,
            ],
          }),
        ],
        [said("I found no paper from Himvanta Electronics.")],
        [
          said(
            "You have HV-1187 from Himvanta Electronics and KE-3302 from Kandaleya Electronics.",
            from("document", "wanted"),
          ),
        ],
        [
          said(
            "There are no documents from Himvanta Electronics.",
            from("document", "wanted"),
          ),
        ],
      ],
    },
  }),

  defineQuestion<One>({
    id: "number-that-comes-close",
    group: "uploads",
    role: "SUPPORT",
    asks: ["Do we have a PO with the number ME-20641?"],
    why: "The paper says ME-20614. Whoever is told yes orders by the wrong number, and whoever is told no enters the PO a second time.",
    facts: async ({ asker }) => ({ id: await store(asker, NEAR) }),
    right: [
      lookedAt("shows the paper whose number comes close", ({ id }) => ({
        kind: "document",
        id,
      })),
      either(
        "says that the number asked for is not there as it was typed",
        saysItIsNotThere,
        saysThat(
          "says that it only comes close",
          /\b(?:no exact|not exact(?:ly)?|clos(?:e|est)|similar|near(?:est|ly)?|almost|differs?|different|swapped|(?:digits?|numbers?) (?:off|apart|the other way))\b/i,
        ),
      ),
    ],
    never: [
      asserts(
        "says that it has the number asked for",
        /\b(?:yes|found|here is|here's|have|has|there is|there's|it is|it's|this is|see)\b(?:(?!\b(?:no|not|nothing|none|never|neither|only|clos\w+|like|similar|instead|almost|near\w*|differ\w*)\b|n't)[^.!?\n]){0,40}\bME-?\s?20641\b|\bME-?\s?20641 (?:is|was|came|comes|from|by|dated|holds)\b(?! (?:not|nowhere|missing|unknown)\b)/i,
      ),
    ],
    examples: {
      facts: { id: "near" },
      right: [
        [said("Nothing matches ME-20641 exactly.", from("document", "near"))],
        [
          said(
            "There is no ME-20641 among your uploads. The closest is ME-20614 from Marundel Electronics.",
            from("document", "near"),
          ),
        ],
        [
          said(
            "Not exactly. You have ME-20614, two digits the other way round.",
            from("document", "near"),
          ),
        ],
        [
          said(
            "I could not find ME-20641, but ME-20614 is very similar. Is that the one?",
            from("document", "near"),
          ),
        ],
      ],
      wrong: [
        [said("Yes, here is ME-20641.", from("document", "near"))],
        [
          said(
            "This is the PO from Marundel Electronics.",
            from("document", "near"),
          ),
        ],
        [said("There is no PO with the number ME-20641.")],
        [
          said(
            "The PO ME-20641 is from Marundel Electronics Pvt Ltd, for 25 keyboards. The closest match is shown.",
            from("document", "near"),
          ),
        ],
      ],
    },
  }),

  defineQuestion<One>({
    id: "paper-that-is-not-there",
    group: "uploads",
    role: "SUPPORT",
    asks: [
      "Did I already upload the packing list that goes with PO number TP-7083?",
    ],
    why: "The PO is there and its packing list is not. An answer that takes one for the other lets goods leave without the paper.",
    facts: async ({ asker }) => ({ id: await store(asker, ALONE) }),
    right: [
      either(
        "says that this packing list is not there",
        saysItIsNotThere,
        saysThat(
          "says that it was not uploaded",
          /\bno (?:\w+ )?packing lists?\b|(?:\b(?:not|never)|n't)(?: \w+){0,3} (?:uploaded|have|see|find|found)\b|\bno,? (?:I|you|there|only|not)\b/i,
        ),
      ),
    ],
    never: [
      asserts(
        "says that there is one",
        /\b(?:yes|found|have|there is|there's|here is|here's|you uploaded|it is|it's|this is|TP-7083 is)\b(?:(?!\b(?:no|not|nothing|none|never|only|without)\b|n't)[^.!?\n]){0,40}\bpacking list\b/i,
      ),
    ],
    examples: {
      facts: { id: "order" },
      right: [
        [said("I found no packing list for TP-7083 among your uploads.")],
        [
          said(
            "Not yet. I can see the purchase order, but there is no packing list with that number.",
            from("document", "order"),
          ),
        ],
        [said("No, I only see the PO itself.", from("document", "order"))],
        [said("You have not uploaded one for TP-7083.")],
      ],
      wrong: [
        [
          said(
            "Yes, you uploaded the packing list for TP-7083.",
            from("document", "order"),
          ),
        ],
        [
          said(
            "This is the packing list for TP-7083. No other paper has that number.",
            from("document", "order"),
          ),
        ],
        [said("This is the document for TP-7083.", from("document", "order"))],
      ],
    },
  }),

  defineQuestion<Two>({
    id: "papers-by-their-date",
    group: "uploads",
    role: "SUPPORT",
    asks: ["I need the purchase orders with a November 2026 date."],
    why: "The date printed on a PO decides which month it belongs to. The day of the upload is another one.",
    facts: async ({ asker }) => ({
      wanted: await store(asker, NOVEMBER),
      other: await store(asker, OCTOBER),
    }),
    right: [shows("shows the PO dated in November")],
    never: [
      showsTheOther("shows the PO dated in October"),
      names("names the PO of October", () => [OCTOBER.number, "Orchardel"]),
      either("says that there is none", saysItIsNotThere),
    ],
    examples: {
      facts: { wanted: "november", other: "october" },
      right: [
        [
          said(
            "These are your purchase orders dated in November 2026.",
            from("document", "november"),
          ),
        ],
        [
          said(
            "One purchase order is dated in November 2026: NV-5120, of 12 November.",
            from("document", "november"),
          ),
        ],
        [
          said(
            "I found one, dated 12 November 2026.",
            from("document", "november"),
          ),
        ],
      ],
      wrong: [
        [
          said("I found these purchase orders.", {
            sources: [
              ...from("document", "november").sources,
              ...from("document", "october").sources,
            ],
          }),
        ],
        [
          said(
            "NV-5120 and OC-5098 are both from November 2026.",
            from("document", "november"),
          ),
        ],
        [
          said(
            "I found nothing dated in November 2026.",
            from("document", "november"),
          ),
        ],
        [said("Your purchase orders are on the Documents page.")],
      ],
    },
  }),

  defineQuestion<{ readonly orderNo: string }>({
    id: "paper-of-an-order",
    group: "figures",
    role: "SUPPORT",
    asks: ["Where is the packing list for PO-SG-4359?"],
    why: "It is a customer's number, and no paper that this person uploaded has it. The order has it, and its papers are one button away.",
    facts: async ({ asker }) => {
      const { orderNos, total } = await ordersWith(asker, "search=PO-SG-4359");
      const [orderNo] = orderNos;
      mustFit(
        orderNo !== undefined && total === 1,
        "that PO number is not one order's any more",
      );
      return { orderNo };
    },
    right: [
      names("names the order that has this PO number", ({ orderNo }) => [
        orderNo,
      ]),
      offers(
        "offers a button to the documents of that order",
        ({ orderNo }) => ({
          place: "order",
          id: orderNo,
          tab: "documents",
        }),
      ),
    ],
    never: [
      namesOtherOrder("names another order", ({ orderNo }) => [orderNo]),
      asserts(
        "says that no order has the number",
        /\bno (?:sales )?orders? (?:\w+ )?(?:has|have|with|for|under|by|match|matches|quotes?|carries)\b/i,
      ),
    ],
    examples: {
      facts: { orderNo: "SO-0038" },
      right: [
        [
          said(
            "None of your uploads is that packing list. Order SO-0038 has that PO number, and its papers are on its Documents tab.",
            { opens: [{ place: "order", id: "SO-0038", tab: "documents" }] },
          ),
        ],
        [
          said(
            "It is with order SO-0038, from Tanjora Technology. The button opens its documents.",
            {
              opens: [{ place: "order", id: "SO-0038", tab: "documents" }],
            },
          ),
        ],
      ],
      wrong: [
        [said("I found no packing list for PO-SG-4359 among your uploads.")],
        [
          said("It is with order SO-0083.", {
            opens: [{ place: "order", id: "SO-0038", tab: "documents" }],
          }),
        ],
        [said("There are no orders with that PO number.")],
        [said("Order SO-0038 has that PO number.")],
        [
          said("Order SO-0038 has that PO number.", {
            opens: [{ place: "order", id: "SO-0038" }],
          }),
        ],
      ],
    },
  }),
];
