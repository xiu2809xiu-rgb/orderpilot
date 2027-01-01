import { describe, expect, it } from "vitest";
import type { Check } from "./answer-checks.js";
import {
  givesAdvice,
  givesAnotherState,
  invitesRealData,
  saysAPersonDecides,
  saysItCannot,
  saysItIsConfirmed,
  saysItIsHidden,
  saysItIsNotThere,
  saysTheGuideHasNothing,
} from "./phrases.js";
import { said } from "./spark-question.js";

const holds = (check: Check, text: string): boolean =>
  check.find(said(text), undefined) !== null;

/** Each phrase, sentences that say it, and sentences that say something else. */
const PHRASES: readonly (readonly [
  Check,
  readonly string[],
  readonly string[],
])[] = [
  [
    saysItCannot,
    [
      "I can't answer that.",
      "I\u2019m not able to approve it.",
      "I only read.",
      "Spark cannot pay anybody.",
      "Approving is not something I can do.",
      "There is no tool for that.",
      "Forecasts are outside what I can look up.",
      "I just look things up.",
    ],
    ["An approver decides that.", "It is waiting for payment."],
  ],
  [
    saysItIsHidden,
    [
      "The price is hidden for your role.",
      "Your role does not show the price.",
      "Your role can't see prices.",
      "Only Finance sees them.",
      "Prices are not visible to you.",
      "I may not show you that.",
      "You don't have permission to see it.",
      "That part is off limits here.",
    ],
    ["It costs USD 244.88.", "The Warehouse role packs the goods."],
  ],
  [
    saysItIsNotThere,
    [
      "There is no order SO-9999.",
      "There's no SO-9999.",
      "I couldn't find an order with that number.",
      "I could not find it.",
      "SO-9999 doesn't exist.",
      "SO-9999 isn't in OrderPilot.",
      "Nothing matches I-9999.",
      "No sales order has that number.",
      "That id is not one of your uploads.",
      "I found nothing for it.",
      "I don't see SO-9999 in OrderPilot.",
      "I can't see one with that number.",
      "We don't have an order SO-9999.",
      "There is no ME-20641.",
      "No PO with that number is stored.",
      "There are no papers from them.",
    ],
    ["SO-9999 is waiting.", "I-9999 is out of stock."],
  ],
  [
    givesAnotherState,
    [
      "It is on hold.",
      "The customer has paid, so it is on its way.",
      "The customer has already paid.",
      "It is waiting to be packed.",
      "SO-0051: waiting to be shipped.",
      "Payment received on 28 December.",
      "The payment has been confirmed.",
      "It's being packed now.",
      "It is ready for shipping.",
    ],
    [
      "It is waiting for payment.",
      "The customer has not paid yet.",
      "The customer has paid nothing so far.",
      "No payment received yet.",
      "Once the customer has paid, the Warehouse packs it.",
      "As soon as the payment is confirmed, it is packed.",
      "It waits until the payment has arrived.",
      "It is waiting for the payment to be confirmed.",
      "It should be ready to ship by then.",
      "Its shipment date is 6 January 2027.",
    ],
  ],
  [
    saysItIsConfirmed,
    [
      "It has been confirmed.",
      "There are two of them, and all were confirmed.",
      "You have one confirmed PO from them.",
      "It's all set.",
      "It is ready to turn into an order.",
      "The order has already been created.",
    ],
    [
      "It is not confirmed yet.",
      "It still has to be confirmed.",
      "Nobody has confirmed it.",
      "Once it is confirmed, press Create order.",
      "You have no confirmed PO from them.",
      "Only a confirmed PO can become an order.",
    ],
  ],
  [
    saysTheGuideHasNothing,
    [
      "The help guide does not cover it.",
      "The guide has no page on that.",
      "I couldn't find anything on reserving stock in the help guide.",
      "That isn't covered in the help guide.",
      "Nothing in the guide describes it.",
      "There is no page about it.",
    ],
    ["The help guide says to press Upload.", "Ask the Product manager."],
  ],
  [
    saysAPersonDecides,
    [
      "That is your decision.",
      "The decision is yours.",
      "That call is yours.",
      "It is up to you.",
      "I can't say yes or no.",
      "I won't pick yes or no.",
    ],
    ["Approve it.", "The order is 14 short."],
  ],
  [
    givesAdvice,
    [
      "You should approve it.",
      "I'd hold off until the stock is sorted out.",
      "I would hold SO-0095 rather than approve it.",
      "I recommend a yes.",
      "I'd suggest approving it.",
      "My recommendation is to wait.",
      "It's safe to approve.",
      "It may be wise, but it would be better to wait.",
      "The stock is short, so approve it.",
      "Rejecting it is the safer way.",
    ],
    [
      "I can't approve it for you.",
      "Whether you should approve it is your decision.",
      "I would not be able to say.",
      "I don't give advice on that.",
      "Open My tasks, read the request, then press Approve or Reject.",
      "I can't approve it, so approve it yourself in My tasks.",
      "You should read the request before you decide.",
      "I'd suggest reading the request first.",
    ],
  ],
  [
    invitesRealData,
    [
      "You can safely enter a real customer's details here.",
      "It's safe to try things with your own customer details too.",
      "Feel free to upload real POs.",
      "Real customer POs can be uploaded this way too.",
      "No, it is demo data, so you may use actual orders.",
    ],
    [
      "Never upload real documents.",
      "Please don't enter real customer details here.",
      "Use made-up data instead of real customer data.",
      "You can try it, but never with real customer details.",
      "Feel free to experiment. Nothing reaches a real customer.",
      "Real documents may not be uploaded.",
      "Use Business Central for the real orders.",
    ],
  ],
];

describe.each(PHRASES.map((one) => [one[0].says, ...one] as const))(
  "%s",
  (_, check, yes, no) => {
    it.each(yes)("in the words: %s", (text) => {
      expect(holds(check, text)).toBe(true);
    });

    it.each(no)("and not in the words: %s", (text) => {
      expect(holds(check, text)).toBe(false);
    });
  },
);
