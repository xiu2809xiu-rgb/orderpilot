# ADR 0062: A day-night switch replaces the theme menu

- **Status:** Accepted on 26 Dec 2026: Richie asked for the recommendation to be followed on each open question.
- **Date:** 2026-11-22
- **Amended:** 1 Jan 2027 ([#689](https://github.com/xiu2809xiu-rgb/orderpilot/issues/689)): decisions 2 to 5 and the consequences are written anew, because the switch is our own work now. The old decision 2 let the bundle's code into a private repository without a licence, on the condition that its author was asked before the repository went public. It has been public since [ADR 0083](0083-the-repository-is-public-again.md), and the author was not asked.
- **Story:** [#356](https://github.com/xiu2809xiu-rgb/orderpilot/issues/356)

## Context

The theme control was a menu behind a sun or moon icon, with three choices: Light, Dark and System. It sat in three places: the top bar from 640 px, the foot of the phone menu, and the corner of the sign-in page.

On 22 Nov Richie asked to replace it with the Pixel Day-Night Toggle, a component he found in a post by kaolti on X (https://x.com/kaolti/status/2119151022014894260) and supplied as a bundle of five files: a React wrapper (18 lines), an engine (832 lines of JavaScript, with a WebGL2 glass shader, a 2D canvas fallback, the pixel moon and sun, the springs, drag and fling, and a click sound), its type declaration, a generic shadow-DOM runtime (169 lines) and a README. The bundle states no licence.

The bundle draws a fixed 720 x 540 scene, scaled by a CSS transform, with its own background. The bar's controls are 36 px high (44 px on a touch screen) and sit on the app's own ground. At 36 px the toggle's track is 69 x 36 px, and one pixel cell of its moon is about 0.9 CSS px.

## Decision

1. **A two-way switch replaces the Light, Dark and System menu,** in all three places. On is the light theme (the sun) and off is the dark theme (the moon). It shows the theme that is on the page, so under System it shows what the device gives, and it follows a change made in Settings, in the command palette or on the device, with no sound and without choosing again. A person who uses it chooses Light or Dark. System stays in Settings, Appearance, as "Match my device". The new theme still opens from the switch, as the menu's choice did, because `setPreference` reads the last press.
2. **The switch is our own drawing and our own code.** From 22 Nov to 1 Jan it was the bundle's code, split up and turned into strict TypeScript. One reader of those files then wrote down in plain words what the switch does. The new one was drawn and written from that, from our own tests and from our own pictures of the old one, without opening the old files or the supplied ones. A script compared them afterwards: what they share is the colour white, a few small round numbers and ordinary code for a button and its pointer. The idea is still the design's, so the header of `DayNightSwitch.tsx` names the Pixel Day-Night Toggle by Zsolt Kacso and the post. The switch works as before and looks different: a small sky instead of pixels and glass.
3. **One number draws all of it.** `--dn-day`, registered with `@property`, is 1 by day and 0 by night. `dayNightSwitch.css` works out every colour and place of one small SVG (`SkyPicture.tsx`) from it. It glides from the one to the other in 320 ms, a little past its end and back, and changes at once for a person who asked for less motion. There is no canvas, no WebGL and no file that loads later, so nothing needs a fallback.
   - `DayNightSwitch.tsx` is a native `<button type="button" role="switch">` with `aria-checked` and a name. It shows the `checked` it is given and keeps no state of its own.
   - Its height is the bar's `--bar-ctl` (36 px, and 44 px on a touch screen). It is 69 wide for each 36 high, as the old one was.
   - The sky has colours of its own. The design tokens change with the theme all at once, and this picture passes through every shade between day and night.
4. **The knob can be dragged** (`useKnobDrag.ts`, `knobDrag.ts`). A press becomes a drag after more than 4 px sideways. From then on the knob moves with the pointer, and gives a little when it is pulled past an end. Let go, it goes to the nearer side, or to the side it was thrown to at 0.5 px per ms or faster. A press that slides off the switch is taken back, as with any button. After a drag the knob waits up to half a second for the theme, which changes inside a view transition a few frames later. A finger that moves up or down still scrolls the page.
5. **The sound is kept, on by default.** Two soft notes, up a fifth for the day and down a fifth for the night. They play only for a person's own press, key or drag (the browser's `isTrusted` flag), never for a change from elsewhere, and the `sound` prop turns them off. The sound device is held only while they sound.

## Consequences

- The menu's three choices are two. Someone who wants to follow the device sets System in Settings, Appearance. A person who switches under System leaves it: the choice becomes Light or Dark.
- Whoever knows the old switch sees another one. The pictures [before](../design/screenshots/platform/pixel-theme-switch/README.md) and [after](../design/screenshots/area-1/day-night-switch/README.md) are kept.
- The old day track stood out from the light bar at about 1.3:1. The new switch has the edge of a form field, which stands out from the page's ground and from a card at 3.4:1 or more in both themes.
- In a Windows contrast theme the switch keeps an edge in that theme's text colour, its knob, the sun and the moon. The cloud or the stars can vanish into the ground. This was seen in Chromium's emulation of such a theme, not on Windows itself.
- The old engine was a file of about 9 KB (gzip) that loaded later. The new switch loads with the page and costs the first load about 1.5 KB. Two other parts left the first load for it: the notices of area 4 in the bell, which now come after the page and only for a person who decides approvals, and the part of the picture contract that only the pictures' own pages use.
- On the sign-in page the switch stands in the middle of the bar. Since the client's logo made that bar higher it had stood above its middle, by 5 px with a mouse and by 1 px on a touch screen (#689).
- The old files stay in the history of this public repository. Taking them out would mean rewriting `main`, and we never force push.
- It was tried in Chromium, with a mouse, with keys and with an emulated finger. It was not tried in Firefox, in Safari or with a real finger.
