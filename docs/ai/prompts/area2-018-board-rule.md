# Area 2, prompt 018: update the board after every commit

Azri's message of 10 Dec 2026, sent while #348 waited to merge. Azri's prompt is quoted as typed, and the rest is summarised.

```text
has the kanban board updated? add a rule so that the kanban board must be updated after every commit, this applies to all teammates
```

## What the AI found

- The board **OrderPilot delivery** has the statuses Todo, Ready, In Progress and Done (`scripts/github/lib/board.mjs`). No workflow in `.github/workflows/` moves a card: the sprint recorder sets milestones only, so a card's status is kept by hand and by GitHub's own project workflows.
- The AI could not read the board from Azri's machine, because the GitHub CLI is not installed there. It could say only that #348 had not merged yet, so #344's card had no reason to be at Done.
- The rule had one home, the working agreement's "Whoever holds a story keeps its status true", repeated in the wiki's How we work. Nothing said when to check.

## What the AI changed

- **The working agreement** holds the rule: after every commit, whoever made it, or whose AI tool made it, makes the story's card true. In Progress from the first commit, Done once the pull request merges, the Sprint it is worked in, and an issue first for a commit with none.
- **`AGENTS.md`** binds every AI tool to it, in rule 7 and in the starter prompt: update the card, or tell the person which card to set and to what.
- **`CLAUDE.md`'s rules for every story** and **the wiki's How we work** say the same in one line each, and point to the working agreement.

A change to the plan needs Richie's yes first (`CLAUDE.md` rule 9 and the working agreement), and `AGENTS.md` and `CLAUDE.md` are reviewed by every owner for a change to a rule, so the pull request asks for both.
