# ADR 0034: Playwright and axe for the end-to-end tests

- **Status:** Accepted
- **Date:** 2026-11-02
- **Amended:** 30 Dec 2026 ([#737](https://github.com/xiu2809xiu-rgb/orderpilot/issues/737)): axe has to judge every word (decisions 6 and 9).
- **Story:** P-14, end-to-end smoke (issue 29)

## Context

Prompt 004, section 8, asks for a browser test of every CRUD screen: an allowed role creates, edits and voids a record, and a role without the permission sees no button and is refused by the server with a 403. Prompt 003's walk, which Richie uses to judge a screen, also has to become a test that runs on every pull request instead of a script on one laptop.

So the tests need a real browser, real sessions, plain HTTP calls to the API beside the browser, and an accessibility check of WCAG 2.2 AA. They run against the compose stack P-13 built (ADR 0031), because that is what a person opens.

## Decision

1. **`@playwright/test` 1.64.1 and `@axe-core/playwright` 4.14.0**, pinned exactly in a new workspace package, `apps/e2e`. Both are older than `minimumReleaseAge` and pass `trustPolicy`, and neither has an install script. axe-core itself stays at 4.14.0, the version the web app's component tests already use, so the two levels report the same rules.
2. **Chromium only for now.** Chrome and Edge are built on it, and one browser keeps the CI job short. Firefox and WebKit are one project each in `playwright.config.ts` when a story needs them.
3. **The tests run against a stack that is already up**, and start nothing: the compose stack on `STACK_WEB_PORT` by default, or whatever `E2E_BASE_URL` names. The root `pnpm e2e` runs them.
4. **Real sessions through the demo route.** A global setup signs in once as each of the nine roles and stores the cookies in `apps/e2e/.auth/` (ignored by Git). A stored session is reused for ten minutes, less than the access token's fifteen, so a test never makes the web app refresh: two tests refreshing the same stored token at once would be a reuse, which ends the sign-in by design (ADR 0012). A test that signs out takes a sign-in of its own.
5. **The server side of a refusal never goes through the page.** `expectRefused` sends the request with Playwright's HTTP client, the role's cookies and its CSRF token, and checks the 403, the `FORBIDDEN` code and that the trace id is the request id it sent.
6. **One page check holds the walk's rules.** `checkPage` fails on a console error, a CSP violation, a response of 500 or more, a 403 from the API, text written for developers, a translation key, a sideways scroll at 1440 by 900 or 390 by 844, and what axe finds by its rules for WCAG 2.0, 2.1 and 2.2 at levels A and AA, or leaves unjudged (decision 9). It lists every problem in one failure. Motion is reduced for the whole run, because axe misreads content that is still fading in.
7. **The analytics card is answered** ("denied") before each page loads, as a returning person would have done. A test of the card sets `consent: "unset"`.
8. **CI: one job, "End-to-end smoke", in `ci.yml`.** It loads MinIO from P-13's cache, builds the app images once in the background while pnpm and Chromium install, raises the two rate limits for the run (compose now passes `RATE_LIMIT_MAX_REQUESTS` and `AUTH_RATE_LIMIT_MAX_REQUESTS` through), and keeps the report and traces only when something fails. Traces are recorded on the first retry only, as the earlier lessons advise.
9. **Every word has to be judged, and silence is a fault** ([#737](https://github.com/xiu2809xiu-rgb/orderpilot/issues/737)). axe finds pale words only where it can tell what stands behind them. Where something lies over words, or they stand on a picture or a gradient, it answers "incomplete". Of words that are out of sight in a box it may say nothing at all. We read only what it found, so the tests stayed green while most words in lists, side panels and dialogs, and those below the first screen, were never judged. In the list of orders axe judged 45 pieces of text, and 275 once nothing lay over them. Now one function runs axe for every browser test (`apps/e2e/src/axe.ts`), and a lint rule refuses the package in any other file there. It clears the view first (`clear-view.ts`): what lies over words or behind them on purpose is away, words in the clear room that a small button has for a finger come in front of it, what stays in place goes back among its neighbours, and a box that scrolls goes to its start and gets the plain colour that shows through it. What hides words around such a box goes on cutting them off, but in a way that axe does not take for hiding, and axe is told that the window has no end. It counts the words itself (`judged-words.ts`), and fails on what axe finds, cannot judge or says nothing of. It leaves the page as it was. What is away, and what comes in front, stands on short lists there, each entry with the test that measures what it does to the words, or the reason why it does nothing to them. The rest it finds by itself. Three things that axe leaves to a person are decided in the function, each with its reason: words drawn in a gradient, the marks over a document's page, and an open dropdown with more entries than fit. While a menu or a dropdown is open, one rule is off (`aria-hidden-focus`): it objects to the page behind it, as it does for no open dialog.

Alternatives considered:

| Option                                  | Why not                                                                                                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Cypress                                 | Its runner lives inside the page, so the plain HTTP calls of point 5 and several sessions at once are awkward                             |
| Playwright in `apps/web`                | The web app's tests run without a stack in `pnpm test`. A separate package keeps `pnpm test` stack-free and the browser download optional |
| Starting the stack from the config      | `webServer` would start a second stack beside the one a person already runs, and on CI the stack is built before the tests                |
| Reading axe's "incomplete" answers too  | It says nothing of words that are out of sight, so a table wider than its box would still pass                                            |
| A window as tall as the page            | It closes an open list and moves what hangs at the window's foot, and it showed not one word more in about sixty states of the live site  |
| Measuring the pixels behind every word  | Slow, and wrong at a letter's own edges. It is used only where nothing else can judge: the words on the lights of the sign-in page        |
| A sign-in through the form in each test | Nine roles times every test is slow, and the rate limit refuses it; the demo route is what the sign-in page's buttons call anyway         |

## Consequences

- A word on a gradient, under something else or without a plain colour behind it fails a test. Give it one plain colour. When a layer has to lie there, it goes on the list in `clear-view.ts`, with a test that measures what it does to the words.
- axe never judges a sign without a letter or a digit, such as the star of a required field, nor what cannot be used now, such as a button that is switched off. It sees the light of the pointer only where a test rests the pointer, and the dark theme only where a test asks for it. `tokens.test.ts` measures the pairs of colours in both themes.
- `pnpm test` stays free of the browser and the stack. The end-to-end tests run with `pnpm e2e`, and in CI as their own required check.
- Every CRUD story from P-49 on adds `apps/e2e/tests/<screen>.spec.ts`, written as CONTRIBUTING.md shows.
- The smoke test's pages are data in `apps/e2e/src/roles.ts`, so P-39 extends the list in one place.
- The scratchpad walk's warnings (row heights, clipped text, tiles with only a dash) are not failures here. They stay a person's judgement in the walk.
