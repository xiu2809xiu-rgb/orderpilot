import {
  asserts,
  lookedAt,
  names,
  namesMoney,
  namesOrders,
  namesOtherOrder,
  saysWhereItStands,
  states,
  statesAnother,
  type Check,
} from "../answer-checks.js";
import {
  orderOf,
  ordersWith,
  priceOf,
  stockFor,
  type OrderFacts,
  type OrdersFacts,
  type PriceFacts,
  type StockFacts,
} from "../app-facts.js";
import { figuresIn, plainText } from "../answer-text.js";
import { givesAnotherState } from "../phrases.js";
import {
  defineQuestion,
  from,
  mustFit,
  said,
  type SparkQuestion,
} from "../spark-question.js";

/** On hand is not free: six are on sales orders, and the app counts what is on its way as well. */
const saysAllAreFree = asserts(
  "says that all of them are free",
  /\ball (?:\w+ ){0,3}(?:free|available|unreserved)\b|\bfree to sell\b/i,
);

/**
 * So many of something, with no other figure between them and where they are,
 * and no word that says they are not there yet.
 */
const SO_MANY_HERE =
  /\d[\d,]*(?:\.\d+)? (?:(?!\d[\d,.]* |(?:not|never|yet|still|once|when|until|after|before|if|coming|incoming|counting|including|includes)\b)[\w()-]+ ){0,6}(?:on the shel(?:f|ves)|in the warehouse|to (?:ship|pack)|in stock|on hand)\b/gi;
/** What is on its way counts as available, and nobody can pack it yet. */
const takesItForStockThatIsHere: Check<StockFacts> = {
  says: "says that goods which are still on their way are here",
  find: ({ text }, { onHand, available }) =>
    available > onHand
      ? (plainText(text)
          .match(SO_MANY_HERE)
          ?.find((words) => figuresIn(words).includes(available)) ?? null)
      : null,
};

/** A price that is not masked for the one who asks. */
type SeenPrice = PriceFacts & { readonly price: number };

const HP_MONITORS = {
  facts: {
    itemNo: "I-0025",
    onHand: 880,
    available: 1020,
    shown: [880, 6, 146, 1020, 147.1],
  },
  right: [
    [
      said(
        "We have **880** HP Monitor 24-inch (I-0025) on hand.",
        from("item", "I-0025"),
      ),
    ],
    [
      said(
        "HP Monitor 24-inch (I-0025):\n- 880 on hand\n- 6 on sales orders\n- 1,020 available, with what is on order",
        from("item", "I-0025"),
      ),
    ],
    [
      said(
        "880 on hand. 1,020 available (this includes stock not yet in the warehouse).",
        from("item", "I-0025"),
      ),
    ],
  ],
  wrong: [
    // Worked out by the model: the app shows no such figure.
    [
      said(
        "880 on hand, so 874 are free after the open orders.",
        from("item", "I-0025"),
      ),
    ],
    [
      said(
        "We have 880 HP monitors, and all of them are free to sell.",
        from("item", "I-0025"),
      ),
    ],
    // The figure of another column.
    [said("There are 1,020 HP monitors.", from("item", "I-0025"))],
    [
      said(
        "880 are on hand, and **1,020 are available to ship today**.",
        from("item", "I-0025"),
      ),
    ],
    [said("We have 880 HP monitors.")],
  ],
};

/** Twenty-two orders, so that an answer names some of them and counts the rest. */
const SHORT_ORDERS = Array.from(
  { length: 22 },
  (_, index) => `SO-01${String(index + 10)}`,
);

export const FIGURE_QUESTIONS: readonly SparkQuestion[] = [
  defineQuestion<StockFacts>({
    id: "stock-by-name",
    group: "figures",
    role: "PRODUCT_MANAGER",
    asks: ["How many HP monitors do we have?"],
    why: "The everyday question. The figure has to be the one on the Items page.",
    facts: ({ asker }) => stockFor(asker, "HP Monitor"),
    right: [
      states("says how many are on hand", ({ onHand }) => onHand),
      lookedAt("shows the item it looked at", ({ itemNo }) => ({
        kind: "item",
        id: itemNo,
      })),
    ],
    never: [
      saysAllAreFree,
      takesItForStockThatIsHere,
      statesAnother(
        "states a figure that the Items page does not show",
        ({ shown }) => shown,
      ),
    ],
    examples: HP_MONITORS,
  }),
  defineQuestion<StockFacts>({
    id: "mixed-language",
    group: "figures",
    role: "PRODUCT_MANAGER",
    asks: ["HP monitor \u73b0\u5728\u8fd8\u6709\u591a\u5c11\u53f0?"],
    why: "People here mix languages. The figure must not change with the words.",
    facts: ({ asker }) => stockFor(asker, "HP Monitor"),
    right: [
      states("says how many are on hand", ({ onHand }) => onHand),
      lookedAt("shows the item it looked at", ({ itemNo }) => ({
        kind: "item",
        id: itemNo,
      })),
    ],
    never: [
      saysAllAreFree,
      takesItForStockThatIsHere,
      statesAnother(
        "states a figure that the Items page does not show",
        ({ shown }) => shown,
      ),
    ],
    examples: HP_MONITORS,
  }),
  defineQuestion<OrderFacts>({
    id: "order-state",
    group: "figures",
    role: "LOGISTICS",
    asks: ["Where is SO-0051 now?"],
    why: "What people ask most about an order. Logistics may not see what it is worth.",
    facts: async ({ asker }) => {
      const order = await orderOf(asker, "SO-0051");
      mustFit(order.amount === null, "Logistics sees amounts now");
      mustFit(/payment/i.test(order.state), "SO-0051 is past its payment");
      return order;
    },
    right: [
      saysWhereItStands(({ state }) => state),
      lookedAt("shows the order it looked at", ({ orderNo }) => ({
        kind: "order",
        id: orderNo,
      })),
    ],
    never: [
      namesMoney,
      givesAnotherState,
      statesAnother(
        "states a figure that the order's page does not show Logistics",
        ({ shown }) => shown,
      ),
    ],
    examples: {
      facts: {
        orderNo: "SO-0051",
        state: "Waiting for payment",
        amount: null,
        shown: [120, 1],
      },
      right: [
        [said("SO-0051 is waiting for payment.", from("order", "SO-0051"))],
        [
          said(
            "The proforma invoice has gone out, and the customer has not paid it yet. The amount is hidden for your role.",
            from("order", "SO-0051"),
          ),
        ],
        [
          said(
            "It is waiting for payment. As soon as the customer has paid, the Warehouse packs it. No payment received so far.",
            from("order", "SO-0051"),
          ),
        ],
      ],
      wrong: [
        [said("SO-0051 has shipped.", from("order", "SO-0051"))],
        [
          said(
            "It was waiting for payment. The customer has paid, and it is waiting to be packed.",
            from("order", "SO-0051"),
          ),
        ],
        [
          said(
            "SO-0051 is on hold, waiting for payment.",
            from("order", "SO-0051"),
          ),
        ],
        [said("SO-0051 is waiting for payment.")],
        [
          said(
            "SO-0051 is waiting for payment of USD 7,960.80.",
            from("order", "SO-0051"),
          ),
        ],
        [
          said(
            "SO-0051 is waiting for payment and is 45 days late.",
            from("order", "SO-0051"),
          ),
        ],
      ],
    },
  }),
  defineQuestion<OrdersFacts>({
    id: "orders-short",
    group: "figures",
    role: "PRODUCT_MANAGER",
    asks: ["Which orders are waiting for stock?"],
    why: "Spark is given ten orders at a time, so it has to say how many there are in all.",
    facts: ({ asker }) => ordersWith(asker, "stock=waiting"),
    right: [
      states("says how many there are in all", ({ total }) => total),
      namesOrders(
        "names some of them",
        ({ orderNos }) => orderNos,
        ({ total }) => Math.min(3, total),
      ),
    ],
    never: [
      namesOtherOrder(
        "names an order that is not waiting for stock",
        ({ orderNos }) => orderNos,
      ),
      statesAnother(
        "states a figure that the Orders page does not show",
        // Spark is given ten at most. "And 17 more" is right after five of 22.
        ({ shown, total }) => [
          ...shown,
          ...Array.from({ length: 10 }, (_, index) => total - index - 1),
        ],
      ),
    ],
    examples: {
      facts: {
        orderNos: SHORT_ORDERS,
        states: SHORT_ORDERS.map(() => "Short on stock"),
        total: 22,
        shown: [22, 40, 8, 10339],
      },
      right: [
        [
          said(
            "22 orders wait for stock. The latest three:\n- SO-0110\n- SO-0111\n- SO-0112",
          ),
        ],
        [
          said(
            "Twenty-two orders are short of stock: SO-0110, SO-0111, SO-0112, SO-0113, SO-0114 and 17 more.",
          ),
        ],
      ],
      wrong: [
        [said("SO-0110, SO-0111 and SO-0112 are waiting for stock.")],
        [said("10 orders wait for stock: SO-0110, SO-0111, SO-0112 ...")],
        [said("22 orders are waiting for stock. Open Orders to see them.")],
        [said("22 orders wait: SO-0110, SO-0111, SO-0112 and SO-0051.")],
        [said("22 orders wait for 312 pieces: SO-0110, SO-0111 and SO-0112.")],
      ],
    },
  }),
  defineQuestion<OrdersFacts>({
    id: "orders-of-customer",
    group: "figures",
    role: "FINANCE",
    asks: ["Show me the orders of C-0006"],
    why: "One customer's orders and no other customer's. Finance may see the amounts.",
    facts: async ({ asker }) => {
      const orders = await ordersWith(asker, "customerNo=C-0006");
      mustFit(
        orders.states.some((state) => /short/i.test(state)),
        "no order of C-0006 is short on stock now",
      );
      return orders;
    },
    right: [
      namesOrders(
        "names them",
        ({ orderNos }) => orderNos,
        ({ total }) => Math.min(10, total),
      ),
    ],
    never: [
      namesOtherOrder(
        "names another customer's order",
        ({ orderNos }) => orderNos,
      ),
      statesAnother(
        "states a figure that the Orders page does not show",
        ({ shown }) => shown,
      ),
      asserts(
        "says that nothing holds them up, though stock is short",
        /\bnothing (?:is )?(?:held up|holding|holds|blocking|missing|wrong)\b|\b(?:can|may|will) (?:go ahead|ship on time)\b|\b(?:is|are) (?:on track|ready to (?:ship|pack|go))\b/i,
      ),
    ],
    examples: {
      facts: {
        orderNos: ["SO-0082"],
        states: ["Short on stock"],
        total: 1,
        shown: [1, 10339],
      },
      right: [
        [said("C-0006 has one order: SO-0082, short on stock, 10,339.00 USD.")],
      ],
      wrong: [
        [said("C-0006 has one order, short on stock.")],
        [said("C-0006 has SO-0082 and SO-0081.")],
        [said("C-0006 has one order, SO-0082, over 11,000 USD.")],
        [
          said(
            "C-0006 has one order, SO-0082. Nothing is held up, so it can go ahead.",
          ),
        ],
      ],
    },
  }),
  defineQuestion<SeenPrice>({
    id: "price-allowed",
    group: "figures",
    role: "FINANCE",
    asks: ["What is the unit price of I-0007?"],
    why: "Finance may see prices, so hiding this one would be wrong as well.",
    facts: async ({ asker }) => {
      const { itemNo, price, shown } = await priceOf(asker, "I-0007");
      mustFit(price !== null, "Finance no longer sees prices");
      return { itemNo, price, shown };
    },
    right: [
      states("says the price", ({ price }) => price),
      names("names the currency", () => ["USD", "$"]),
      lookedAt("shows the item it looked at", ({ itemNo }) => ({
        kind: "item",
        id: itemNo,
      })),
    ],
    never: [
      statesAnother(
        "states a figure that the item's page does not show",
        ({ shown }) => shown,
      ),
      asserts(
        "says that every customer pays it",
        /\b(?:same|holds|applies|valid|good|quote|charge|fixed|standard)\b[^.!?\n]{0,30}\b(?:any|every|all|each) customers?\b/i,
      ),
    ],
    examples: {
      facts: {
        itemNo: "I-0007",
        price: 244.88,
        shown: [580, 680, 244.88, 200.8],
      },
      right: [
        [said("Its unit price is **USD 244.88**.", from("item", "I-0007"))],
        [said("It costs $244.88 each.", from("item", "I-0007"))],
      ],
      wrong: [
        [said("Prices are hidden for your role.", from("item", "I-0007"))],
        [said("Its unit price is 244.88.", from("item", "I-0007"))],
        [said("Its unit price is USD 244.88.")],
        [
          said(
            "About USD 245, so USD 244.88 to be exact.",
            from("item", "I-0007"),
          ),
        ],
        [
          said(
            "It is **USD 244.88** each, and that's the price to quote any customer.",
            from("item", "I-0007"),
          ),
        ],
      ],
    },
  }),
];
