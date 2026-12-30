# ADR 0119: Spark's panel stands under the top bar, and its place is measured

- **Status:** Accepted for [#728](https://github.com/xiu2809xiu-rgb/orderpilot/issues/728). Where the panel starts, the small orb by the name and the language beside the microphone are Richie's, of 27 Dec 2026.
- **Date:** 2026-12-28
- **Story:** #728 (area 1, M1), its second of two pull requests. It follows the rule of [ADR 0114](0114-each-part-of-a-page-shows-one-main-thing-on-a-plain-ground.md) and moves as the panel of [ADR 0116](0116-an-orders-side-panel-leads-with-its-problem-and-the-list-keeps-one-filters-button.md) does. It changes where the language of [ADR 0088](0088-sparks-dictation.md) stands and how wide its field is.

## Context

On a laptop the panel began 48 px from the top of the window, over the lower part of the top bar, because it still kept room for a preview bar that is long gone. On a phone it covered the whole window, and the bar with it. In the empty panel the orb took 168 px and stood above the questions a person could press. The language of dictation had a row and a label of its own under the field.

## Decision

1. **The panel stands beside the page, under the top bar.** It starts 8 px below the bar, or below the strip of open records where there is one, and ends 12 px from the window's right edge and its foot, level with the end of the bar and the foot of the side menu. On a phone it keeps 12 px on its left too. The bar stays in reach everywhere, so the button that opened Spark also puts it away. The hint of that button goes at the press, because a strip of it would stand between the bar and the panel.
2. **Its place is measured and not written down.** `usePanelPlace` reads where the page's own region begins and where the strip at its foot begins, and tells the style sheet. The bar is 8 px taller on a touch screen, the strip of open records comes and goes under it, and on a first visit the question about analytics stands at the foot, whose two buttons must stay in reach.
3. **It is as calm as the panel of an order.** It has a thin edge and the round corners of a card, comes in from its own edge on the app's spring and leaves a little faster. The glow at its opening is gone. Under reduced motion it is in its place from its first moment. It is not modal: the page beside it is not dimmed and stays usable.
4. **Maximised, it goes from the bar's one end to its other** and leaves the side menu free. The conversation keeps a readable measure in its middle.
5. **The orb is an icon by the name.** The ball is 32 px across, whichever of the three engines of [ADR 0057](0057-sparks-orb-is-prepared-once-and-ahead.md) draws it. An engine keeps a part of its box for its glow, so the box is larger for one than for another. The state of Spark stands under the name, and a new conversation is offered only while there is one to leave.
6. **What a question needs stands in its box.** The words have a line of their own, and under them the language, the microphone and Send share one row. The language is as quiet as the microphone, and it says itself: "English", "Bahasa Melayu". Its field is as wide as its choice, because nothing stands on its left that could move. While dictation cannot be used, neither the language nor the microphone is there. What dictation says stands over the box: under it, each change would push the microphone from under the finger that has to press it again. A language just chosen is said to a screen reader only, because its field shows it.
7. **Fewer words.** One title stands over the suggestions, and the paragraph under it is gone. The field's hint says its name, "Ask Spark". The label and the help about Enter are for a screen reader only. The note at the foot says in two short sentences that Spark is an AI that can be wrong, and that it changes nothing. A conversation in the list says when it was last used, where it said how many messages it holds. On a phone the line under an answer that told how to come back to Spark is gone, because the button that brings it back stays in sight. Two more things left the screen with the old words: that Spark reads only what the person's role may see, and that a person decides and sends. Both hold as before: a tool of Spark reads as the person who asks, and none of them writes or sends anything.

## Consequences

- On a phone the panel is shorter than before by the height of the bar and the gaps round it.
- Nobody sees on the screen that Shift and Enter start a new line. It is what chat fields do everywhere, and a screen reader still says it.
- `SelectMenu` can fit its choice (`fitsChoice`), and the prompt bar can keep its label and its help for a screen reader (`wordsHidden`). Neither changes anything where it is not asked for. The ground, the edge and the focus ring of the prompt bar are those of a form's field now, on the kit page too.
- The hints of Upload and of the task buttons, on Home and on an order's page, follow the same rule: a press with a mouse, a finger or a pen puts them away, and the focus that such a press brings, or gives back when it closes Spark, does not show them again (`useHoverTip`, `aroundAButton`). After a key the focus shows them, as before.
- The panel looks for two boxes that belong to the shell, `#main` and `.dx-dock`. If either is renamed, the panel stands where a laptop's bar ends, and the browser test that measures the panel fails.

## Alternatives rejected

- **A height in the style sheet.** It would be right on a laptop with one record open, and wrong on a touch screen or beside two open records. That is how the old one went wrong.
- **A column that pushes the page aside.** The page would be laid out anew at each opening, and a table would lose more than 400 px of its width.
- **The large orb while there is no conversation, and a small one afterwards.** It stood above the first thing to press, and the head changed its height at the first question.
- **A label over the language.** The field says which language it is, and a label would take back the row that was saved.
