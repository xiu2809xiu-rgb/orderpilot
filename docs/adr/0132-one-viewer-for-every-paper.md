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
2. **The page grows inside its frame: 100, 150, 200, 300 and 400 %.** At 100 % it is as wide as its place, as before. At 400 % eight-point print on a phone is about as large as the app's own text. The frame keeps its place and its width, and only the page in it grows, so a phone never scrolls sideways. A frame that scrolls fits on the screen with the row of its controls: where one box scrolls inside another, a person has to see the inner one whole. How much the screen shows is measured from the app's own page, because the strip of open records and a notice take from the window too. In a window narrower than 1,024 px the frame is no taller than 70 % of it either, so that a finger finds the screen's own scrolling beside it.
3. **The room decides how the parts stand, and not the window.** The side menu and a scroll bar take from the room: in a window of 1,024 px the page beside its fields was 187 px wide, and its controls lay under one another. The paper and its fields stand beside each other where both get 24 rem or more, and under each other where they do not, as on a phone. Beside the fields the paper stays in view while they scroll, so a page taller than the screen scrolls in its frame at 100 % too: a field near its foot could not come into sight otherwise. The frame is a stop for Tab only while it scrolls.
4. **What a person looks at stays in view.** When the page gets another size, the field or the line that they chose last, or else what was there, stays in the middle of the part of the frame that is on the screen. That holds for a new window too, as when a phone is turned, and the screen comes along when the place was in sight. Two things are left alone: a page that nobody moved stays at its top, and the screen does not move while somebody types. The size stays when the page turns, and the new page starts at its top. Somebody far down a page taller than the window is taken back to the top of the frame when they make it larger by a key, or turn it beside the small pages. Where the top of the frame is in sight, the screen does not move, but for one case: back at 100 %, where nothing scrolls in the frame, it goes to the place that was looked at.
5. **A page that grows is never empty in between.** The first drawing stands, stretched, until the sharp one is whole and takes its place in one step. If the second drawing fails, the first one stays, because a page that can be read is worth more than a message that it could be sharper. This is asked for by the viewer (`keep`), so Spark's preview, which uses the same drawing code, is as it was.
6. **Two or more pages have small pages to choose from,** at the left of the page where it keeps 24 rem beside them, and in a row under it where it does not. ADR 0077 refused a row of buttons, because twenty pages would be twenty stops for Tab. This is one stop: a radio group in which the arrows, Home and End turn the page, and which ends at the first and the last. Beside the page they are never taller than the window and stay on the screen while a person moves down a tall page, and a key brings the small page that it turns to into view. A small page is drawn once it can be seen, one after another, and after the page itself. One that cannot be drawn stays white with its number, which still turns to it. They stay where they are while a person turns from an upright page to a lying one, because every page gets the room of the tallest. On a phone, Previous and Next leave: the small pages stand right under the page there.
7. **`+`, `-` and `0` work while the focus is in the viewer, and nowhere else** (WCAG 2.1.4), and not in a text that somebody types there. With Ctrl, Alt or Command a key is the browser's own, on the small pages too. They are not in the app's list of shortcuts, which holds keys that work everywhere. The help guide names them.
8. **What a finger does stays the browser's.** Two fingers enlarge the whole screen, as on any page. One finger moves the page in its frame, and at the end of the frame the screen moves on. There is no touch code and no `touch-action`. Only a drag past the left or the right edge ends at the frame, so that it does not become the browser's "back".
9. **Two lines stand over the fields:** how many were found and how many are still to check, the same number as over the list, and that nothing is confirmed, for as long as nobody has decided anything. That a decision is saved as soon as it is made is said from the first one on, for fewer words before it. What the reader noted follows only when there is something. How much text there was, who read the fields, and that the confidence is not a measured accuracy stand behind "How this was read".
10. **How many pieces of text a page has is told only to somebody who cannot see the page.** What a person has to know stays on the screen: a page without text, and boxes that a model placed.
11. **Somebody who listens hears each thing once.** A small page says its own number, so the line over the page is silent then, and it speaks when Previous or Next turned the page, where the focus stays on the button. The button of the size says the size while it has the focus, and the status says it otherwise. That a page is being drawn is said until the first one stands. It is not written on the page, where the words would flash at every turn.
12. **"Show on page" brings the line into view** once for each press. It only drew the box before, which on a phone could be a screen away. The box is as large as the line where the page was read from its text, and a little larger where a model read it, because a model's places are approximate.

## Consequences

- **The first load is as large as before.** The viewer is in the chunk of the Upload page, and pdf.js still loads with the first page that is drawn.
- **Memory.** A canvas holds at most 16,777,216 pixels (ADR 0077), which is 67 MB. Two stand for the moment of a change, and the spare one is given back at once.
- **A photo or a scan grows in the same way.** The browser enlarges its own pixels, so it is as sharp as it was taken. It has one page and no small ones.
- **A spreadsheet or a CSV has no page to look closer at.** It keeps its counts (ADR 0082).
- **Other browsers.** The tests that run for every change use Chromium (ADR 0034). On 1 Jan 2027 the viewer's tests for a laptop were also run in Firefox and in WebKit, the engine of Safari, and passed in both. Those for a finger ran in Chromium only, which plays one. Safari itself and a real phone were not tried.

## Alternatives rejected

- **A viewer over the whole screen.** The fields and the page belong side by side, and on a phone two fingers do that already.
- **Our own pinch.** It would take the browser's zoom away from the people who need it most (WCAG 1.4.4), and fight the screen's own scrolling.
- **The viewer that comes with pdf.js.** It builds a text layer, which would put the words of an untrusted file on the page (ADR 0077, decision 11), and brings its own look.
- **Any size, by a slider.** Each size is a new drawing, and five steps reach every print.
- **All pages in one long scroll.** Twenty pages would be twenty canvases of 10 MB, and the fields belong to one page at a time.
