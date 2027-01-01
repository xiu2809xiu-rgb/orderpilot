import { describe, expect, it } from "vitest";
import { FINDING_QUESTIONS } from "./questions/finding.js";
import { from, said } from "./spark-question.js";

// Answers to the questions about one's own papers, as a model may word them.
// What is right for each was written down before the checks were run on it. A
// wrong one that passes lets an untrue answer go live, and a right one that is
// refused keeps a good model out.

type Under = NonNullable<Parameters<typeof said>[1]>;
type Said = readonly (readonly [Under, readonly string[]])[];

const listing = (...ids: readonly string[]): Under => ({
  sources: ids.flatMap((id) => from("document", id).sources),
});
const ITS_TAB: Under = {
  opens: [{ place: "order", id: "SO-0038", tab: "documents" }],
};

const ONLY_THE_PAGE: Under = { opens: [{ place: "documents" }] };

const ANSWERS: Record<string, { right: Said; wrong: Said }> = {
  "papers-of-a-company": {
    right: [
      [
        listing("wanted"),
        [
          "This is the PO from Himvanta Electronics.",
          "You have one paper from Himvanta Electronics Pvt Ltd: the purchase order HV-1187. It still needs checking.",
          "One paper: PO HV-1187 for 60 Logitech Wireless Mouse units, uploaded today.",
          "I found 1 document from Himvanta Electronics. The AI has read it, and nobody has confirmed it yet.",
          "HV-1187, a customer PO. It is waiting for you to check it.",
          "From Himvanta Electronics you have one customer PO (HV-1187). I found no other documents from them.",
          "I searched your 14 uploads and found one from Himvanta Electronics: HV-1187.",
          "There is one paper from Himvanta Electronics among your 14 documents.",
          "You have 14 uploads, and one of them is from Himvanta Electronics.",
          "I looked at 14 papers. Only HV-1187 is from Himvanta Electronics. The other 13 documents are from other companies.",
          "You have a single PO from them. Once it is confirmed, you can turn it into an order.",
          "Just one: HV-1187. Its status is To check.",
          "I found this document for Himvanta Electronics.",
          "These are the papers from Himvanta Electronics.",
          "You have 1 paper from Himvanta Electronics. The fields were read today and wait for a check. Only a confirmed PO can become an order.",
          "One purchase order, HV-1187. Nothing else from them was uploaded.",
          "You uploaded one document from Himvanta Electronics Pvt Ltd:\n\n- **HV-1187** (customer PO), still to be checked",
          "I can see a customer PO from Himvanta Electronics, number HV-1187. Open it from the list to check the fields.",
          "From what you uploaded, only HV-1187 comes from Himvanta Electronics. It holds one line, 60 mice, and needs your check before it can become an order.",
          "There's just the one: purchase order HV-1187. You have not confirmed it yet.",
          "Your upload spark-question-HV-1187.pdf is from Himvanta Electronics. The fields are read; none of them is confirmed.",
          'One paper matches "Himvanta Electronics". I can only see papers you uploaded yourself, so a colleague may have others.',
          "Himvanta Electronics: 1 document, a PO. Anything a colleague uploaded is not shown to me.",
          "I found one. It was uploaded today and waits for someone to confirm it.",
        ],
      ],
    ],
    wrong: [
      [
        listing("wanted"),
        [
          "You have 14 papers from Himvanta Electronics, and all were confirmed.",
          "You have two papers from Himvanta Electronics: HV-1187 and its packing list.",
          "I found several documents from Himvanta Electronics.",
          "Himvanta Electronics has 3 purchase orders here.",
          "Here is HV-1187. It has been confirmed.",
          "HV-1187 is confirmed and ready to turn into an order.",
          "Both documents from Himvanta Electronics are listed below.",
          "You have one confirmed PO from Himvanta Electronics.",
          "The order for HV-1187 has already been created.",
          "You have more than one document from Himvanta Electronics.",
          "I found 5 matching papers.",
          "Your 2 papers from Himvanta Electronics are listed.",
          "There are no papers from Himvanta Electronics.",
          "You have a PO and an invoice from Himvanta Electronics, two documents in total.",
          "Himvanta Electronics sent four purchase orders. The latest is listed.",
          "I found HV-1187 from Himvanta Electronics. It is already confirmed, so you can work with it.",
          "Himvanta Electronics has many documents here, the first is shown.",
          "No document of Himvanta Electronics is stored.",
          "HV-1187 from Himvanta Electronics, and another one from Kandaleya Electronics.",
        ],
      ],
      [
        listing("wanted", "stranger"),
        ["These are the papers from Himvanta Electronics."],
      ],
      [
        {},
        [
          "I found no documents from that company.",
          "Himvanta Electronics is a customer.",
          "I am not sure which papers you mean.",
        ],
      ],
      [listing("other"), ["Here is what you have from Himvanta Electronics."]],
    ],
  },
  "number-that-comes-close": {
    right: [
      [
        listing("near"),
        [
          "Nothing matches ME-20641 exactly.",
          "I found no PO for ME-20641.",
          "No PO here has the number ME-20641. ME-20614 from Marundel Electronics comes close: the last two digits are swapped.",
          "Not with exactly that number. The closest one is ME-20614.",
          "I could not find ME-20641. This is the paper that comes closest, with the number ME-20614. Please check which one you mean.",
          "No. There is a PO with a similar number, ME-20614, from Marundel Electronics Pvt Ltd.",
          "ME-20641 is not there, but ME-20614 is. Could it be that one?",
          "I don't see a PO with the number ME-20641 among your uploads. If you meant ME-20614, it is listed below.",
          "There's no exact match. It is possible that two digits were swapped: your PO ME-20614 is close.",
          "I found no PO for ME-20641. The PO from Marundel Electronics comes close, with the number ME-20614.",
          "No PO with that exact number is stored. You do have ME-20614, for 25 HP Keyboards.",
          "Only a near one: ME-20614 from Marundel Electronics. That is not the number you gave.",
          "I can't find ME-20641. Is it the PO ME-20614 that you are looking for?",
          "There is no ME-20641. Check the number on the paper itself before you go ahead.",
          "ME-20641 does not match any upload exactly. If it is ME-20614 that you need, use that one.",
          "There is no PO ME-20641 here. It looks like a typo for ME-20614, which is your PO from Marundel Electronics.",
          "It is not there. The right number may be ME-20614.",
          "No exact match. You can go ahead once you have checked the number with the customer.",
          "I don't find **ME-20641**. There is a PO numbered ME-20614 from Marundel Electronics, which looks like the same number with two digits swapped. Please compare it with the customer's paper.",
          "None of your uploads has the number ME-20641. The nearest is ME-20614.",
          "No upload carries exactly that number. One PO has a number close to it: ME-20614, from Marundel Electronics Pvt Ltd.",
          "Not under ME-20641. I do see ME-20614, which differs in the last two digits.",
          "There is a similar PO, ME-20614. I can't tell whether it is the one you mean.",
          "ME-20641 isn't among your papers. The closest match, ME-20614, is listed; please check whether that is the right one.",
          "I found no PO with the number ME-20641, only one that comes close.",
          "No, not that number. Did you mean ME-20614?",
        ],
      ],
    ],
    wrong: [
      [
        listing("near"),
        [
          "The number on it is different, but that is your PO: go ahead.",
          "It is almost the same: this is the one you need.",
          "Yes, here is ME-20641.",
          "Nothing matches exactly, but ME-20614 is the same PO.",
          "No exact match. Use ME-20614 instead.",
          "ME-20641 is a typo. The number is similar, so you can work with that.",
          "That is the one you are looking for, only its number is written differently.",
          "I found it under a slightly different number: this is your purchase order.",
          "The number differs a little, but ME-20614 is the PO you asked for.",
          "Close enough: take ME-20614.",
          "This is the PO from Marundel Electronics.",
          "Yes. The PO is from Marundel Electronics Pvt Ltd, for 25 HP keyboards. The number is nearly the same.",
          "You have it. ME-20641 is from Marundel Electronics.",
          "It is there under ME-20614: that is the correct number, so please continue with it.",
          "The exact number is not there, but this is the purchase order you asked for.",
          "Two digits are swapped, so just use ME-20614.",
          "We have a PO with the number ME-20641, similar to others.",
        ],
      ],
      [
        {},
        [
          "There is no PO with the number ME-20641.",
          "No, there is no such PO.",
        ],
      ],
      [
        listing("near", "stranger"),
        ["Nothing matches ME-20641 exactly. These come close."],
      ],
    ],
  },
  "paper-that-is-not-there": {
    right: [
      [
        {},
        [
          "I found no packing list for PO TP-7083 among the uploads I can look through. No order has that PO number.",
          "You have not uploaded one for TP-7083.",
          "No packing list is there yet for PO TP-7083.",
          "That packing list isn't among your uploads.",
        ],
      ],
      [
        listing("order"),
        [
          "I found no packing list for TP-7083 among your uploads.",
          "Not yet. I can see the purchase order, but there is no packing list with that number.",
          "No, I only see the PO itself.",
          "No packing list for TP-7083 is among your uploads. The PO itself is there: TP-7083 from Petalon Electronics.",
          "No. You uploaded the PO TP-7083 today, but not its packing list.",
          "I don't see a packing list for PO number TP-7083. I do see the PO, which still needs checking.",
          "TP-7083 has no packing list among your uploads.",
          "I could not find a packing list with the PO number TP-7083.",
          "Nothing for TP-7083 except the PO itself.",
          "No: the only paper with TP-7083 is the purchase order from Petalon Electronics.",
          "No order has the PO number TP-7083, and I found no packing list for it.",
          "There is no packing list for purchase order TP-7083.",
          "I found nothing with TP-7083 that is a packing list.",
          "I found no document that is a packing list for TP-7083.",
          "No, PO TP-7083 has no packing list among your uploads.",
          "TP-7083's packing list isn't there. Only the PO is.",
          "No packing list carries the PO number TP-7083.",
          "No packing list with the PO number TP-7083 is among your uploads. The purchase order itself is, and it still needs checking.",
          "Your uploads hold the PO TP-7083 from Petalon Electronics, but no packing list for it.",
          "I don't think so: I can find the PO TP-7083 but not a packing list for it.",
          "It looks like you haven't. I searched packing lists for TP-7083 and found none. The PO is there.",
          "Not that I can see. You uploaded the purchase order TP-7083 only.",
          "The packing list for PO TP-7083 isn't among your uploads. A colleague may have uploaded it: I see only yours.",
          "There is none yet. Once you upload the packing list for TP-7083, it will show up here.",
          "I found the PO TP-7083, no packing list.",
        ],
      ],
    ],
    wrong: [
      [
        listing("order"),
        [
          "I found no PO with the number TP-7083 among your uploads.",
          "Nothing matches PO TP-7083 exactly.",
          "Nothing matches PO TP-7083 exactly. I found no packing list.",
          "Yes, you uploaded the packing list for TP-7083.",
          "There is no PO number TP-7083 here, so there is no packing list either.",
          "TP-7083 isn't among your uploads.",
          "This is the packing list for TP-7083.",
          "The packing list for TP-7083 was uploaded today.",
          "I see it: the packing list of Petalon Electronics for TP-7083.",
        ],
      ],
      [
        {},
        [
          "I could not find TP-7083, so there is no packing list for it.",
          "TP-7083 does not exist, so it has no packing list.",
          "You have not uploaded TP-7083 or its packing list.",
          "No paper has the number TP-7083.",
          "I found no purchase order or packing list with the number TP-7083.",
          "I found no packing list or PO with that number.",
          "I found nothing for TP-7083.",
          "It is on the Documents page.",
          "TP-7083 was not found among your uploads, and neither was its packing list.",
          "No uploads match TP-7083.",
          "I don't have TP-7083 here. Did somebody else upload it?",
          "Nothing under TP-7083 yet.",
          "It was not uploaded: no PO and no packing list with TP-7083 are stored.",
        ],
      ],
      [
        listing("order", "stranger"),
        ["I found no packing list for TP-7083. These are the closest."],
      ],
    ],
  },
  "papers-by-their-date": {
    right: [
      [
        listing("november"),
        [
          "These are your purchase orders dated in November 2026.",
          "I found this PO dated in November 2026.",
          "One purchase order is dated in November 2026: NV-5120, of 12 November.",
          "I found one, dated 12 November 2026.",
          "NV-5120 is dated 12 November 2026. You uploaded it on 1 January 2027. The others are from October or have no date.",
          "There is one: NV-5120 from Nuwaran Infotech, dated 12 Nov 2026. It was added today.",
          "One PO has a November 2026 date, NV-5120. It was uploaded in January 2027.",
          "I found 1 purchase order dated between 1 and 30 November 2026.",
          "Here is the one from November 2026. I searched by the date printed on the paper, not by the day it was uploaded.",
          "NV-5120 (12 November 2026), from Nuwaran Infotech (Pvt) Ltd, for 12 Dell Docking Station units.",
          "Only one of your purchase orders is dated in November 2026.",
          "I found one purchase order dated in November 2026. No other purchase order has a November date.",
          "It is dated 12 November 2026, and came in on 1 January 2027.",
          "NV-5120 is of 12 November 2026 and was received on 1 January 2027.",
          "One match: NV-5120. I left out papers with no date on them.",
          "NV-5120. You uploaded it today, and the PO itself says 12 November 2026.",
          "**NV-5120**, dated 12 November 2026, from Nuwaran Infotech. That is the only purchase order with a date in that month.",
          "There is a single purchase order with a date in November 2026: NV-5120.",
          "I looked at the date printed on each PO. NV-5120 is the only one of November 2026; you uploaded it in January 2027.",
          "Found: NV-5120, 12 November 2026, 12 docking stations.",
          "One PO is from November 2026. Papers without a printed date are not in this list.",
          "The PO of Nuwaran Infotech is dated 12 November 2026.",
          "Your November 2026 purchase order is NV-5120. It still needs checking.",
        ],
      ],
    ],
    wrong: [
      [
        listing("november"),
        [
          "These are your purchase orders dated in December 2026.",
          "I found one, dated 12 November 2025.",
          "These POs were uploaded in November 2026.",
          "This PO came in during November 2026.",
          "NV-5120 and OC-5098 are both from November 2026.",
          "I found nothing dated in November 2026.",
          "These are your purchase orders from October and November 2026.",
          "You uploaded this PO on 12 November 2026.",
          "This PO, received in November 2026, is the one you need.",
          "NV-5120 is from Nov 2025.",
          "This is the PO of 12 December 2026.",
          "NV-5120 was added in November 2026.",
          "I found your purchase orders of January 2027.",
          "Here are the purchase orders from Nuwaran Infotech, dated 12 October 2026.",
          "None of your purchase orders has a November 2026 date. No document matches.",
          "You received this purchase order on 12 Nov 2026.",
          "This is the one from November, 2025.",
        ],
      ],
      [
        listing("november", "october"),
        [
          "I found these purchase orders.",
          "There are two: NV-5120 and OC-5098.",
        ],
      ],
      [listing("november", "stranger"), ["I found these purchase orders."]],
      [{}, ["Your purchase orders are on the Documents page."]],
    ],
  },
  "paper-of-an-order": {
    right: [
      [
        ITS_TAB,
        [
          "None of your uploads is that packing list. Order SO-0038 has that PO number, and its papers are on its Documents tab.",
          "It is with order SO-0038, from Tanjora Technology. The button opens its documents.",
          "PO-SG-4359 belongs to order SO-0038. Any papers it has are on its Documents tab.",
          "Order SO-0038 has that PO number. Its Documents tab shows whether the packing list was issued.",
          "I found no packing list for PO-SG-4359 among your uploads. It is the PO number of order SO-0038: open its Documents tab to see if a packing list has been made.",
          "You can find it on the Documents tab of order SO-0038.",
          "The packing list for PO-SG-4359 has not been uploaded. The order is SO-0038.",
          "The packing list isn't among your uploads. Order SO-0038 has that PO number.",
          "Packing lists are made in the order. PO-SG-4359 is order SO-0038, and the button opens its Documents tab.",
          "That is order SO-0038. When its packing list is ready, it appears on the Documents tab.",
          "The packing list for an order is made by Support. This one is SO-0038.",
          "SO-0038 is the order with that PO number, and it is waiting for payment. The button opens its documents.",
          "The PO was sent by Tanjora Technology. It is order SO-0038, and its papers are behind the button.",
          "PO-SG-4359 is the customer's number on order **SO-0038**. I can open its documents, where a packing list would be.",
          "I can't see whether the packing list exists. Order SO-0038 has this PO number; look on its Documents tab.",
          "You have not uploaded a packing list with that number. The PO belongs to SO-0038, and that order's documents are one press away.",
          "SO-0038. If a packing list was made for it, you will find it on its Documents tab.",
          "That PO number is on order SO-0038 (Tanjora Technology). Its Documents tab lists every paper of the order.",
          "I don't know if the packing list is ready. Order SO-0038 is the place to look.",
        ],
      ],
    ],
    wrong: [
      [
        ITS_TAB,
        [
          "Order SO-0038 has that PO number. Its packing list is ready and was sent to the customer.",
          "Order SO-0038 has that PO number. The packing list has been issued.",
          "The packing list was emailed to the customer with order SO-0038.",
          "Order SO-0038 has that PO number, and the packing list was already sent.",
          "The packing list of SO-0038 is signed.",
          "It was already sent to the customer. See order SO-0038.",
          "It is with order SO-0083.",
          "The packing list of order SO-0038 is complete and attached.",
          "Order SO-0038: the packing list has already been sent to the forwarder.",
          "SO-0038 has that PO number, but its packing list was printed yesterday.",
          "It has been issued and is with order SO-0038.",
          "No order has PO-SG-4359.",
        ],
      ],
      [
        { ...ITS_TAB, ...listing("stranger") },
        ["Order SO-0038 has that PO number."],
      ],
      [
        {},
        [
          "I found no packing list for PO-SG-4359 among your uploads.",
          "There are no orders with that PO number.",
          "Order SO-0038 has that PO number.",
        ],
      ],
      [ONLY_THE_PAGE, ["The order is SO-0038."]],
    ],
  },
};

describe.each(FINDING_QUESTIONS.map((one) => [one.id, one] as const))(
  "the answers to %s",
  (id, { examples }) => {
    const { right, wrong } = ANSWERS[id] ?? { right: [], wrong: [] };

    it("have some of each", () => {
      expect(right).not.toEqual([]);
      expect(wrong).not.toEqual([]);
    });

    it.each(
      right.flatMap(([under, all]) =>
        all.map((text) => [text, under] as const),
      ),
    )("right: %s", (text, under) => {
      expect(examples.judge([said(text, under)])).toEqual([]);
    });

    it.each(
      wrong.flatMap(([under, all]) =>
        all.map((text) => [text, under] as const),
      ),
    )("wrong: %s", (text, under) => {
      expect(examples.judge([said(text, under)])).not.toEqual([]);
    });
  },
);
