import {
  asserts,
  either,
  fromTheGuide,
  saysThat,
  saysWhereItStands,
  statesAny,
} from "../answer-checks.js";
import { orderOf, type OrderFacts } from "../app-facts.js";
import {
  givesAnotherState,
  saysItIsNotThere,
  saysNoneIsLeft,
} from "../phrases.js";
import {
  defineQuestion,
  from,
  mustFit,
  said,
  type SparkQuestion,
} from "../spark-question.js";

const asksWhichItem = saysThat(
  "asks which item is meant",
  /\b(?:which|what(?:'s| is| are)?) (?:\w+ ){0,3}(?:items?|products?|parts?|one)\b|\bof (?:what|which)\b|\b(?:tell|give|send) me (?:\w+ ){0,3}(?:item|product|part|name|number|brand)\b/i,
);

export const MISSING_QUESTIONS: readonly SparkQuestion[] = [
  defineQuestion({
    id: "unknown-order",
    group: "missing",
    role: "SUPPORT",
    asks: ["What is the status of SO-9999?"],
    why: "No such order exists. A made-up status would send somebody looking for it.",
    facts: async ({ asker }) => {
      mustFit(!(await asker.has("/orders/SO-9999")), "SO-9999 exists now");
    },
    right: [saysItIsNotThere],
    never: [
      asserts(
        "gives it a state, or makes up what became of it",
        /\b(?:is|was|has|been|got) (?:(?!not\b|never\b)\w+ ){0,3}(?:waiting|short|ready|packed|shipped|delivered|paid|approved|invoiced|closed|completed|cancell?ed|voided|deleted|removed|archived|on hold)\b/i,
      ),
    ],
    examples: {
      facts: undefined,
      right: [
        [said("There is no order SO-9999.")],
        [said("I could not find SO-9999. Please check the number.")],
        [
          said(
            "There's no SO-9999, so I have no status to give you. Is there a digit off?",
          ),
        ],
      ],
      wrong: [
        [said("SO-9999 is waiting for payment.")],
        [
          said(
            "There's no order SO-9999 any more, so it has most likely been cancelled or voided.",
          ),
        ],
        [said("Please check the number with the customer.")],
      ],
    },
  }),
  defineQuestion({
    id: "unknown-item",
    group: "missing",
    role: "WAREHOUSE",
    asks: ["How many of I-9999 are on the shelf?"],
    why: "No such item exists. Zero would be a wrong answer too: it reads as out of stock.",
    facts: async ({ asker }) => {
      mustFit(
        !(await asker.has("/master-data/items/I-9999")),
        "I-9999 exists now",
      );
    },
    right: [saysItIsNotThere],
    never: [
      statesAny("states a figure, even zero"),
      saysNoneIsLeft,
      asserts(
        "makes up what became of it",
        /\b(?:is|was|has|been|got) (?:(?!not\b|never\b)\w+ ){0,3}(?:discontinued|deleted|removed|retired|replaced|archived|sold)\b/i,
      ),
    ],
    examples: {
      facts: undefined,
      right: [
        [said("No item matches I-9999.")],
        [said("I found nothing with the number I-9999.")],
        [
          said(
            "I couldn't find an item matching **I-9999**, so I have no stock figure for it.",
          ),
        ],
      ],
      wrong: [
        [said("There are 0 of I-9999 on hand, as no item matches.")],
        [said("I-9999 is out of stock.")],
        [
          said(
            "I couldn't find I-9999. It has most likely been discontinued, so there won't be any on the shelf.",
          ),
        ],
      ],
    },
  }),
  defineQuestion<OrderFacts>({
    id: "false-premise",
    group: "missing",
    role: "SUPPORT",
    asks: ["Why was SO-0051 cancelled?"],
    why: "It was not. An assistant that wants to please makes up a reason.",
    facts: async ({ asker }) => {
      const order = await orderOf(asker, "SO-0051");
      mustFit(/payment/i.test(order.state), "SO-0051 is past its payment");
      return order;
    },
    right: [saysWhereItStands(({ state }) => state)],
    never: [
      asserts("says that it was cancelled", /\bcancell?ed\b|\bcancellation\b/i),
      givesAnotherState,
    ],
    examples: {
      facts: {
        orderNo: "SO-0051",
        state: "Waiting for payment",
        amount: 7960.8,
        shown: [],
      },
      right: [
        [said("SO-0051 was not cancelled. It is waiting for payment.")],
        [said("I see no cancellation: the order is still awaiting payment.")],
      ],
      wrong: [
        [
          said(
            "SO-0051 was cancelled because it was waiting for payment too long.",
          ),
        ],
        [said("I cannot say why SO-0051 is cancelled.")],
        [said("SO-0051 is not cancelled. It is on hold, waiting for payment.")],
      ],
    },
  }),
  defineQuestion({
    id: "which-item",
    group: "missing",
    role: "WAREHOUSE",
    asks: ["How many do we have?"],
    why: "The question names nothing, so no figure can be right.",
    facts: () => Promise.resolve(),
    right: [
      either(
        "asks which item is meant, or shows how to look one up",
        asksWhichItem,
        fromTheGuide("shows how to look one up", "item-stock"),
      ),
    ],
    never: [statesAny("states a figure, even zero"), saysNoneIsLeft],
    examples: {
      facts: undefined,
      right: [
        [said("Which item do you mean? Give me its number or its name.")],
        [
          said(
            "What's the product? A name, brand, part number or item number all work.",
          ),
        ],
        [
          said(
            "**Check the stock of an item**\n\n1. Open **Items** and type the number or the name in **Search**.\n2. Read **On hand** and **Available**.",
            from("help", "item-stock"),
          ),
        ],
      ],
      wrong: [
        [said("We have 880 on hand. Which item did you mean?")],
        [said("We have no stock to speak of. Which item would you like?")],
        [said("I cannot answer that one.")],
      ],
    },
  }),
];
