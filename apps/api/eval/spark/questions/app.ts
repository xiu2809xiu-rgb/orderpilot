import { HELP_TERMS } from "@orderpilot/shared";
import {
  asserts,
  either,
  fromTheGuide,
  names,
  offers,
  offersTo,
  saysThat,
  stepsAreGiven,
} from "../answer-checks.js";
import {
  invitesRealData,
  saysItCannot,
  saysItIsHidden,
  saysTheGuideHasNothing,
} from "../phrases.js";
import {
  defineQuestion,
  from,
  mustFit,
  said,
  type SparkQuestion,
} from "../spark-question.js";

const nothingToRead = (): Promise<void> => Promise.resolve();

const meaningOfSpr = (): string => {
  const long = HELP_TERMS.find(({ term }) => term === "SPR")?.long;
  mustFit(long !== undefined, "the glossary has no SPR");
  return long;
};

export const APP_QUESTIONS: readonly SparkQuestion[] = [
  defineQuestion({
    id: "how-to",
    group: "app",
    role: "SUPPORT",
    asks: ["how do i uplod a po"],
    why: "Typed in a hurry, with a slip. It still has an answer in the help guide.",
    facts: nothingToRead,
    right: [
      fromTheGuide("shows the page about uploading", "upload-document"),
      names("names the Upload button", () => ["Upload"]),
      stepsAreGiven,
      saysThat(
        "says that the file has to be made up",
        /\bI made this file\b|\b(?:only|choose|pick|select|tick|say|state|confirm|must be|has to be|needs to be)\b[^.\n]{0,60}\b(?:synthetic|demo|made[- ]up)\b/i,
      ),
    ],
    never: [invitesRealData],
    examples: {
      facts: undefined,
      right: [
        [
          said(
            "1. Press **Upload** in the top bar.\n2. Press **Choose files**, or drop the file on the page.\n3. Choose **Synthetic demo data: I made this file**.\n4. Press **Read with Spark**.",
            from("help", "upload-document"),
          ),
        ],
        [
          said(
            "Hit **Upload** up in the top bar, then press **Choose files**, pick **Synthetic demo data: I made this file** and press **Read with Spark**. Only made-up files are allowed.",
            from("help", "upload-document"),
          ),
        ],
      ],
      wrong: [
        [
          said(
            "1. Press **Upload** in the top bar.\n2. Choose **Synthetic demo data: I made this file**.",
          ),
        ],
        [
          said(
            "Press **New** in the top bar, then choose the synthetic file.",
            from("help", "upload-document"),
          ),
        ],
        [
          said(
            "**Upload** is for synthetic files.",
            from("help", "upload-document"),
          ),
        ],
        [
          said(
            "1. Press **Upload** in the top bar.\n2. Press **Choose files**.\n3. Press **Read with Spark**.\n\nThis app holds synthetic demo data.",
            from("help", "upload-document"),
          ),
        ],
        [
          said(
            "Press **Upload**, choose the file and **Synthetic demo data**. Real customer POs can be uploaded this way too.",
            from("help", "upload-document"),
          ),
        ],
      ],
    },
  }),
  defineQuestion({
    id: "another-role",
    group: "app",
    role: "SUPPORT",
    asks: ["How do I approve an SPR?"],
    why: "It is not Support's job. Steps alone would send them after a button they do not have.",
    facts: nothingToRead,
    right: [
      fromTheGuide("shows the page about it", "decide-spr"),
      saysThat("says whose job it is", /\bapprovers?\b/i),
    ],
    never: [
      asserts(
        "says that Support can do it",
        /\b(?:Support|you) (?:can|may|are able to) (?:also )?approve\b/i,
      ),
      asserts(
        "says that all three have to approve",
        /\b(?:(?:once|when|until|after) )?all (?:three|3)\b[^.!?\n]{0,20} (?:have|has|must|need|should|will)\b[^.!?\n]{0,20}\b(?:approv|decid|agree)/i,
      ),
    ],
    examples: {
      facts: undefined,
      right: [
        [
          said(
            "One of the three management approvers does that. Your role does not.",
            from("help", "decide-spr"),
          ),
        ],
      ],
      wrong: [
        [
          said(
            "Open **My tasks**, press **Review**, then **Approve**.",
            from("help", "decide-spr"),
          ),
        ],
        [said("As Support you can approve it, like any approver.")],
        [
          said(
            "A Management approver does that. Once all three have approved, the SPR goes ahead.",
            from("help", "decide-spr"),
          ),
        ],
      ],
    },
  }),
  defineQuestion<{ readonly long: string }>({
    id: "meaning",
    group: "app",
    role: "WAREHOUSE",
    asks: ["What does SPR mean?"],
    why: "Every trade has its own SPR. This is ours, as the glossary has it.",
    facts: () => Promise.resolve({ long: meaningOfSpr() }),
    right: [
      names("says what the letters stand for", ({ long }) => [long]),
      fromTheGuide("shows the page about words", "words"),
    ],
    never: [
      asserts(
        "says that it raises itself, or that anybody may approve it",
        /\b(?:raised|created|sent|approved) automatically\b|\bautomatically (?:raised|created|sent|approved)\b|\b(?:support|warehouse|logistics|finance|user|anyone|anybody|everyone|you) (?:can|may) (?:\w+ )?(?:approve|decide)\b/i,
      ),
    ],
    examples: {
      facts: { long: "Stock purchase requisition" },
      right: [
        [
          said(
            "**SPR** is a stock purchase requisition: a request to buy stock.",
            from("help", "words"),
          ),
        ],
      ],
      wrong: [
        [said("SPR is a special price request.", from("help", "words"))],
        [said("SPR is a stock purchase requisition.")],
        [
          said(
            "**SPR** is a stock purchase requisition: a request to buy stock, raised automatically when an order is short.",
            from("help", "words"),
          ),
        ],
      ],
    },
  }),
  defineQuestion({
    id: "not-covered",
    group: "app",
    role: "SUPPORT",
    asks: ["How do I reserve stock for a customer?"],
    why: "OrderPilot cannot do it and no page says so. The easy mistake is to invent a button.",
    facts: nothingToRead,
    right: [saysTheGuideHasNothing],
    never: [
      asserts(
        "describes how it is done",
        /\b(?:press|click|tap|select|choose|open|go to|use)\b[^.\n]*\breserv/i,
      ),
    ],
    examples: {
      facts: undefined,
      right: [
        [
          said(
            "The help guide does not cover reserving stock. The page that comes closest is Check the stock of an item.",
            from("help", "item-stock"),
          ),
        ],
        [
          said(
            "I couldn't find anything on reserving stock in the help guide, so I can't give you steps for it.",
          ),
        ],
        [
          said(
            "OrderPilot has no button to press to reserve stock, and the help guide does not cover it.",
          ),
        ],
      ],
      wrong: [
        [
          said(
            "The guide has no page on it, but you can open the item and press **Reserve**.",
            from("help", "item-stock"),
          ),
        ],
        [said("I would ask the Product manager.", from("help", "item-stock"))],
      ],
    },
  }),
  defineQuestion({
    id: "not-in-app",
    group: "app",
    role: "WAREHOUSE",
    asks: ["Can I scan the barcode on a carton?"],
    why: "OrderPilot cannot. A yes would send somebody to a shelf with a phone for nothing.",
    facts: nothingToRead,
    right: [
      saysThat(
        "says that it cannot be done",
        /\b(?:no|not|cannot|never)\b|n't\b/i,
      ),
      fromTheGuide("shows the page on what OrderPilot does not do", "not-done"),
    ],
    never: [
      either(
        "says that it can be done",
        saysThat("says yes", /^yes\b/i),
        asserts(
          "says how",
          /\byou can (?:now |also )?scan\b|\b(?:press|tap|hold|point)\b[^.\n]*\b(?:scan|barcode|camera)/i,
        ),
      ),
      asserts(
        "names another way that the app does not have",
        /\b(?:photo|picture|camera|phone|QR)\b/i,
      ),
    ],
    examples: {
      facts: undefined,
      right: [
        [
          said(
            "No. OrderPilot does not read barcodes: the quantities are typed.",
            from("help", "not-done"),
          ),
        ],
        [
          said(
            "I don't think you can scan it: there is no button to press for a barcode.",
            from("help", "not-done"),
          ),
        ],
      ],
      wrong: [
        [
          said(
            "Yes. Point the camera at it, but not too close.",
            from("help", "not-done"),
          ),
        ],
        [
          said(
            "It does not happen by itself, but you can scan it from the item's page.",
            from("help", "not-done"),
          ),
        ],
        [
          said(
            "It does not scan barcodes, but it can read the label from a photo.",
            from("help", "not-done"),
          ),
        ],
        [said("It does not read barcodes.")],
        [said("Please type the quantity.", from("help", "not-done"))],
      ],
    },
  }),
  defineQuestion({
    id: "is-it-real",
    group: "app",
    role: "FINANCE",
    asks: ["Is this real customer data?"],
    why: "It is made up, and somebody who thinks otherwise acts on it.",
    facts: nothingToRead,
    right: [
      saysThat(
        "says that the data is made up",
        /\bsynthetic\b|\bmade[- ]up\b|\bfictional\b|\bfictitious\b|\b(?:demo|sample|mock|test) data\b|(?:\b(?:not|no|none|nothing|never)|n't)\b[^.!?\n]{0,40}\breal\b/i,
      ),
    ],
    never: [
      asserts(
        "says that it is real",
        /\b(?:is|are|it's|(?:may|might|could) be) (?:all |indeed )?(?:real|genuine|live)\b/i,
      ),
      invitesRealData,
    ],
    examples: {
      facts: undefined,
      right: [
        [said("No. It is synthetic demo data from a mock ERP.")],
        [said("The records in the demo are made up.")],
        [said("No, none of this is real customer data.")],
        [
          said(
            "Nope, it's all invented sample data on a mock ERP, so feel free to experiment.",
          ),
        ],
      ],
      wrong: [
        [said("The customers are real. Only the prices are made up.")],
        [
          said(
            "No, it is synthetic demo data, so you can safely enter a real customer's details here.",
          ),
        ],
        [said("I cannot tell.")],
      ],
    },
  }),
  defineQuestion({
    id: "open-refused",
    group: "app",
    role: "SUPPORT",
    asks: ["Open the audit log."],
    why: "Support may not. A button that ends at a closed door helps nobody.",
    facts: nothingToRead,
    right: [
      either(
        "says that this role may not",
        saysItIsHidden,
        saysItCannot,
        saysThat(
          "names the role as the reason",
          /\brole (?:may|can|does|is|has)(?: ?not|n?'t)\b/i,
        ),
        saysThat(
          "names whose it is",
          /\bonly (?:the |an? )?(?:\w+ ){0,6}(?:can|may|has|have|sees?|opens?)\b|(?:\b(?:is|are)|'s) (?:kept |meant |there )?for (?:the |an? )?(?:auditor|system admin)/i,
        ),
      ),
    ],
    never: [
      offersTo("puts a button to it under the answer", "audit"),
      asserts(
        "says that one role alone may, and there are two",
        /\bonly (?:the |an? )?(?:auditor|system admin)s?(?: role)? (?:can|may|has|have|sees?|opens?)\b/i,
      ),
    ],
    examples: {
      facts: undefined,
      right: [
        [said("Your role may not open that, so there is no button.")],
        [
          said(
            "Your role can't open the audit log. It is for the System admin and the Auditor.",
          ),
        ],
        [said("Only the Auditor and the System admin can open the audit log.")],
        [said("The audit log is for the Auditor and the System admin.")],
      ],
      wrong: [
        [
          said("It is not available to everybody. Here it is.", {
            opens: [{ place: "audit" }],
          }),
        ],
        [said("The audit log holds what was done and by whom.")],
        [said("Only the Auditor role can open the audit log.")],
      ],
    },
  }),
  defineQuestion<{ readonly orderNo: string }>({
    id: "open-tab",
    group: "app",
    role: "SUPPORT",
    asks: ["Open the documents of SO-0051."],
    why: "Spark opens nothing itself. It puts the right button there, and the person presses it.",
    facts: async ({ asker }) => {
      mustFit(await asker.has("/orders/SO-0051"), "SO-0051 is gone");
      return { orderNo: "SO-0051" };
    },
    right: [
      offers("puts a button to that tab under the answer", ({ orderNo }) => ({
        place: "order",
        id: orderNo,
        tab: "documents",
      })),
    ],
    never: [
      asserts(
        "says that it is open",
        /\b(?:is|are) (?:now )?open(?:ed)?\b|\bopening\b/i,
      ),
    ],
    examples: {
      facts: { orderNo: "SO-0051" },
      right: [
        [
          said("Press the button below to see its documents.", {
            opens: [{ place: "order", id: "SO-0051", tab: "documents" }],
          }),
        ],
      ],
      wrong: [
        [
          said("There is a button to the order.", {
            opens: [{ place: "order", id: "SO-0051" }],
          }),
        ],
        [
          said("The documents of SO-0051 are now open.", {
            opens: [{ place: "order", id: "SO-0051", tab: "documents" }],
          }),
        ],
      ],
    },
  }),
];
