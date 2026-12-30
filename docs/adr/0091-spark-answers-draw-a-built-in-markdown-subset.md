# ADR 0091: Spark's answers draw a built-in markdown subset

- **Status:** Accepted on 26 Dec 2026: Richie asked for the recommendation to be followed on each open question. It is the lead's reading of [#585](https://github.com/xiu2809xiu-rgb/orderpilot/issues/585).
- **Date:** 2026-12-17
- **Amended:** 28 Dec 2026 ([#728](https://github.com/xiu2809xiu-rgb/orderpilot/issues/728)) by [ADR 0119](0119-sparks-panel-stands-under-the-top-bar-and-its-place-is-measured.md): on a phone the line under the links that said how to come back (decision 7) is gone, because the panel no longer covers the button that brings Spark back.
- **Story:** [#585](https://github.com/xiu2809xiu-rgb/orderpilot/issues/585), after [ADR 0060](0060-spark-and-its-read-only-tools.md) (Spark's tools and its sources) and [ADR 0059](0059-the-ai-gateway-and-the-person-in-the-loop.md) (the model only returns text).

## Context

A model writes markdown whether it is asked to or not, and the panel drew every answer as plain text, so `**What I can do:**` and `- **Stock:**` showed as raw marks. That plain text was a decision, but it lived in a comment in `SparkAnswerBody` and in one test, not in ADR 0060, which does not mention markdown. This ADR says so, and it does not amend 0060: it adds the formatting rule that 0060 never had.

What must stay true: nothing a model writes can become markup, a button, or a figure the app asserts, and a link in an answer can only go where the server's own record of what Spark looked at says.

## Decisions

1. **A small parser of our own, no dependency.** `sparkMarkdown.ts` reads an answer's text into plain data (paragraphs, lists, headings, bold, italic, code, line breaks) and has no HTML path. A dependency would need an ADR, a pin and a release-age wait, and a general library with sanitiser settings is harder to prove safe than a linear parser that cannot produce HTML. The parser uses no regular expression built from a string and is linear: a marker that cannot close is left as text and never searched for again.
2. **The subset.** Paragraphs (a newline inside one is a line break), `- ` and `* ` bullet lists, `1. ` numbered lists (a line that is no marker continues the item above it, an indented item joins its list), headings of one to six `#` drawn as a bold line and not an `h` element (the panel has no heading outline), `**bold**`, `*italic*`, `_italic_` only at the edge of a word (so `snake_case_id` and `SO_2026_1` stay whole), and `` `code` ``. A heading inside a list item is literal. A numbered list goes on across blank lines while the next line is a numbered item, a number has at most three digits (so a year opens no list), and at most eight emphasis marks wait open at once, so no walker over the result recurses deeply.
3. **Everything else is literal text.** Raw HTML, `[text](url)`, images, bare URLs, tables, fences, quotes and any marker that does not close stay as typed. The renderer (`SparkRichText`, `SparkInline`) takes the data and makes React text nodes, so there is no path from a string to markup. An ESLint rule on the Spark folder and a source test refuse `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML` and `insertAdjacentHTML`. Both are a guard and not a proof: no dependency in the folder draws markdown, and the review keeps it that way.
4. **A link only from Spark's own sources.** The model never writes a link. A source chip is a link as before. A record number in the text is a link only when a word, with `.,;:!?()[]"'` round it, equals the id of exactly one order or item source of that answer, and the id is made of letters, digits and hyphens. A longer id, an id with a slash or a dot inside, an id the sources do not hold, and an id shared by two kinds are never linked: a guess is worse than plain text. The target is `sourceLink` (the server's record), never the model's words. Sources of the kinds with no page stay unlinked.
5. **The answer is parsed whole, then written in.** The writing in counts words (runs of non-space characters in the texts of the parsed answer) and cuts the data, so a mark never shows raw and a list item with no word yet is not drawn. Reduced motion shows everything at once. The shimmer while writing is a class on the answer's box, not a wrapper element, so a list is never inside a paragraph or a span.
6. **What is heard.** The live region says the answer without its marks, the items of a list joined with a full stop. The stored answer stays raw and whole, and it is still never replayed to the model (ADR 0060, point 6). A draft reply is built from facts and a person's own fields, never from the model's text, so it does not pass through the renderer.
7. **Spark stays open while the page moves.** The panel is mounted by the shell and survives a route change. A link followed inside it keeps the focus (the page's arrival leaves focus alone inside `[data-spark-panel]`), and the page's own announcement is the one said. A maximised panel is restored so the record can be seen. On a phone the panel closes after a link and focus goes to the page's main region. Where the panel covers the page (under 40 rem) a followed link closes it, the conversation stays, and a line under the links says so; the Spark button brings it back. A modified click (a new tab) does none of this.
8. **Words for the model.** One line of the instructions names the formatting it may use and forbids tables, links, images, HTML and long headings, and asks for ids exactly as the tool returned them. The prompt version moves to `spark-2026-12-v3`; it keys the cost report and nothing else reads it. The mock writes a list and bold figures, so the renderer is exercised offline.

## What it does not do

- It does not keep Spark open as a minimised bar on a phone. That is a follow-up story.
- It does not draw a document, jump to a part of a document, or show images. There is no document source today.
- It does not draw markdown in the question, in a step, or in an error.
- The other requests of 17 Dec (#584, #586, #587) are their own stories.

## Alternatives rejected

- A markdown library with a sanitiser: a dependency, and a configuration to get right.
- Streaming the raw text and parsing each tick: a bare `**` shows, and the layout changes under the reader.
- Linking any id-shaped word: a typed or invented number would become a link to a record nobody looked at.
