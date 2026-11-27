# Press tilt screenshots

Taken on 27 Nov 2026 from a Docker build of this branch at commit dd340f9e (web image fe7cd33faed5), on the synthetic demo data. Home as Support, in the installed Microsoft Edge driven by Playwright, headless, at 1024 by 768 with touch emulated (`hasTouch`, not a phone). The tile and Button pictures are enlarged three times (with the browser's own smoothing) and the strips two times (without smoothing).

| File                                     | What it shows                                                                                                                                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tile-rest-and-held-light-1024.png`      | The "My tasks" count tile at rest (no transform, no light) and held with a finger near its top-left corner (scale 0.98, tilted 2.4 and -2.7 degrees, light gathered under the finger). Light theme.                             |
| `tile-rest-and-held-dark-1024.png`       | The same two states in the dark theme.                                                                                                                                                                                          |
| `spring-back-strip-light-1024.png`       | Frames of the release, cut from a screencast of Edge (one frame about every 10 ms, so the strip picks the nearest frame to each time shown). The label counts from the first frame that differs from the held one. Light theme. |
| `spring-back-strip-dark-1024.png`        | The same strip in the dark theme.                                                                                                                                                                                               |
| `button-rest-and-pressed-light-1024.png` | The "Upload a PO" Button at rest, and with `:active` forced by the DevTools protocol on a touch screen (scale 0.98, the fill at 80 percent opacity, which reads paler). Light theme.                                            |
| `button-rest-and-pressed-dark-1024.png`  | The same two states in the dark theme.                                                                                                                                                                                          |

## What the pictures cannot show

- **The motion.** A still picture holds one instant. The numbers read from the page while it moved are in the pull request: scale 0.98 and tilt reach their rest values in about 315 ms with 0.006 percent overshoot of the scale, which no one can see, so the release reads as an ease-out with a long tail and not as a bounce.
- **The pale wash in the strip between 20 and 160 ms.** It is the pressed tint. Emulated touch in this browser does not set `:active` while a finger is held, it sets it for about 150 ms after the finger lifts, so the strip shows the tint during the release. On a real touch screen the tint is expected during the hold. This was not seen on a real device.
- **The Button held on touch.** Emulated touch never set `:active` on it at all, so the Button picture forces `:active`. It shows what the CSS does when the state is on, not that a finger turns it on.
- **A real finger, a real touch screen, Safari or Edge on a phone.** None was used.
- **Text sharpness while pressed.** While a card is pressed its text is resampled under the transform and looks a little softer. At rest the face has no transform, and the rest pictures show it sharp.
