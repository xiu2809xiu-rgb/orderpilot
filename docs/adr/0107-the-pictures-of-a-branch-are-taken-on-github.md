# ADR 0107: The pictures of a branch are taken on GitHub

- **Status:** Accepted
- **Date:** 2026-12-26
- **Story:** [#687](https://github.com/xiu2809xiu-rgb/orderpilot/issues/687). It follows [ADR 0034](0034-playwright-end-to-end-tests.md) and takes the fourth criterion of P-79 ([#184](https://github.com/xiu2809xiu-rgb/orderpilot/issues/184)) a step further.

## Context

- `CLAUDE.md` asks every UI change for pictures in light and dark from a Docker build of the branch.
- That build, its stores and a browser need several GB of memory. A 16 GB laptop with an editor and a browser open has about 2 GB free, and heavy work in parallel stopped one three times on 25 Dec.
- The scripts that took the pictures lived outside the repository, so nobody else could take the same picture again.
- The "End-to-end smoke" job already builds the same stack on a GitHub runner, which costs nothing for a public repository.

## Decisions

1. **A workflow of its own, started by hand on any branch** (`.github/workflows/pictures.yml`). It is not a required check: a picture is evidence for a reader and not a gate, so a failed one never blocks a merge.
2. **A set is code.** It is a Playwright file, `apps/e2e/pictures/<set>.pictures.ts`, with the sessions and the fixtures of the tests. Each set is taken once in light and once in dark, one page at a time, with motion off. It says with `expect` what must be on the screen first, so a page that does not load fails the run and leaves a trace, never a half-drawn picture.
3. **The stack is the end-to-end job's,** with one choice: the synthetic source or the mock of Business Central. For the second the workflow uncomments the lines that `.env.example` already holds, so no address or client id is written twice.
4. **It can only read the repository.** It has `contents: read`, no secret and no stored credentials, because it builds and runs whatever the branch holds. No `${{ }}` stands inside a script: what a person typed reaches the steps as environment variables. A set's name must be lower-case letters, digits and hyphens and name a file on the branch. `scripts/ci/pictures-workflow.test.mjs` holds these rules.
5. **A person looks before a picture is committed.** The run keeps its pictures for seven days. The ones that a pull request shows are fetched, looked at, and committed under `docs/design/screenshots/`.
6. **A set is not an input of the end-to-end job.** `scripts/ci/changed-inputs.mjs` leaves out `apps/e2e/pictures/` and its config. The helper in `apps/e2e/src` still counts, because the tests share that folder.

## Alternatives considered

- **A stack on the laptop:** still works, with `pnpm --filter @orderpilot/e2e pictures connectors` against a running stack. It is no longer the only way.
- **A step of the end-to-end job:** rejected. It would make a required check longer for every change, for pictures most changes do not need.
- **Stored pictures that a test compares** (`toHaveScreenshot`, or a service): not now. Every UI change would update them, and text is drawn differently on each system.
- **A comment on the pull request with the pictures:** rejected. It needs a token that can write, in a workflow that runs a branch's own code.
- **`apps/web/scripts/screenshots.mjs`:** it answers the API from fixtures, so it shows what the fixture says and not what the build does. It stays until P-79 settles it.

## Consequences

- GitHub offers a hand-started workflow only once it is on `main`, and runs the copy that the chosen branch holds, so a branch from before needs `main` merged in first. A change to the workflow itself is tried on a short-lived branch whose copy also starts on a push.
- The pictures come from Chromium on Linux, which draws text a pixel or two wider than on Windows. They look like what CI tests, not like one person's screen.
- Every run builds the stack again. Two trial runs on 26 Dec 2026 took 5 min 44 s and 6 min 6 s, and about 10 seconds of each was the pictures.
