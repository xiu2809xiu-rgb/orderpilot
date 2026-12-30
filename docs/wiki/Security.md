# Security

The full policy is [SECURITY.md](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/SECURITY.md).

## How to report

The repository is public, so never report a problem in an issue or a comment. Use GitHub's private vulnerability reporting (the **Security** tab, then **Report a vulnerability**), or tell Richie, the repository's owner, directly: in person, or in a private message. If Richie is away, tell Angelyn (`angelynnmr` on GitHub), who owns security (area 4).

- Don't open an issue, pull request or discussion about a security problem. Anyone can read those.
- Don't put a working key or any real personal data in your report. Describe where it is instead.
- If you find a real key or a client document in this repository, report it at once, even if you are unsure.

## What runs today

- Dependabot alerts and security updates.
- The `Protect main` ruleset, which blocks deleting `main` and force pushing to it, and requires a pull request with resolved threads. [`.github/rulesets/main.json`](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/.github/rulesets/main.json) mirrors it.
- Git hooks on your machine: the licence-key guard, the samples guard, secretlint and commitlint, and a pre-push guard that refuses a push to `main`.
- `pnpm audit --audit-level high` in the verify job.
- Semgrep (the default, TypeScript, React, Node and OWASP Top 10 rules), gitleaks across the full history and an OSV dependency scan, each a required check.
- Trivy over every image we build, and Trivy config over every Dockerfile, each a required check.
- Trivy over the images the stacks pull (PostgreSQL, Redis, Mailpit and the live site's), weekly and by hand. It reports and does not fail.
- An OWASP ZAP baseline scan of the live site, every Monday and by hand.
- A look at whether the live site was saved and reset, every night and by hand.

GitHub's secret scanning, push protection and private vulnerability reporting are on as well, since the repository is public again ([ADR 0083](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/docs/adr/0083-the-repository-is-public-again.md)).

## The rules for everyone

- Synthetic data only. Spectra's documents never go into Git, the board or the team chat. Its logo is the one exception (ADR 0083, decision 7).
- Licence keys live only in `apps/web/.env.local`, and AI keys only in the root `.env`. Richie puts them there himself. Never print, echo or ask for a key in chat.
- Never claim the prototype is PDPA compliant.
