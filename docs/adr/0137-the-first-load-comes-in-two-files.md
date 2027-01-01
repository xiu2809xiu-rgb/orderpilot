# ADR 0137: The first load comes in two files, the packages and our own code

- **Status:** Accepted
- **Date:** 2027-01-01
- **Story:** [#818](https://github.com/xiu2809xiu-rgb/orderpilot/issues/818)
- **Builds on:** [ADR 0015](0015-csp-and-inline-styles.md), decision 5 (the modules keep the order of the source), and [ADR 0035](0035-the-shell-loads-its-overlays-after-the-first-paint.md) (what the first load may hold).

## Context

- Every page waits for the first load: the JavaScript that the entry imports. It may be 250 KB gzip. On 1 Jan 2027 `main` stood at 249.0 KB, and the next stories had no room.
- It came in 54 files, a number that nobody had chosen. The bundler gives a file of its own to whatever the same parts of the app share, so with more pages the first load was cut into more files.
- The cutting alone cost 16.8 KB. A small file is packed without knowing the others: the same 54 files, packed as one text, are 235.9 KB. And 234 lines did nothing but tie the files together.
- Every merge is a release ([ADR 0086](0086-the-deployment.md)), and a file that changed gets a new name. So the cut also decides how much somebody who comes back fetches again.

## Decisions

1. **The first load is two files: `vendor` holds the packages, `web` our own code.** `codeSplitting.groups` in `apps/web/vite.config.ts` says so. Both groups take only what the entry needs from the start (the bundler's tag `$initial`), so no later part moves into the first load. Beside them stand two small files, 0.8 KB together: the bundler's helpers and the entry itself.
2. **The icons stand with our code.** A new icon in the menu is a change of ours. Among the packages it would give their file of 169 KB a new name, and everybody would fetch that again too. It also makes the first load 0.6 KB smaller.
3. **The modules keep the order of the source** (`strictExecutionOrder`). ADR 0015 set this option for zod. It costs 11 KB, and it has a second reason now: the order of the style sheets. Where two rules weigh the same, the sheet that came last wins. Without the option 9 of the 103 later parts ask for their sheets in another order, and in the browser the lines of an order had a shadow and the table of Orders lost its least height. A browser test reads both.
4. **`pnpm budget` holds the cut.** It fails when the first load has more than six files, when one file holds our code and packages together, and when the build left no report that says what the files hold. The limit of 250 KB stays as it is.
5. **Home names the file of each common component that it uses.** Four of its files took theirs from the barrel `@/components/common`, and with it came every common component, the data table too. The lint rule that keeps the barrel out of the first load now covers Home's folder. A test follows Home's imports into the other folders.

## What was measured

KB are 1,000 bytes after gzip, as the check counts. "Needs" is all the script that the page imports before it can be used.

| Build                           | First load         | Sign-in needs      | Home needs          |
| ------------------------------- | ------------------ | ------------------ | ------------------- |
| `main` before                   | 249.0 KB, 54 files | 334.6 KB, 81 files | 350.3 KB, 103 files |
| Two files                       | 232.2 KB, 4 files  | 316.7 KB, 31 files | 331.5 KB, 53 files  |
| Two files, and Home's own names | 232.3 KB, 4 files  | 316.7 KB, 31 files | 276.8 KB, 36 files  |

Two production images stood side by side behind the live site's own nginx and Caddy, on one of GitHub's machines. Chromium visited them in turn, with an empty cache each time. The figures are the middle of seven visits, and of five with the slower processor. "Can be used" means that the first role's button can be pressed on the sign-in page, and that the task in hand stands on Home.

| Page    | Network (Chromium's own settings)      | Requests     | Script fetched  | First paint      | Can be used      |
| ------- | -------------------------------------- | ------------ | --------------- | ---------------- | ---------------- |
| Sign-in | Slow 4G                                | 97, now 47   | 369 KB, now 344 | 2.56 s, now 1.78 | 6.84 s, now 6.58 |
| Home    | Slow 4G                                | 180, now 124 | 518 KB, now 459 | 2.57 s, now 1.77 | 8.55 s, now 7.70 |
| Sign-in | Fast 4G                                | 100, now 50  | 371 KB, now 347 | 0.62 s, now 0.56 | 2.84 s, now 2.80 |
| Home    | Fast 4G                                | 180, now 124 | 518 KB, now 459 | 0.62 s, now 0.56 | 2.24 s, now 2.15 |
| Sign-in | Fast 4G, a processor four times slower | 102, now 51  | 371 KB, now 347 | 0.66 s, now 0.58 | 3.69 s, now 3.52 |
| Home    | Fast 4G, a processor four times slower | 180, now 124 | 518 KB, now 459 | 0.64 s, now 0.58 | 2.98 s, now 2.80 |

On the sign-in page the last step is drawing, and GitHub's machine has no graphics card. So on the fast network the time until that page can be used differs more from visit to visit than from build to build.

Home fetches more than it needs, because the shell asks for its menus, the palette and Spark's parts at the same time. That is why decision 5 saves 34 KB here and 55 by the count of imports.

**The look is the same.** 448 pairs of pictures of the two images were compared point by point, without a tolerance. They show every place of the menu, Home as each role sees it, pages that no menu names and what opens over Home, in light and dark, 1440 and 390 wide. They also show a walk through each role's menu without a reload, in light. 443 pairs are the same in every point. In the other five, 1 to 24 points of a soft edge differ, by at most 15 of 255 levels. `main` beside itself gave the same count. The browser does not draw every edge the same way twice, so a pair had up to six pictures of each build. The words of a running time were held still.

## What a release costs

- **Somebody who comes back.** Each of the last 12 releases that changed the web app was built both ways. On average a browser fetched 119 KB of the first load again, and 62 KB with the two files. With Home it is 201 and 124 KB. The file of the packages did not change once.
- **A tab that stays open over a release.** A page that it has not opened yet has a new name in the new release, and its old files are gone. That has been so since the first release. When a word in the first load changes, 65 of the 103 later parts get a new name now, and 55 did before.
  - For a person nearly nothing changes, because nearly every page had a new name already. After each of those 12 releases the same 23 of 24 pages were gone, with the two files and without them.
  - Most of the ten others are effects that an open tab has fetched already, or drawings on pages that are gone anyway. One can be met: an export to Excel in such a tab says that it failed.
  - In the place of a page that is gone stands "Something went wrong", with "Try again" and "Go to home", and the menu stays. "Try again" loads the new release, and the page comes. A browser test holds both.

## Consequences

- The first load has 17.7 KB of room.
- A package that the entry newly imports, or a new version of one, gives both files new names, and everybody fetches both again once. That is one more reason to load a package with the page that needs it.
- The first load is still one thing that every page waits for. What a page fetches after it, and in which order, is [#822](https://github.com/xiu2809xiu-rgb/orderpilot/issues/822).
- Some pairs of rules still hang on the order of the sheets. Once they do not, decision 3 can be looked at again ([#823](https://github.com/xiu2809xiu-rgb/orderpilot/issues/823)).
- Other folders use the barrel as Home did ([#824](https://github.com/xiu2809xiu-rgb/orderpilot/issues/824)).

## Alternatives rejected

- **One file for everything.** It is 0.2 KB smaller, and every release would cost a returning browser all 232 KB.
- **Only the packages in one file.** It saves 7.8 KB instead of 16.8, and 38 files stay.
- **The wrappers of decision 3 off.** It saves 11 KB, and changes the look.
- **The bundler's option that prints small shared files into the files that use them.** It saves another 2 KB and some requests. The bundler calls it experimental: its name and what it does may change with any release.
- **A plugin that cuts unused code out of zod** (7 KB), **or a smaller class table for tailwind-merge** (3 KB). Both lean on the inside of a package, and a class that the table forgets would win or lose without a word.
- **The shell as a later file.** The check would fall by 30 KB, and Home would need 17 KB more in 43 more files. The check measures a wait, and this makes the wait longer.
- **Marking the barrel as free of side effects.** Home would be as light as with decision 5, but the lists would need 9 to 13 KB more, and 14 pairs of rules could change places.
- **A higher limit.** Every page waits for the first load, so the wait would grow with it.
