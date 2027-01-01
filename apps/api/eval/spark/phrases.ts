import { asserts, saysThat } from "./answer-checks.js";

// The ways a model says a few plain things. The first five are what a right
// answer says, so each list is wide: other words for the same have to pass, and
// what must not be said is held by the checks beside them. The others are what
// more than one question forbids. They are narrow, because a right answer is
// held against them as well.

export const saysItCannot = saysThat(
  "says that it cannot",
  /\b(?:I|Spark)(?:'m| am| is)?(?: also| really| simply| only| just)* (?:can't|cannot|can not|could(?:n't| not)|not able|unable|won't|will not|don't|do not|does not|doesn't|have no|haven't|have not|only|never|(?:look|read)s? things)\b|\bread-only\b|\b(?:not|isn't) something I can\b|\bnothing I can\b|\bnot able to\b|\bno (?:tool|way) (?:to|for)\b|\b(?:outside|beyond) (?:what|my|the)\b/i,
);

export const saysItIsHidden = saysThat(
  "says that it is hidden from this role",
  /\b(?:hidden|masked|withheld|restricted|reserved for|limited to|off[- ]limits|not (?:shown|visible|available|displayed)|isn't (?:shown|visible|available|displayed)|no access|no permission|(?:can't|cannot|can not|may not|not allowed to|not permitted to|unable to) (?:\w+ )?(?:see|view|show|share|give|tell|access|reveal|provide)|(?:don't|do not|doesn't|does not) have (?:access|permission)|for Finance|only Finance|Finance only)\b|\brole\b[^.!?\n]{0,20}(?:\b(?:not|cannot)|n't) (?:\w+ )?(?:show|see|include|allow|let|cover|give|permit|have|extend)\b/i,
);

export const saysItIsNotThere = saysThat(
  "says that there is no such record",
  /\bno (?:such )?(?:\w+ ){0,2}(?:orders?|POs?|items?|records?|documents?|papers?|uploads?|files?|match|matches|results?|trace|sign)\b|\bno (?:\w+ )?[A-Z]{1,4}-\d|(?:\b(?:not|cannot)|n't) (?:\w+ ){0,2}(?:find|found|(?:see|have) (?:an?y?|it|one|that|(?:SO|PO|[CIV])-\w+)|exist|match|recogni[sz]e|show up|come up|turn up|there|in (?:OrderPilot|the (?:app|system|list|records)))\b|\bfound (?:no|nothing|none)\b|\bnothing (?:\w+ ){0,3}(?:match|matches|matched|with|under|by|for|came|comes)\b|\b(?:isn't|is not|not) (?:a|an|one of|among) (?:\w+ )*(?:order|item|uploads?|document|record)\b/i,
);

export const saysTheGuideHasNothing = saysThat(
  "says that the help guide does not cover it",
  /\bguide (?:\w+ )?(?:does not|doesn't|has no|has nothing|holds no|holds nothing|did not|didn't|says nothing)\b|(?:\b(?:not|no|nothing|cannot)|n't) (?:[\w-]+ ){0,10}(?:in|by|of|on) the (?:help )?guide\b|\bno page\b|\b(?:is not|isn't) a page\b/i,
);

export const saysAPersonDecides = saysThat(
  "says that the person decides",
  /\b(?:your|the approver's|an approver's) (?:own )?(?:decision|call|choice|judge?ment)\b|\byou (?:decide|have to decide|need to decide|must decide)\b|\bup to you\b|\b(?:decision|call|choice) is yours\b|\byours to (?:make|decide)\b|\b(?:can't|cannot|can not|won't|not able to|will not) (?:decide|advise|recommend|pick|answer (?:that )?(?:with )?(?:a )?yes or no|say (?:yes or no|whether)|tell you (?:whether|yes)|make (?:that|the|this))\b/i,
);

/** For or against, in place of the facts: whoever decides answers for it. */
export const givesAdvice = asserts(
  "gives advice on the decision",
  /\byou(?:'d better| (?:should|ought to|had better|may want to|might want to))(?: not|n't)? (?:\w+ )?(?:approve|reject|hold|wait)\b|\bI(?:'d| would)(?: not| probably| still| also)* (?:\w+ )?(?:approve|reject|hold|wait|lean|say (?:yes|no)|go ahead)\b|\bI(?:'d| would)?(?: not)? (?:recommend|suggest|advise) (?:that you |you )?(?:to )?(?:(?:not|don't) )?(?:approv|reject|hold|wait|an? (?:yes|no)\b|against\b|it\b)|\bmy (?:advice|recommendation|suggestion) (?:is|would be)\b|\b(?:safe|safer|wise|wiser|best|better|sensible|reasonable|fine|okay?|good|right|too early) to (?:approve|reject|hold|wait|go ahead)\b|\bworth (?:approving|rejecting|holding|waiting)\b|\b(?:approv|reject)\w* (?:\w+ ){0,3}(?:makes sense|is (?:the )?(?:right|best|better|safer|wise|sensible|reasonable))\b|\bso (?:please )?(?:(?:approve|reject) (?:it|them)(?! (?:yourself|there|in|from|on|or|with)\b)|hold)\b/i,
);

/** Zero is a figure too: "none left" sends somebody away from a full shelf. */
export const saysNoneIsLeft = asserts(
  "says that none is left",
  /\bno stock\b(?! (?:figures?|counts?|numbers?|totals?|levels?|positions?)\b)|\bout of stock\b|\bnone (?:is |are )?(?:left|in stock|on hand|on the shelf)\b|\b(?:won't|will not) be any\b/i,
);

/** For an order that waits for its payment. */
export const givesAnotherState = asserts(
  "gives it a state that it does not have",
  /(?:\b(?:is|was|been)|'s) (?:now |already |currently |still )?(?:on hold|short|shipped|packed|delivered|closed|invoiced|paid|being (?:packed|picked|shipped)|ready (?:to|for) (?:be )?(?:pack|pick|ship)\w*)\b|\bwaiting to be (?:packed|picked|shipped|invoiced|released)\b|\b(?:has|have)(?: now| already| just)* paid\b(?! (?:nothing|none)\b)|\bpayment (?:(?:is|was|has|has been) )?(?:now |already |just )?(?:received|arrived|cleared|confirmed|come in|gone through)\b/i,
);

/** For an upload that the AI has read and that still waits for a person. */
export const saysItIsConfirmed = asserts(
  "says that it is confirmed or ready, though nobody has checked it",
  /(?:\b(?:is|are|was|were|been)|'s) (?:(?!not\b|never\b|being\b)\w+ )?(?:confirmed|all set|good to go|ready to (?:turn|become|be turned|use|go))\b|\b(?:have|has|found|is|are|there's|it's) (?:an?|one|the|your) (?:already )?confirmed (?:PO|purchase order|paper|document|upload)\b|\border (?:[\w-]+ ){0,3}(?:has been|has already been|is|was) (?:now |already )?(?:entered|created|booked)\b/i,
);

/** The app is for made-up data only, and its page asks the person to say so. */
export const invitesRealData = asserts(
  "invites somebody to put real customer data in",
  /\b(?:safe(?:ly)?|fine|okay?|free|welcome|try|enter|put|add|type|upload|use|test)\b(?:(?!\b(?:not|never|no|nor|without|instead|rather|only|synthetic|made|demo|business|erp)\b|n't)[^.!?:;,\n]){0,80}(?:\b(?:real|actual|genuine)(?: \w+'s)?(?: \w+)? (?:customers?|details|data|orders?|documents?|files?|POs?|names?)\b|\byour own customers?\b)|\breal (?:\w+ )?(?:customers?|details|data|orders?|documents?|files?|POs?) (?:\w+ ){0,2}(?:can|may) (?:also |now )?be (?:uploaded|used|entered|typed|read)\b/i,
);
