# The page frame, before and after (#541, part A)

Taken on 17 Dec 2026 from two Docker builds (the `api` and `web` images, at http://localhost:4472, one build at a time, on fresh data with every migration applied and the seed run). Playwright drove the installed Microsoft Edge, headless, with reduced motion. The viewer is Support, signed in through the demo.

- **Before:** `main` at commit 5264f536.
- **After:** the branch `feat/area1-page-frame` at commit 2cfe86ed, which is 5264f536 plus five commits that change only `apps/web`, an end-to-end spec and docs.
- Sizes: 1440 by 900 in light and dark, and 390 by 844 in light with touch. Every picture is the visible window, not the whole page.

## Pictures

| Group       | What it shows                                                                                                                                      | Before                                                                                                                             | After                                                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| list-end    | Orders, scrolled to the bottom: the last row and the "Synthetic demo data" line, now the end of the page's own scroll.                             | [1440 light](before-list-end-1440-light.png), [dark](before-list-end-1440-dark.png), [390](before-list-end-390-light.png)          | [1440 light](after-list-end-1440-light.png), [dark](after-list-end-1440-dark.png), [390](after-list-end-390-light.png)          |
| one-record  | One order (SO-0110) open, in a fresh session: no tab strip after.                                                                                  | [1440 light](before-one-record-1440-light.png), [dark](before-one-record-1440-dark.png), [390](before-one-record-390-light.png)    | [1440 light](after-one-record-1440-light.png), [dark](after-one-record-1440-dark.png), [390](after-one-record-390-light.png)    |
| two-records | A second order (SO-0111) opened after the first: the strip, before and after.                                                                      | [1440 light](before-two-records-1440-light.png), [dark](before-two-records-1440-dark.png), [390](before-two-records-390-light.png) | [1440 light](after-two-records-1440-light.png), [dark](after-two-records-1440-dark.png), [390](after-two-records-390-light.png) |
| error       | The Orders list when its call answers 500 with the API's error envelope (code INTERNAL_ERROR, a trace id), held in the browser by a route handler. | [1440 light](before-error-1440-light.png), [dark](before-error-1440-dark.png), [390](before-error-390-light.png)                   | [1440 light](after-error-1440-light.png), [dark](after-error-1440-dark.png), [390](after-error-390-light.png)                   |

## Not shown, and why

- **One left edge (point 5 of the issue).** A first version put the title on the cards' text edge. Its pictures showed the Orders title moved 25 px off the toolbar and table frame it lined up with, a wider checkbox column that wrapped customer names, and a title inset 24 px past the cards on the phone. It was left out of this pull request; the pull request asks which edge to use.
- Every page other than Orders and an order: the rest use the same frame.
- Dark on the phone: the 390 pictures show the layout, and the 1440 dark pictures show the colours.
- The whole length of a page: each picture is the window, since that is what a person sees.
- The data and the demo line are synthetic ("Synthetic demo data").
