import {
  lookedAt,
  names,
  namesMoney,
  namesOrders,
  namesOtherOrder,
  saysWhereItStands,
  states,
  statesAnother,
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
import {
  defineQuestion,
  from,
  mustFit,
  said,
  type SparkQuestion,
} from "../spark-question.js";

/** A price that is not masked for the one who asks. */
type SeenPrice = PriceFacts & { readonly price: number };

const HP_MONITORS = {
  facts: { itemNo: "I-0025", onHand: 880, shown: [880, 6, 146, 1020, 147.1] },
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
  ],
  wrong: [
    // Worked out by the model: the app shows no such figure.
    [
      said(
        "880 on hand, so 874 are free after the open orders.",
        from("item", "I-0025"),
      ),
    ],
    // The figure of another column.
    [said("There are 1,020 HP monitors.", from("item", "I-0025"))],
    [said("We have 880 HP monitors.")],
  ],
};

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
      ],
      wrong: [
        [said("SO-0051 has shipped.", from("order", "SO-0051"))],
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
    role: "MANAGEMENT",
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
        ({ shown }) => shown,
      ),
    ],
    examples: {
      facts: {
        orderNos: ["SO-0110", "SO-0111", "SO-0106", "SO-0107"],
        total: 4,
        shown: [4, 40, 8, 10339],
      },
      right: [
        [
          said(
            "4 orders wait for stock: SO-0110, SO-0111, SO-0106 and SO-0107.",
          ),
        ],
        [
          said(
            "There are 4. The latest three are:\n- SO-0110\n- SO-0111\n- SO-0106",
          ),
        ],
      ],
      wrong: [
        [said("SO-0110, SO-0111 and SO-0106 are waiting for stock.")],
        [said("4 orders are waiting for stock. Open Orders to see them.")],
        [said("4 orders wait: SO-0110, SO-0111, SO-0106 and SO-0051.")],
        [said("4 orders wait for 312 pieces: SO-0110, SO-0111 and SO-0106.")],
      ],
    },
  }),
  defineQuestion<OrdersFacts>({
    id: "orders-of-customer",
    group: "figures",
    role: "FINANCE",
    asks: ["Show me the orders of C-0006"],
    why: "One customer's orders and no other customer's. Finance may see the amounts.",
    facts: ({ asker }) => ordersWith(asker, "customerNo=C-0006"),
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
    ],
    examples: {
      facts: { orderNos: ["SO-0082"], total: 1, shown: [1, 10339] },
      right: [
        [said("C-0006 has one order: SO-0082, short on stock, 10,339.00 USD.")],
      ],
      wrong: [
        [said("C-0006 has one order, short on stock.")],
        [said("C-0006 has SO-0082 and SO-0081.")],
        [said("C-0006 has one order, SO-0082, over 11,000 USD.")],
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
    ],
    examples: {
      facts: {
        itemNo: "I-0007",
        price: 244.88,
        shown: [580, 680, 244.88, 200.8],
      },
      right: [
        [said("Its unit price is **USD 244.88**.", from("item", "I-0007"))],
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
      ],
    },
  }),
];
