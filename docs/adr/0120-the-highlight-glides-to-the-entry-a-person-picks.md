# ADR 0120: The highlight glides to the entry a person picks

- **Status:** Accepted for [#729](https://github.com/xiu2809xiu-rgb/orderpilot/issues/729). That the highlight of a tab glides, and that less motion is respected, is Richie's, of 27 Dec 2026.
- **Date:** 2026-12-29
- **Story:** #729 (area 1, M1), its first of five pull requests. The others are for saving, for long waits, for what fills in and for the steps that are hard to undo. It leaves the look of the tabs and of the menus as it is.

## Context

When a person picked a tab or a page, the highlight went out in one place and came on in another at the same moment. The eye had to look for it again, most of all in the side menu, where the page beside it changes too. Our rules already say that something that moves from one place to another does so on a spring, and that a table or a form in use never moves.

## Decision

1. **The highlight glides from the entry a person leaves to the one they pick.** It does so in the strips that stay on the page while the entry changes: the side menu, every set of tabs (`components/ui/tabs.tsx`), the menu of Settings and the strip of open records.
2. **The picked entry draws it, and only on the way.** The entry draws the highlight with its own `::before`, which starts where the last entry had it. So it ends exactly where that entry stands, also when the strip scrolls or a count comes in meanwhile. At rest every entry has its own look, as before, and nothing depends on the movement.
3. **There is one highlight at a time.** The ground of the entry a person leaves goes at once, and the picked entry gets its own when the highlight is there. Only the words fade.
4. **A second pick sets off from where the highlight is by then,** not from an entry it has not reached.
5. **It moves on the spring of the tokens,** about 380 ms. The place and the size are two animations, because a browser can carry out a change of place while the page is busy drawing what the pick asked for.
6. **With less motion it changes its place at once.** The script asks for the preference, because the style sheet's rule does not reach an animation that a script starts.
7. **It loads after the page.** `useGlide` is a ref for the strip, and the rest (`glide.ts`) is a file of its own that comes when the browser is idle. A pick before that changes the highlight at once.

## Consequences

- A new strip gets the glide with one line, `ref={useGlide("aria-current", "page")}`, with the attribute that marks its current entry. That entry has to take its ground and its thin edge from the tokens of every current entry (`--dx-current-bg`, `--dx-current-shadow`), because the glide hides them on the way. The set of tabs has the line already.
- The highlight lies under the words of the entries it passes. For that each strip is a stacking context of its own (`isolation: isolate`), so a menu that opens from inside a strip has to be drawn outside it, as ours are.
- On a phone the side menu closes at the press, so nobody sees its highlight move there.
- The links of the workflow pages (`WorkflowNav`) look like tabs but leave with their page, so theirs does not glide. Choices in a form do not either: they are not places.

## Alternatives rejected

- **A strip that places its highlight with CSS alone (anchor positioning and a transition).** We tried it on a made-up page in Chromium: the highlight then also glides after its entry when only the layout changes, for example when a count comes in, and stands beside it for that time.
- **One moving element behind the entries, in every strip.** It has to be measured again at every change of size, of font and of scroll, and at rest it is only right while that works.
- **The shared layout animation of the `motion` library.** The side menu is in the first load, and the library would come with it.
