import { isOneSlipApart } from "../close-names.js";

/**
 * How a question and the wordings of the guide become words that can be
 * compared. It is a short list of rules and no language model: the same
 * question always finds the same page, and a test can say why.
 */

/**
 * Words that say nothing about the task. "Last" only says when, and "off" is not
 * one of them: it turns a task round.
 */
const EMPTY_WORDS = new Set(
  `a able about after all also am an and any anybody anyone anything app are aren arent as at
  back be because been before being bit but by can cannot cant could couldn couldnt did didn didnt do
  does doesn doesnt doing don done dont ever every everybody everyone everything few for from get
  getting give go goes going gonna got had has hasnt have havent he help her here him his how i if im
  in into is isn isnt it its ive just know last let like lot many may me might mine much must my need no
  nobody not nothing now of on once one only onto or orderpilot our out people person please pls
  possible put really same screen screens she should shouldn shouldnt so some somebody someone
  something somewhere still stuff such suppose supposed sure system tell than thank thanks that thats
  the their them then there theres these they thing things this those to too us use using very want
  was wasn wasnt way we were what whats when where wheres whether which while whom whos whose why will
  with won wont would wouldn wouldnt yes you your`
    .split(/\s+/)
    .filter((word) => word !== ""),
);

/** Words that end in "-ly" and yet say what is meant. The others say how it is done. */
const LY_THAT_COUNTS = new Set([
  "apply",
  "daily",
  "early",
  "family",
  "monthly",
  "reply",
  "supply",
  "weekly",
]);

/** How people begin when they talk to Spark. It says nothing about the task. */
const GREETINGS = new Set(["hello", "hey", "hi", "ok", "okay"]);

/**
 * "Can you approve this for me?" asks Spark to do it, and "Can you show me how
 * to approve this?" does not.
 */
const ASKS_SPARK_TO_ACT =
  /^ (?:what (?:can|do) you do |(?:please )?(?:can|could|will|would) you (?:please )?(?!show |tell |explain |help |say |give |find |open |read |see ))/;

/**
 * Several words that mean one thing, before each word is looked at alone. The
 * longer ones come first, so "proforma invoice" is read before "invoice", and
 * "audit log in the menu" is not taken for "log in".
 */
const PHRASES: readonly (readonly [phrase: string, word: string])[] = [
  ["audit trail", "audit"],
  ["audit log", "audit"],
  ["stock purchase requisition", "spr"],
  ["stock purchase request", "spr"],
  ["purchase requisition", "spr"],
  ["purchase request", "spr"],
  ["purchase req", "spr"],
  ["request to buy", "spr"],
  ["pro forma invoice", "pi"],
  ["proforma invoice", "pi"],
  ["pro forma", "pi"],
  ["purchase order", "po"],
  ["two step verification", "twostep"],
  ["two factor authentication", "twostep"],
  ["two step", "twostep"],
  ["two factor", "twostep"],
  ["2 step", "twostep"],
  ["sign out", "signout"],
  ["log out", "signout"],
  ["log off", "signout"],
  ["sign in", "signin"],
  ["log in", "signin"],
  ["log on", "signin"],
  ["key in", "enter"],
  ["stock check", "stockcheck"],
  ["get rid of", "delete"],
  ["to do list", "todo"],
  ["to do stuff", "todo"],
  ["to dos", "todo"],
  ["by mistake", "accident"],
  ["by accident", "accident"],
  ["accidentally", "accident"],
];
/** With a space on both sides, as they stand in a line. */
const PHRASES_IN_A_LINE = PHRASES.map(
  ([phrase, word]) => [` ${phrase} `, ` ${word} `] as const,
);

/**
 * What a sentence means as a whole and its words alone do not: "add a file to
 * an order" is not "add an order from a file".
 */
const SAID_ANOTHER_WAY: readonly (readonly [form: RegExp, instead: string])[] =
  [
    [
      / (?:add|put|link|upload)(?: (?:a|an|the|this|my|another))? (file|document|pdf|photo|picture|scan|paper)s? (?:to|on|onto|in|into|with)(?: (?:a|an|the|this|my))? order /,
      " attach $1 order ",
    ],
    [/ (?:what|which) (files?|documents?) /, " kind $1 "],
    [/ how many /, " count "],
    [/ (?:the )?difference(?: between)? /, " meaning "],
    [/^ (?:who|what) are you /, " spark "],
    [
      / (?:can|does|will) (?:it |this |the )?(?:app |order ?pilot |system )?not do /,
      " notdo ",
    ],
    // Each of these words says nothing elsewhere. Here they are the whole question.
    [
      / (?:whats|what is|what does|what can|how does) (?:this |the )?(?:app|demo|order ?pilot|platform|program|site|software|system|tool|website)(?: (?:about|actually|all|do|exactly|for|me|really|us|used|work))* (?=$|i |im |we )/,
      " whatfor ",
    ],
    [
      / (?:about|explain) (?:this |the )?(?:app|demo|order ?pilot|platform|program|site|software|system|tool|website) $/,
      " whatfor ",
    ],
  ];

/**
 * What only carries on from the last answer: "tell me more", "the first one".
 * It names nothing to look up, although "first" alone would find a page.
 */
const CARRIES_ON =
  /^ (?:(?:and|then|now|show|tell|give|me|us|the|what|about|one|once) )*(?:more|again|another|else|next|first|second|third|last|others?|today|yesterday|tomorrow)(?: (?:one|ones|two|three|time|of|them|please|then))* $/;

/** Words that mean the same in this app. The first of each row stands for the others. */
const SAME: readonly (readonly [string, ...string[]])[] = [
  ["po", "pos"],
  ["pi", "pis", "proforma"],
  ["spr", "sprs", "requisition"],
  ["twostep", "2fa", "mfa", "authenticator", "otp"],
  ["signin", "login", "logon"],
  ["signout", "logout", "logoff"],
  ["theme", "dark", "light", "bright", "black", "white", "colour", "color"],
  ["picture", "photo", "image", "avatar", "selfie"],
  ["customer", "client", "buyer"],
  ["vendor", "supplier"],
  ["item", "product", "goods", "part", "sku"],
  ["stock", "inventory"],
  ["delete", "remove", "erase", "trash"],
  ["change", "edit", "modify", "alter", "update", "correct", "fix"],
  ["see", "look", "view", "show", "find", "display", "open"],
  ["make", "create", "add", "new", "enter", "generate"],
  ["off", "disable", "deactivate"],
  ["late", "overdue", "delay", "behind"],
  ["pay", "payment", "paid"],
  ["send", "sent"],
  ["mail", "email"],
  ["mailbox", "outlook", "gmail"],
  ["approve", "approval"],
  ["approver", "boss", "supervisor"],
  ["reject", "rejection", "refuse", "decline"],
  ["cancel", "cancellation"],
  ["confirm", "confirmation"],
  ["ship", "shipping", "shipment"],
  ["permission", "right", "access"],
  ["user", "colleague", "staff", "employee"],
  ["kpi", "measure", "dashboard"],
  ["cost", "spend", "spent"],
  ["speak", "talk", "voice", "dictate", "dictation", "microphone", "mic"],
  ["document", "file", "pdf", "doc", "paper"],
  ["excel", "spreadsheet", "xlsx", "xls", "csv"],
  ["big", "large", "huge", "size"],
  ["phone", "mobile", "cellphone"],
  ["reminder", "remind", "notification", "notify", "alert"],
  ["carton", "box"],
  ["buy", "purchase", "restock", "reorder"],
  ["wrong", "incorrect"],
  ["quantity", "qty", "piece", "pcs"],
  ["exception", "mismatch", "discrepancy", "flag"],
  ["mistake", "accident"],
  ["grey", "gray", "greyed", "grayed"],
  ["hidden", "hide", "masked", "star", "dot"],
];

/**
 * Somebody asks what a word means. "What is a PI?" and "How do I send a PI?"
 * share their one rare word and are two questions, so the first gets a word of
 * its own.
 */
const ASKS_FOR_A_MEANING = [
  / (?:mean|means|meaning|stands? for|definition|define) /,
  /^ what(?: is|s| s| are) (?:(?:an?|the) )?[^ ]+(?: of)?(?: [^ ]+)? $/,
] as const;
export const MEANING = "meaning";

/** "Who approved this?" asks for the trail, and "Who approves this?" for the rule. */
const ASKS_WHO_DID_IT =
  / who (?:else |has |have |had )?(?:\p{L}+ed|did|made|sent|gave|put|set|wrote|took) /u;
const WHO_DID_IT = "whodidit";

/**
 * A record's number says which one is meant, and what kind it is: "Pay V-0001"
 * asks how a vendor is paid. An order's number says no more than that something
 * is asked of Spark, for most questions here are about orders.
 */
const RECORD_NUMBER = /\b(so|[civ])-\d[\d-]*/g;
const KIND_OF_RECORD: ReadonlyMap<string, string> = new Map([
  ["c", " customer "],
  ["i", " item "],
  ["v", " vendor "],
]);
const LONG_NUMBER = /^\d{3,}$/;

/** From this length on, a word that is one slip away from one of ours is read as ours. */
const SLIP_FROM_LETTERS = 7;

/** One form of a word for its plural, its past and its -ing. It need not be a real word. */
export function helpStem(word: string): string {
  let stem = word;
  if (stem.length > 4 && stem.endsWith("ies")) stem = `${stem.slice(0, -3)}y`;
  else if (/(?:ch|sh|ss|x|z)es$/.test(stem)) stem = stem.slice(0, -2);
  else if (stem.length > 3 && /[^isu]s$/.test(stem)) stem = stem.slice(0, -1);
  if (stem.length > 5 && stem.endsWith("ing")) stem = stem.slice(0, -3);
  else if (stem.length > 4 && stem.endsWith("ed")) stem = stem.slice(0, -2);
  if (stem.length > 3 && stem.endsWith("e")) stem = stem.slice(0, -1);
  // "cancelled" as "cancel", and "submitted" as "submit".
  return stem.length > 3 && stem.at(-1) === stem.at(-2)
    ? stem.slice(0, -1)
    : stem;
}

const STANDS_FOR: ReadonlyMap<string, string> = new Map(
  SAME.flatMap((words) =>
    words.map((word) => [helpStem(word), helpStem(words[0])] as const),
  ),
);

/** The word of ours that stands for this one, also when one letter of it slipped. */
function ours(stem: string): string {
  const exact = STANDS_FOR.get(stem);
  if (exact !== undefined || stem.length < SLIP_FROM_LETTERS) {
    return exact ?? stem;
  }
  for (const [word, stands] of STANDS_FOR) {
    if (word.length >= SLIP_FROM_LETTERS && isOneSlipApart(stem, word)) {
      return stands;
    }
  }
  return stem;
}

function saysHow(word: string): boolean {
  return word.length > 4 && word.endsWith("ly") && !LY_THAT_COUNTS.has(word);
}

/** The words that carry the meaning of a question or a wording, once each. */
export function helpWords(text: string): readonly string[] {
  const words = text
    .toLowerCase()
    .replace(
      RECORD_NUMBER,
      (_, kind: string) => KIND_OF_RECORD.get(kind) ?? " ",
    )
    .replace(/\bwhat['\u2019]s\b/g, "what is")
    .replace(/['\u2019](?:[dmst]|ll|re|ve)\b/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "" && !LONG_NUMBER.test(word));
  // Nothing but greetings gives -1, and the last word alone says as little as they all do.
  const start = words.findIndex((word) => !GREETINGS.has(word));
  let line = ` ${words.slice(start).join(" ")} `;
  if (CARRIES_ON.test(line)) return [];
  for (const [form, instead] of SAID_ANOTHER_WAY) {
    line = line.replace(form, instead);
  }
  for (const [phrase, word] of PHRASES_IN_A_LINE) {
    line = line.replaceAll(phrase, word);
  }
  const added = [
    ...(ASKS_SPARK_TO_ACT.test(line) ? ["spark"] : []),
    ...(ASKS_FOR_A_MEANING.some((form) => form.test(line)) ? [MEANING] : []),
    ...(ASKS_WHO_DID_IT.test(line) ? [WHO_DID_IT] : []),
  ];
  const kept = line
    .split(" ")
    .filter((word) => word !== "" && !EMPTY_WORDS.has(word) && !saysHow(word))
    .map((word) => ours(helpStem(word)));
  return [...new Set([...kept, ...added])];
}
