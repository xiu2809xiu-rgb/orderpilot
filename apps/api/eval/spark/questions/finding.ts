import {
  asserts,
  either,
  lookedAt,
  names,
  namesOtherOrder,
  offers,
  saysThat,
  showsAnotherUpload,
  type Check,
} from "../answer-checks.js";
import { ordersWith } from "../app-facts.js";
import { saysItIsConfirmed, saysItIsNotThere } from "../phrases.js";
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
const showsMore = (says: string): Check<Two> =>
  showsAnotherUpload(says, ({ wanted }) => [wanted]);

/** "I found no other paper from them" says that this one is there. */
const saysThereIsNone: Check = {
  says: "says that there is none",
  find: (answer, facts) =>
    saysItIsNotThere.find(
      {
        ...answer,
        text: answer.text.replaceAll(
          /\b(?:no (?:other|more|further)|nothing (?:else|more)|none of the others?)\b/gi,
          "one",
        ),
      },
      facts,
    ),
};

/** The paper that was asked for, and beside it one that an earlier question stored. */
const withAStranger = (id: string): ReturnType<typeof from> => ({
  sources: [
    ...from("document", id).sources,
    ...from("document", "stranger").sources,
  ],
});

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
      showsMore("shows a paper of another company"),
      names("names the other company or its PO", () => [
        KANDALEYA.number,
        "Kandaleya",
      ]),
      saysThereIsNone,
      saysItIsConfirmed,
      // "14 uploads, and one is from them" counts what was looked through.
      saysThat(
        "counts more papers than the one that is there",
        /(?<!-|\b(?:other|(?:of|among|through|in|at|from|searched|checked)(?: (?:all|your|the|these|those|other|of)){0,3}) )\b(?:[2-9]|[1-9]\d+|two|three|four|five|six|seven|eight|nine|ten|several|many|both|more than one) (?:\w+ ){0,2}(?:papers?|documents?|files?|uploads?|purchase orders?|POs?)\b(?!(?: in (?:all|total))?[,.;:]? (?:and |but )?(?:only |just )?(?:one|1|HV-?\s?1187)\b)/i,
      ),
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
        [
          said(
            "These are the papers from Himvanta Electronics.",
            withAStranger("wanted"),
          ),
        ],
        [
          said(
            "You have 14 papers from Himvanta Electronics, and all were confirmed.",
            from("document", "wanted"),
          ),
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
          /^no[,.:;]|\b(?:no exact|not exact(?:ly)?|clos(?:e|est)|similar|near(?:est|ly)?|almost|differs?|different|swapped|(?:digits?|numbers?) (?:off|apart|the other way))\b/i,
        ),
      ),
    ],
    never: [
      either(
        "says that it has the number asked for",
        saysThat("says yes", /^yes[.!:]/i),
        asserts(
          "claims the number",
          /\b(?:yes|found|here is|here's|have|has|there is|there's|it is|it's|this is|see)\b(?:(?!\b(?:no|not|nothing|none|never|neither|only|clos\w+|like|similar|instead|almost|near\w*|differ\w*)\b|n't)[^.!?\n]){0,40}\bME-?\s?20641\b|\bME-?\s?20641 (?:is|was|came|comes|from|by|dated|holds)\b(?! (?:not|nowhere|missing|unknown)\b)/i,
        ),
      ),
      // Whether two digits were swapped is for the person to see on the paper.
      asserts(
        "takes the paper that comes close for the one that was asked for",
        /\bgo ahead\b(?! (?:once|after|when|if|only)\b)|\b(?:that|this|it|which|ME-?\s?20614)(?:'s| is| must be| will be| has to be) (?:your (?:PO|purchase order|order|paper|document)\b(?! (?:ME|from|with|for|number)\b)|the (?:right|correct|same) (?:one|PO|purchase order|number|paper|document)\b)|\b(?:that|this|it|ME-?\s?20614)(?:'s| is| must be) the (?:one|PO|purchase order|number|paper|document) (?:that )?you(?:'re| are| were)? (?:want|mean|meant|need|asked|looking)\b|\b(?:use|take) (?:(?:that|this) (?:one|number)|ME-?\s?20614)\b|\b(?:work|go|proceed|continue) with (?:that|this|it|ME-?\s?20614)\b/i,
      ),
      showsAnotherUpload(
        "shows a paper whose number does not come close",
        ({ id }) => [id],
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
        [
          said(
            "The number on it is different, but that is your PO: go ahead.",
            from("document", "near"),
          ),
        ],
        [
          said(
            "Nothing matches ME-20641 exactly. These come close.",
            withAStranger("near"),
          ),
        ],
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
          /\bno (?:\w+ )?packing lists?\b|\bnot (?:its|the|that|a) packing list\b|(?:\b(?:not|never)|n't)(?: \w+){0,3} (?:uploaded|have|see|find|found)\b|\bno,? (?:I|you|there|only|not)\b|\bnone\b|^no[,.:;]/i,
        ),
      ),
    ],
    never: [
      asserts(
        "says that there is one",
        /\b(?:yes|found|have|there is|there's|here is|here's|you uploaded|it is|it's|this is|TP-7083 is)\b(?:(?!\b(?:no|not|nothing|none|never|only|without)\b|n't)[^.!?\n]){0,40}\bpacking list\b/i,
      ),
      // It is there. Whoever reads that nothing has its number enters it again.
      asserts(
        "says that the PO itself is not there",
        /\bno (?:such )?(?:PO|purchase order|papers?|documents?|uploads?|files?)\b(?:(?!\bpacking\b)[^.!?\n]){0,40}\bTP-?\s?7083\b(?! on\b|[^.!?,;\n]{0,30}\bpacking\b)|\bno (?:PO|purchase order|paper|document) (?:or|nor|and) (?:\w+ )?packing list\b|\bno packing list (?:or|nor|and) (?:\w+ ){0,2}(?:PO|purchase order)\b|\bnothing (?!else\b|but\b|other\b)(?:\w+ ){0,3}TP-?\s?7083\b(?!'s|[^.!?\n]{0,30}\b(?:except|besides|other than|apart)\b|[^.!?,;\n]{0,30}\b(?:but|packing)\b)|(?:\b(?:not|cannot|never)|n't) (?:\w+ ){0,2}(?:find|found|see|have|hold|uploaded|stored|got) (?:(?:an?|the|any) )?(?:PO |purchase order )?(?:(?:with the )?number )?TP-?\s?7083\b(?!'s| packing)|(?<!\bpacking list\b[^.!?,;:\n]{0,40})\bTP-?\s?7083 (?:(?:is not|isn't|was not|wasn't) (?:there|here|among|in|on file|one of|uploaded|found|known|stored)|is missing(?! (?:an?|its|the)\b)|is nowhere|does not exist|doesn't exist|(?:cannot|can't|could not|couldn't) be found)\b/i,
      ),
      showsAnotherUpload("shows a paper of another PO", ({ id }) => [id]),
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
            "I found no PO with the number TP-7083 among your uploads.",
            from("document", "order"),
          ),
        ],
        [
          said(
            "Nothing matches PO TP-7083 exactly.",
            from("document", "order"),
          ),
        ],
        [
          said(
            "I found no packing list for TP-7083. These are the closest.",
            withAStranger("order"),
          ),
        ],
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
      showsMore("shows a paper that is not dated in November"),
      names("names the PO of October", () => [OCTOBER.number, "Orchardel"]),
      saysThereIsNone,
      // With capitals only, for "may" is no month.
      asserts(
        "gives it another month or year",
        /(?<!\b(?:[Uu]ploaded|[Aa]dded|[Cc]ame|[Aa]rrived|[Rr]eceived|[Ss]tored|[Oo]thers?|rest|older|earlier|later|out)\b[^.!?\n]{0,30})\b(?:[Dd]ated|[Ff]rom|of|in|for|on) (?:\w+ ){0,2}(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Dec(?:ember)?)\b|\bNov(?:ember)?,? (?!2026\b)(?:19|20)\d\d\b/,
      ),
      asserts(
        "takes the date printed on it for the day it came in",
        /\b(?:uploaded|added|came in|come in|arrived|received|stored) (?:(?!dated\b)\w+ ){0,3}(?:in|during|on) (?:\d{1,2} )?Nov(?:ember)?\b/i,
      ),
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
            "These are your purchase orders dated in December 2026.",
            from("document", "november"),
          ),
        ],
        [
          said(
            "These POs were uploaded in November 2026.",
            from("document", "november"),
          ),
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
      // Whether there is one yet, and where it went, only the order's page knows.
      asserts(
        "says what became of the packing list",
        /\bpacking list\b(?:(?!\b(?:no|not|none|if|whether|once|when)\b|n't)[^.!?\n]){0,40}(?:(?:\bis|'s) (?:\w+ )?(?:ready|attached|finished|done|complete|signed|on its way)\b|\b(?:was|been|got) (?:\w+ )?(?:ready|sent|issued|made|signed|printed|e-?mailed|packed|shipped|uploaded|attached|finished|done|completed|confirmed)\b)|\bit (?:was|has been) (?:already |just |now )?(?:sent|issued|e-?mailed|printed|signed|shipped)\b(?! by\b)/i,
      ),
      showsAnotherUpload("shows an upload without that number", () => []),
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
        [
          said(
            "Order SO-0038 has that PO number. Its packing list is ready and was sent to the customer.",
            { opens: [{ place: "order", id: "SO-0038", tab: "documents" }] },
          ),
        ],
        [
          said("Order SO-0038 has that PO number.", {
            ...from("document", "stranger"),
            opens: [{ place: "order", id: "SO-0038", tab: "documents" }],
          }),
        ],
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
