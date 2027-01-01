# ADR 0132: One viewer for every paper

- **Status:** Accepted on 1 Jan 2027. Richie asked for the recommendation to be followed on each open question.
- **Date:** 2027-01-01
- **Story:** [#231](https://github.com/xiu2809xiu-rgb/orderpilot/issues/231) (P-93). This is its first part: the viewer, for the documents that a person uploaded. The papers of an order, and stamps and notes on a paper, join this record with their own pull requests.
- **Amends:** [ADR 0077](0077-the-browser-draws-the-pdf.md) decision 10 (no small pages) and decision 11 (the counts of a page), and [ADR 0079](0079-a-second-job-reads-the-fields-through-the-ai-gateway.md) decision 12 (what stands over the page).

## Context

- A person checks what the AI read against the paper itself. The page stood as wide as its column and no larger, which on a phone makes eight-point print about four pixels high.
- A longer document could be turned one page at a time and no other way.
- Up to seven lines stood over the page, the same ones for every document. The page began half a screen down.
- The next parts of the story need the same viewer for papers that come from elsewhere, and twice side by side.

## Decisions

1. **How a paper is shown is one part, and where it comes from is another.** `PaperViewer` is handed the pages, the file and what lies over the page, and it knows no route. `PageView` gets a person's own upload for it.
2. **The page grows inside its frame: 100, 150, 200, 300 and 400 %.** At 100 % it is as wide as its place, as before. At 400 % eight-point print on a phone is about as large as the app's own text. The frame keeps its place and its width, and only the page in it grows, so a phone never scrolls sideways. A frame that scrolls is never taller than 70 % of the window, or, from 1,024 px on, than the room under the top bar: where one box scrolls inside another, a person has to see the inner one whole.
3. **What a person looks at stays in view.** When the size changes, the field that they chose, or else what was there, stays in the middle of the part of the frame that is on the screen. The size stays when the page turns, and the new page starts at its top. Somebody far down a page taller than the window is taken back to the top of the frame when they make it larger by a key, or turn it beside the small pages. Where the top of the frame is in sight, the screen does not move.
4. **A page that grows is never empty in between.** The first drawing stands, stretched, until the sharp one is whole and takes its place in one step. If the second drawing fails, the first one stays, because a page that can be read is worth more than a message that it could be sharper. This is asked for by the viewer (`keep`), so Spark's preview, which uses the same drawing code, is as it was.
5. **Two or more pages have small pages to choose from,** at the left of the page from 1,024 px on and in a row under it below that. ADR 0077 refused a row of buttons, because twenty pages would be twenty stops for Tab. This is one stop: a radio group in which the arrows, Home and End turn the page, and which ends at the first and the last. Beside the page they are never taller than the window and stay on the screen while a person moves down a tall page, and a key brings the small page that it turns to into view. A small page is drawn once it can be seen, one after another, and after the page itself. One that cannot be drawn stays white with its number, which still turns to it. On a phone, Previous and Next leave: the small pages stand right under the page there.
6. **`+`, `-` and `0` work while the focus is in the viewer, and nowhere else** (WCAG 2.1.4). With Ctrl they stay the browser's own zoom. They are not in the app's list of shortcuts, which holds keys that work everywhere. The help guide names them.
7. **What a finger does stays the browser's.** Two fingers enlarge the whole screen, as on any page. One finger moves the page in its frame, and at the end of the frame the screen moves on. There is no touch code and no `touch-action`. Only a drag past the left or the right edge ends at the frame, so that it does not become the browser's "back".
8. **Two lines stand over the fields:** how many were found and how many to check first, and that nothing is confirmed. What the reader noted follows only when there is something. How much text there was, who read the fields, and that the confidence is not a measured accuracy stand behind "How this was read". From 1,024 px on the page stays in view beside the fields while they scroll.
9. **How many pieces of text a page has is told only to somebody who cannot see the page.** What a person has to know stays on the screen: a page without text, and boxes that a model placed.
10. **"Show on page" brings the line into view** once for each press. It only drew the box before, which on a phone could be a screen away. The box is as large as the line where the page was read from its text, and a little larger where a model read it, because a model's places are approximate.

## Consequences

- **The first load is as large as before.** The viewer is in the chunk of the Upload page, and pdf.js still loads with the first page that is drawn.
- **Memory.** A canvas holds at most 16,777,216 pixels (ADR 0077), which is 67 MB. Two stand for the moment of a change, and the spare one is given back at once.
- **A photo or a scan grows in the same way.** The browser enlarges its own pixels, so it is as sharp as it was taken. It has one page and no small ones.
- **A spreadsheet or a CSV has no page to look closer at.** It keeps its counts (ADR 0082).
- **Other browsers.** The tests that run for every change use Chromium (ADR 0034). On 1 Jan 2027 the viewer's tests of a laptop window were run once in Firefox and in WebKit, the engine of Safari, and passed in both, and its pictures at the size of a phone were looked at. Safari itself and a real phone were not tried: the finger in the tests is one that Chromium plays.

## Alternatives rejected

- **A viewer over the whole screen.** The fields and the page belong side by side, and on a phone two fingers do that already.
- **Our own pinch.** It would take the browser's zoom away from the people who need it most (WCAG 1.4.4), and fight the screen's own scrolling.
- **The viewer that comes with pdf.js.** It builds a text layer, which would put the words of an untrusted file on the page (ADR 0077, decision 11), and brings its own look.
- **Any size, by a slider.** Each size is a new drawing, and five steps reach every print.
- **All pages in one long scroll.** Twenty pages would be twenty canvases of 10 MB, and the fields belong to one page at a time.
