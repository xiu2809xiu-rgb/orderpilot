# Dictation in five languages (#587)

Taken on 17 Dec 2026 from a Docker build of the branch `feat/area1-dictation-languages` at commit 107d6113 (the `api` and `web` images, at http://localhost:4472, on fresh data with every migration applied and the seed run, with the mock AI). Playwright drove Edge headless at 1440 by 900 and, with touch, at 390 by 844, with reduced motion, as Support. JPEG at quality 85.

A headless browser has no microphone and no speech service, so a stand-in recogniser took the browser's place, as the end-to-end test does: it answers in the language it is given, and refuses Tamil with `language-not-supported` so that those words can be seen. Real recognition in each language is Richie's run in Chrome and Edge.

| Picture                | What it shows                                                                            | Light                                           | Dark                                          |
| ---------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------- |
| The picker             | "Dictation language" under the field, English chosen; the field keeps its full width     | [light](after-picker-english-1440-light.jpg)    | [dark](after-picker-english-1440-dark.jpg)    |
| Before the first use   | Chinese chosen; the notice about the browser's speech service, shown once                | [light](after-notice-chinese-1440-light.jpg)    | [dark](after-notice-chinese-1440-dark.jpg)    |
| A Chinese question     | The words in the field, nothing sent until Enter                                         | [light](after-dictated-chinese-1440-light.jpg)  | [dark](after-dictated-chinese-1440-dark.jpg)  |
| A language not offered | Tamil refused by this browser: the plain words, and the picker to go back to English     | [light](after-tamil-not-offered-1440-light.jpg) | [dark](after-tamil-not-offered-1440-dark.jpg) |
| On a phone             | Hindi chosen at 390 px; the field keeps its width and the status line names the language | [light](after-picker-hindi-390-light.jpg)       | [dark](after-picker-hindi-390-dark.jpg)       |

The same script measured the closed picker with each language chosen: 中文, Bahasa Melayu, தமிழ் and हिन्दी each fit its 110 px box (scroll width equal to client width), and Edge on Windows drew all three scripts.
