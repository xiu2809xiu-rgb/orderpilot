# Security

The full policy is [SECURITY.md](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/SECURITY.md).

## How to report

The repository is private, so GitHub's private vulnerability reporting is not available ([ADR 0040](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/docs/adr/0040-what-going-private-changed.md)). Tell Richie, the repository's owner, directly: in person, or in a private message. If he is away, tell Angelyn (`angelynnmr` on GitHub), who owns security (area 4).

- Don't open an issue, pull request or discussion about a security problem. Everyone with access to the repository can read those.
- Don't put a working key or any real personal data in your report. Describe where it is instead.
- If you find a real key or a client document in this repository, report it at once, even if you are unsure.

## What runs today

- Dependabot alerts and security updates.
- The `Protect main` ruleset, which blocks deleting `main` and force pushing to it, and requires a pull request with resolved threads. [`.github/rulesets/main.json`](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/.github/rulesets/main.json) mirrors it.
- Git hooks on your machine: the licence-key guard, the samples guard, secretlint and commitlint, and a pre-push guard that refuses a push to `main`.
- `pnpm audit --audit-level high` in the verify job.
- Semgrep (the default, TypeScript, React, Node and OWASP Top 10 rules), gitleaks across the full history and an OSV dependency scan, each a required check.
- Trivy over every image we build, and Trivy config over every Dockerfile, each a required check.

GitHub's secret scanning, push protection and private vulnerability reporting are off, because the repository is private. gitleaks and secretlint cover the first two.

## What later stories bring

These do not run yet.

| Control                                                            | Story |
| ------------------------------------------------------------------ | ----- |
| OWASP ZAP baseline scan of the live URL, weekly and on demand      | P-24  |
| Trivy over the images the stack pulls (PostgreSQL, Redis, Mailpit) | P-24  |

## The rules for everyone

- Synthetic data only. Spectra's documents never go into Git, the board or the team chat.
- Licence keys live only in `apps/web/.env.local`, and AI keys only in the root `.env`. Richie puts them there himself. Never print, echo or ask for a key in chat.
- Never claim the prototype is PDPA compliant.
