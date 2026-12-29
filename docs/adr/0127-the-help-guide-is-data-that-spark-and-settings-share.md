# ADR 0127: The help guide is data that Spark and Settings share, and a browser follows every page of it

- **Status:** Accepted on 30 Dec 2026: Richie asked for the guide on 27 Dec.
- **Date:** 2026-12-30
- **Story:** [#732](https://github.com/xiu2809xiu-rgb/orderpilot/issues/732)
- **Amends:** [ADR 0060](0060-spark-and-its-read-only-tools.md) (one more read-only tool) and [ADR 0108](0108-spark-offers-to-open-a-place-and-the-person-presses.md) (a section of Settings is a place too)

## Context

Richie asked for a help guide that Spark can search for "how do I" questions, showing the page each answer came from. Without one, the offline Mock AI could only say what it cannot do, and a real model would have answered from what it knows of other software: a guess about an app it has never seen.

A guide has a fault of its own. It is wrong as soon as somebody renames a button, and nobody notices until a person looks for a button that is not there. And in an app that is still being built, it is easy to describe what is planned as if it were there.

## Decision

1. **The guide is typed data in the shared package** (`packages/shared/src/help`): 98 pages in eight groups. A page has a title, other ways to ask for it, the roles whose job it is, the place where it is done, at most five steps and a note. The server and the web read the same pages and use the same search. They are not in the web's word files, because the server has none.
2. **The search is a set of rules and no AI.** It takes the words that carry the meaning, brings them to one form, knows which words mean the same here ("supplier" and "vendor") and forgives one slip of a letter. It then holds the question against a page in two ways: how much it and the page's nearest wording say the same, and how usual its words are over all the wordings of that page. The score is the mean of the two. A word counts for more the fewer pages use it, and a word that no page uses speaks against them all. The same question always finds the same page, it costs nothing, nothing is sent anywhere, and it works with the Mock AI.
3. **It learns from how people ask, and that is data too.** Beside its title and its other wordings a page has the questions that were asked for it (`help-asked.ts`, 645 of them). Nobody sees those. When somebody asks something that the guide has and does not find, the question goes in there, and nothing else has to change.
4. **One sure page answers, and otherwise nothing is made up.** From a score of 0.45 a page answers, and another stands beside it only when it is sure as well and comes near the first. Below that, up to three pages that come close are named, and `covered` is false. The Mock AI then gives their titles and no steps. When none comes close, it says that it cannot answer that one.
5. **Spark gets it as a tool, `search_help`,** which reads nobody's data and runs as the person asking. What it returns holds facts only. How to use them stands in the instructions, which are ours: answer from the page that fits, write names as they stand on the screen, never describe a button from memory.
6. **The page is the source of the answer.** It stands under the answer as a chip, "From the help guide", made from what the tool returned and never from the model's words. It opens the page in Settings. Where the thing is done comes as a button (ADR 0108), and the sections of Settings are places now.
7. **For another role's job the answer says whose it is.** The Mock AI then leaves the steps out. A real model gets them, with the word that this person's role does not do it. The roles come from the permissions that OrderPilot sets up. A System admin may change those, so the guide says whose job something is and decides nothing: the server does that at each request.
8. **Told to do something, Spark says that it only looks things up,** and shows how a person does it.
9. **What a word such as SPR means comes from the glossary in Settings,** the same lines, held together by a test.
10. **Settings has the same guide without Spark,** under Help and words: one search field, the subjects folded under it, and one page at a time, each with an address of its own. A search lists at most eight pages that come close, and none that fits less than two fifths as well as the best one. Inside a subject a person's own work stands first.
11. **It describes what is there today.** A thing that OrderPilot cannot do is named only when that is a lasting decision, such as paying a vendor, or when many people will ask for it, such as a map with the trucks on it. Anything else that is planned is "not covered".

## How the guide stays true

Everything on the screen that a page names stands between two pairs of stars, letter by letter.

- A unit test of the web looks up each name in the app's word files.
- A browser test (`apps/e2e/tests/help-guide.spec.ts`) follows every page as a role it is for, and each name has to stand where the page says. A name that takes more than a look, such as the button that lets somebody in again, points to the test that shows it, and that file must hold it. The list of walks is typed by the names of the pages, so a new page does not compile until somebody has walked it.
- A test of the API holds what the guide says that OrderPilot cannot do against the API's own document. When a route with a name that one would expect for it appears, the test fails.

The browser was worth it. Six readers had followed the first 94 pages through the code before, and the first walk still found five that sent people to a word that was not there, because a name can exist in the word files and not on that page.

## How well it finds a page

The questions were made up by AI agents that had not seen the guide, the way people in the app would type them. Other agents that had read the guide said which page answers each. Several sets were made one after the other, and each improved the search, so only the last one says how it does on questions it has not read. It was measured once, before anything was changed for it:

| Questions                 | Right at once | Not sure | A wrong page |
| ------------------------- | ------------- | -------- | ------------ |
| 84 that the guide covers  | 68            | 10       | 6            |
| 15 that it does not cover | -             | 14       | 1            |

"Not sure" is an answer that gives no steps and names at most the pages that come close. In 81 of the 84 the right page was among the first three. The first version of the search knew only the nearest wording and was right at once in about seven of ten (66 of 94, then 67 of 93).

The last set is a test now (`help-questions.test.ts`), with a floor that a later change has to keep. Another check holds that none of its questions stands among those the search has read. A few of its labels differ from that count today, because its questions asked for two pages that were then written: what OrderPilot is for, and what it does not do.

## Alternatives rejected

- **A search by meaning (embeddings).** It needs a provider's call for each question and does not run with the Mock AI. For about a hundred short pages, rules that a test can explain do the work.
- **The whole guide in the model's instructions.** Every question would pay for all pages, and an answer would have no source.
- **Markdown files in `docs/`.** The server would have to ship and parse them, the web would need a copy, and nothing would hold the names.
- **An entry of its own in the side menu.** People need help seldom, and it is one question away in Spark for every role but the System admin, who has no Spark. By hand it stands in Settings under Help.

## Consequences

- Whoever renames or moves a button changes its page of the guide and its walk. Both tests name the page.
- Whoever finds a question that the guide has and does not find adds it to `help-asked.ts`. A test asks that every one there finds its page, so two pages that are asked for in the same words show at once.
- The guide adds about 33 KB (gzip) to the code of Settings, which loads with that page, a third of it questions. It needs the table of permissions, which was not in the web before: 0.2 KB more in the first load. The address of a profile picture stands in a file of its own since, which takes 0.8 KB out again.
- It is in English and finds words, not meanings. A question that shares no word with a page does not find it.
- Whether a real model uses the tool well is not known: no test calls one. #733 brings the questions it has to pass first.
