# The page's scroller by keyboard (#436)

Taken on 10 Dec 2026 from a Docker build of the branch `fix/area1-main-scroller-keyboard` at commit 62433d80 (the `api` and `web` images, at http://localhost:4472, on freshly seeded data with every migration applied), with Playwright driving the installed Microsoft Edge, headless, with reduced motion. The viewer is Management, on the KPIs page. Its data was held back, so the page showed its loading shape: a scroller that scrolls and holds nothing that Tab reaches.

| Group              | What it shows                                                                                                                                                                                                                                               | Files                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| ring               | At 390 px with touch. Tab was pressed until the focus reached the page's scroller (7 presses). The 2 px ring round the content area shows where the focus is.                                                                                               | [390 light](ring-390-light.png), [390 dark](ring-390-dark.png)                             |
| ring-after-content | The same page after the data was let through. The content came while the focus was on the scroller: the focus and the ring stayed. The scroller now holds a control that Tab reaches, so it is no longer a tab stop itself.                                 | [390 light](ring-after-content-390-light.png), [390 dark](ring-after-content-390-dark.png) |
| tabbed             | At 1440 px with a mouse. Tab was pressed until the focus reached the scroller (19 presses), then PageDown scrolled it by 54 px, which is why the page's title is out of view. The ring shows round the content area, beside the side panel and the top bar. | [1440 light](tabbed-1440-light.png)                                                        |

## Not shown, and why

- A focus put on the scroller by a script shows no ring: after the skip link, and after a page change by keyboard. A picture of that is the page without a ring, so the browser check measured the outline instead, in light and dark.
- A switch to another window and back keeps the ring. The unit tests hold that case; the browser check did not switch windows.
- The 1440 group is in light only. The ring's colour in dark is the one in the 390 dark pictures.
