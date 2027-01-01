# ADR 0139: The first page comes before what the shell fetches ahead

- **Status:** Accepted
- **Date:** 2027-01-01
- **Story:** [#822](https://github.com/xiu2809xiu-rgb/orderpilot/issues/822)
- **Builds on:** [ADR 0035](0035-the-shell-loads-its-overlays-after-the-first-paint.md) (what the shell fetches ahead, so that a press does not wait) and [ADR 0137](0137-the-first-load-comes-in-two-files.md) (the first load itself).

## Context

After the first load a page still fetches its own part, its words and its data. On a slow network each step that waits for the one before costs the network's delay again. One visit of Home and one of the sign-in page on Slow 4G, taken apart file by file, showed three waits that nobody needed:

- **An idle moment came in the middle of the wait.** The shell fetched its menus, the palette, the window for an ended session, the availability pill and Spark's orb as soon as the browser was idle (ADR 0035). A browser that waits for the network is idle. So 33 files with 101 KB came down the line together with Home's own part, and nobody had asked for them yet.
- **The eleventh file of words waited for the first ten.** The shell asks for eleven at once, and i18next reads ten at a time. The last one was asked for 0.6 s after the others, and the shell is not drawn without it.
- **A page asked for its words only when its part was there.** The sign-in page then waited for its words, and only after them asked the server which ways in there are.

## Decisions

1. **What the shell fetches ahead waits until the page is there.** A page's placeholder (`RouteSkeleton`) says for as long as it is on the screen that a page is on its way. When it has gone, the shell waits for an idle moment, as before, and fetches the rest (`lib/pageWait.ts`). No page has to say anything. A page that fails ends the wait too, because the error takes the placeholder's place.
2. **Whoever asks earlier gets it then.** Control K, a press on a menu, on the bell or on Spark, Tab and Enter, and a session that ends fetch their part at that moment. The theme switch has no later part. One thing is different: while the page is on its way, neither the pointer over Spark's button nor the focus on it prepares the orb. A press brings it with the panel.
3. **Nothing waits longer than 30 seconds.** A page that does not come, because the server gives no answer, must not hold the menus back for ever. Behind the same web servers as the live site has, the longest placeholder stood for 13.5 s, on the slowest of Chromium's own settings (3G), and 30 s are more than twice that. Ten seconds were tried first and were too short: over plain HTTP the wait was over before most pages were there, and the rest came between again. A long wait costs little, because of decision 2.
4. **Words and questions go out with the part that they belong to.** The shell asks for all its files of words at once. Home's words are asked for together with Home's part, from one list that both use (`homeWords.ts`). The sign-in page's words and its question are asked for together with its part, and the page takes that answer and does not ask again. For somebody who is signed in neither is asked for, because the page sends them Home.

What belongs to the page that is open does not wait: the live updates, the strip of open records, the names of the buttons, the gliding highlight of the menu, the fading of the grey blocks and the analytics start as before.

## What was measured

Three production images stood side by side behind the live site's own nginx and Caddy, on one of GitHub's machines ([run 53106816349](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/53106816349)): `main` before #818, `main` with #818 alone, and the app with this change. None of them held #825 yet. Chromium visited them in turn, with an empty cache each time. The table of ADR 0137 came from another round on another machine, so its seconds cannot be set beside these. The figures are the middle of seven visits, and of five with the slower processor. "Can be used" means that the first role's button can be pressed on the sign-in page, and that the task in hand stands on Home.

| Page    | Network (Chromium's own settings)      | Before #818 | With #818 | Now    |
| ------- | -------------------------------------- | ----------- | --------- | ------ |
| Sign-in | Slow 4G                                | 6.22 s      | 5.88 s    | 4.19 s |
| Home    | Slow 4G                                | 8.53 s      | 7.69 s    | 6.32 s |
| Sign-in | Fast 4G                                | 2.17 s      | 2.10 s    | 1.04 s |
| Home    | Fast 4G                                | 2.15 s      | 2.09 s    | 1.70 s |
| Sign-in | Fast 4G, a processor four times slower | 2.97 s      | 2.80 s    | 1.35 s |
| Home    | Fast 4G, a processor four times slower | 2.84 s      | 2.67 s    | 2.21 s |

- **Nothing got smaller.** On Slow 4G Home can be used after 92 requests and 361 KB of script, in place of 124 and 460. In the end it is as much as before. The first load is 0.6 KB larger: 233.7 KB, of the 250 that are allowed.
- **On a fast network the sign-in page gains more than its requests explain.** GitHub's machine has no graphics card, so its processor draws the moving ground of that page, and the ground used to start before the ways in were there. On a computer with a graphics card less is to be expected.
- **Other pages gain as well.** Orders, an order, Upload, Documents, New order and Items were opened by their address. On Slow 4G their placeholder came 0.4 s earlier and stood for 2.7 to 3.3 s, in place of 3.0 to 3.7. On 3G it came 1.4 s earlier and stood for 9.8 to 12.0 s, in place of 10.9 to 13.5.
- **The look is the same.** Of 450 pairs of pictures of both builds, compared as for #818, 444 are equal in every point. In the others 6 to 56 points at round corners differ by 1 of 255 levels, among them the sign-in page in both themes. The build before, compared with itself, gave 447.

How long a press waits while Home is on its way was measured in a round of its own, with `main` as it held #818 and #825 as the build before ([run 53114106049](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/53114106049)). On Slow 4G Home can be used 2.3 s after the shell is drawn, where it took 3.3 s. The figures are the middle of seven visits, each with an empty cache and one press.

| Pressed after the shell was drawn | 0.2 s | 1 s   | 1.5 s | 2 s   | 2.5 s |
| --------------------------------- | ----- | ----- | ----- | ----- | ----- |
| The palette, before               | 2.8 s | 1.8 s | 1.3 s | 0.8 s | 1.3 s |
| The palette, now                  | 1.8 s | 1.8 s | 1.8 s | 1.3 s | 0.8 s |
| The account menu, before          | 1.8 s | 0.8 s | 0.1 s | 0.1 s | 0.1 s |
| The account menu, now             | 1.3 s | 0.8 s | 1.3 s | 0.8 s | 0.1 s |

## The order of the style files

Where two rules weigh the same, the style file that came last wins (ADR 0137), so a change of the order can change the look.

- **No part asks for other style files than before, or in another order.** All 105 later parts were compared with those of `main`, and no pair of rules can change places, whichever pages were open before. Against `main` before #818 the order differs as #818 left it, and this change adds nothing.
- **Two of the parts that wait bring a style file:** the availability pill and the window for an ended session. These can now come after a file that the page itself fetches later. In 25 pairs of rules that weigh the same and set the same property, this decides which one comes last. Each pair has a rule of the pill on one side and a rule for another part of the app on the other. None of them meets on one element, because the pill's elements stand only in the pill.

## Consequences

- For a moment after the page is there, what is fetched ahead may still be on its way. On Slow 4G the last of it, Spark's orb, came 0.7 s after Home could be used, on Fast 4G 0.1 s. Whoever presses in that moment waits for the rest of it.
- **Just before the page is there, a press waits longer than it did.** Its part was on its way already, and now it is fetched at the press: on Slow 4G up to 1.2 s longer for the account menu. Right after the shell a press is answered sooner. That is the price of decision 1, because the page is what everybody waits for. A mouse shortens it, since a menu's part is fetched as soon as the pointer comes over its button.
- The wait ends with the placeholder, not with the page's data. Home's questions to the server and what is fetched ahead go out at the same time.
- Somebody whose session ended while they were away has no head start on the sign-in page. Their browser still holds a cookie of the session, and only the server's answer says that it is over.
- Whatever the shell fetches ahead from now on goes through `afterThePage`. `whenIdle` is for what belongs to the page that is open.

## Alternatives rejected

- **A mark inside each page that says the page is there.** A page that forgets it would hold the rest back until the time is over.
- **Nothing fetched ahead.** Every first press on a menu would wait for the network.
- **The menus alone without a wait.** The part of the account menu is 36 KB. A Slow 4G line needs 0.2 s for that, and the page would wait for it again.
- **Waiting for the page's data as well.** Each page asks for its own, and some go on asking, so each would have to say when it has enough.
- **A lower priority for what is fetched ahead.** An `import()` cannot say how urgent it is.
