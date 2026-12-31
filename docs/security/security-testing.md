# Security testing

What scans OrderPilot, where it runs, and what we do with a finding. [`SECURITY.md`](../../SECURITY.md) says how to report a problem. [ADR 0006](../adr/0006-devsecops-tools.md) records why these tools, and [ADR 0003](../adr/0003-pnpm-monorepo.md) the supply-chain settings.

**Status words.** "Today" means it runs now. "Planned" names the story that brings it.

## What runs where

### On your machine, before Git records anything

The hooks in `.githooks/` are installed by `pnpm install` (see [CONTRIBUTING.md](../../CONTRIBUTING.md#set-up)).

| Hook       | Check                                                                                              | Tool                            | Status      |
| ---------- | -------------------------------------------------------------------------------------------------- | ------------------------------- | ----------- |
| commit-msg | Conventional Commits, and no em dash in the message                                                | commitlint, `check-dashes.mjs`  | Today (P-5) |
| pre-commit | The value of `REACTBITS_LICENSE_KEY` or `REUI_LICENSE_KEY` in a staged file, or an env file staged | `check-licence-key.mjs`         | Today (P-5) |
| pre-commit | A client sample staged, in the root `samples/` or as a document in any folder called `samples`     | `check-samples.mjs`             | Today (P-5) |
| pre-commit | Secret-shaped strings (tokens, private keys, connection strings) in the staged files               | secretlint (recommended preset) | Today (P-5) |
| pre-commit | Em dashes in the staged files; then ESLint and Prettier on them                                    | `check-dashes.mjs`, lint-staged | Today (P-5) |
| pre-push   | Any push that would update, create or delete `main`                                                | `pre-push.mjs`                  | Today (P-5) |
| pre-push   | A client sample in any commit being pushed                                                         | `check-samples.mjs`             | Today (P-5) |

The licence-key guard reads the real values from `apps/web/.env.local` on your machine, never prints them, and names only the file and the variable. `git commit --no-verify` and `git push --no-verify` skip the hooks: never use them. CI and the `Protect main` ruleset catch what a skipped hook lets through.

### In CI, on every pull request and every push to main

| Workflow       | Job (the required check's name) | What it does                                                                                                                                                                                        | Status       |
| -------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `ci.yml`       | Lint, typecheck, test, build    | The samples check over every commit in the history, a frozen install, `pnpm audit --audit-level high`, format, the em-dash check, the licence-key and env-file guard, lint, typecheck, tests, build | Today (P-6)  |
| `security.yml` | SAST (Semgrep)                  | Semgrep with `p/default`, `p/typescript`, `p/react`, `p/nodejs` and `p/owasp-top-ten`, failing on any finding                                                                                       | Today (P-6)  |
| `security.yml` | Secret scan (gitleaks)          | gitleaks over every commit in the history, findings redacted                                                                                                                                        | Today (P-6)  |
| `security.yml` | Dependency scan (OSV)           | OSV-Scanner on `pnpm-lock.yaml`, failing on any advisory that `osv-scanner.toml` does not accept                                                                                                    | Today (P-6)  |
| `docker.yml`   | Docker images                   | Builds every image from `docker-compose.yml`, scans each image we build with Trivy (failing on a fixable HIGH or CRITICAL), starts the stack from them and runs `pnpm stack:smoke`                  | Today (P-13) |
| `docker.yml`   | IaC and Dockerfile scan         | `trivy config` over every Dockerfile and infrastructure file, failing on a finding of any severity                                                                                                  | Today (P-13) |

`security.yml` also runs every Monday at 06:30 Singapore time, and `docker.yml` at 06:45, so a new advisory against an unchanged lockfile or base image still shows up. Semgrep and gitleaks keep a SARIF report as a run artifact for 14 days.

`Docker images` and `End-to-end smoke` skip on a pull request or a merge that touches none of their inputs, such as a docs change, and a skipped job counts as passed for a required check. `scripts/ci/changed-inputs.mjs` decides, and any doubt runs the job ([ADR 0039](../adr/0039-heavy-ci-jobs-skip-by-job-condition.md)). The weekly run always builds and scans the images.

### In CI, weekly and when their inputs change (not required)

| Workflow     | Job           | What it does                                                                                                                                                                                                         | Status                     |
| ------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `docker.yml` | Pulled images | Trivy over the images the two stacks pull, read from `docker-compose.yml` and `infra/deploy/docker-compose.prod.yml` by `scripts/ci/pulled-images.mjs`, reporting fixable HIGH and CRITICAL findings without failing | Today (P-24)               |
| `dast.yml`   | ZAP baseline  | OWASP ZAP's baseline scan of the live demo, from an image pinned by digest: a spider, the AJAX spider and passive checks only. The reports are kept 30 days; warnings do not fail it                                 | Today: Mondays and by hand |

Pulled images runs every Monday at 06:45 Singapore time, by hand, and on a pull request or merge that changes a compose file, `.trivyignore`, `docker.yml` or the list script. It reports and does not fail: a finding in someone else's image is fixed only by moving to a newer build. Dependabot proposes newer images for `docker-compose.yml` monthly; the server's images, pinned by digest in `infra/deploy/`, are moved by hand. Its first run, on 17 Dec 2026, found 248 fixable HIGH or CRITICAL findings (14 CRITICAL) in six of the seven image references; only the AWS CLI was clean. Caddy 2.11.9 and PostgreSQL 18.7 had no newer build that day; Redis, Mailpit and pgvector had newer ones, which [#554](https://github.com/xiu2809xiu-rgb/orderpilot/issues/554) moves to. Grafana's `otel-lgtm` is left out: it runs only on a developer's machine, under a compose profile. The ZAP scan runs every Monday at 07:00 and by hand, once the repository variables `DEPLOY_ENABLED` and `DEPLOY_DOMAIN` are set.

Outside pull requests (a merge to `main`, the weekly run, a run by hand), both Trivy image jobs also write their findings as SARIF and upload them to code scanning, so they show in the repository's Security tab. A failed upload is shown on its step and does not fail the job. Each job's images are merged into one run under one category, `trivy-built-images` or `trivy-pulled-images` (`scripts/ci/merge-sarif.mjs`), so a fixed finding closes at the next upload. Pull requests do not upload.

### On GitHub

| Control                                                                                      | Status                                                                     |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Dependabot alerts and security updates                                                       | Today, reading `pnpm-lock.yaml` from P-5                                   |
| Dependabot version updates, monthly on the 1st at 06:00 SGT                                  | Today (P-5), monthly since P-81                                            |
| Secret scanning with push protection                                                         | Today. It was off while the repository was private, from 5 Nov 2026 (P-81) |
| Private vulnerability reporting                                                              | Today, on the Security tab. `SECURITY.md` also says who to tell directly   |
| The `Protect main` ruleset, with seven required checks: the six above and `End-to-end smoke` | Today. `check-ruleset.mjs` compares it with `.github/rulesets/main.json`   |

### Later

| Control                                                                       | Status       |
| ----------------------------------------------------------------------------- | ------------ |
| End-to-end tests with axe, and `expectRefused` for server-side refusals       | Today (P-14) |
| E2E #3's own spec: a direct call refused, and the refusal in the audit viewer | Today (F-8)  |
| Lighthouse at each release                                                    | Planned      |

## Triage

Every finding gets one of three outcomes. The person whose pull request it blocks proposes one, and the owner of the code agrees it in review: the area's owner, or for shared files the reviewers that `docs/team/module-ownership.md` lists (planned: P-4; Richie until then).

1. **Fix it.** The default. Upgrade the dependency, change the code, or remove the secret. A real secret that reached a pushed commit is also **rotated at once** and reported to Richie, because the history keeps it.
2. **Accept it,** when the risk is real but does not apply to how we use the code, and no fix is available yet. Record it where the tool reads it, with a reason and a review date, and add it under "Accepted and dismissed findings" below.
3. **Dismiss it,** when the finding is wrong (a false positive). Record why, with a review date, in the same places.

Where to record an accepted or dismissed finding:

| Tool         | Where                                                                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OSV-Scanner  | `osv-scanner.toml`: `[[IgnoredVulns]]` with `id`, `ignoreUntil` (the review date) and `reason`                                                                      |
| `pnpm audit` | `pnpm-workspace.yaml`, under `audit.ignore`, by GHSA id, with the reason and review date above it                                                                   |
| Semgrep      | A `// nosemgrep: <rule-id>` comment on the line, followed by the reason and the review date                                                                         |
| gitleaks     | `.gitleaksignore`, by the finding's fingerprint, with the reason and review date in a comment above it                                                              |
| Trivy        | `.trivyignore`, by CVE or check id, with the reason and review date in a comment above it. A Go module MinIO pulls in is fixed in `docker/minio/Dockerfile` instead |
| secretlint   | `.secretlintignore`, or a `secretlint-disable-line` comment, with the reason and review date                                                                        |
| Dependabot   | Dismiss the alert on GitHub with a reason, and add a row below                                                                                                      |

- A review date is at most 30 days away. On that date the entry is fixed, renewed with a new reason, or removed. `osv-scanner.toml` fails the scan again by itself once `ignoreUntil` passes.
- Never weaken a rule, drop a scan or lower a threshold to get a green run. That change needs its own pull request and Richie's yes.
- A Dependabot pull request that fails a check is fixed on its own branch like any other.

### Accepted and dismissed findings

| Finding                                                                                           | Tool        | Outcome  | Reason                                                                                                                                                                                                                                                                                                       | Recorded   | Review                                                     |
| ------------------------------------------------------------------------------------------------- | ----------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | ---------------------------------------------------------- |
| [GHSA-p9q2-3w37-w9wr](https://osv.dev/GHSA-p9q2-3w37-w9wr): minimatch 11.0.0 to 11.0.24, moderate | OSV-Scanner | Accepted | A glob pattern made for it takes seconds to compile. Here minimatch only gets patterns that we or our tools write, and nothing a user sends. The first fixed version came out on 2026-12-25, and our 7-day rule lets it in from 2027-01-02 ([#761](https://github.com/xiu2809xiu-rgb/orderpilot/issues/761)) | 2026-12-30 | 2027-01-02; the scan fails again by itself from 2027-01-06 |
| [GHSA-69rp-mmxg-f33g](https://osv.dev/GHSA-69rp-mmxg-f33g): minimatch 11.0.0 to 11.0.22, moderate | OSV-Scanner | Accepted | Names with many different characters outside ASCII fill the memory. Here minimatch only sees the names of our own files, and nothing a user sends. The first fixed version came out on 2026-12-25; it goes with the one above ([#796](https://github.com/xiu2809xiu-rgb/orderpilot/issues/796))              | 2026-12-31 | 2027-01-02; the scan fails again by itself from 2027-01-06 |
| [GHSA-w4g8-mp59-hhc3](https://osv.dev/GHSA-w4g8-mp59-hhc3): glob 9.2.0 to 15.0.13, low            | OSV-Scanner | Accepted | A pattern that names a folder gets past an ignore rule for that folder. Nothing here gives glob an ignore rule. 15.0.14 came out on 2026-12-25, and our 7-day rule lets it in from 2027-01-02 ([#796](https://github.com/xiu2809xiu-rgb/orderpilot/issues/796))                                              | 2026-12-31 | 2027-01-02; the scan fails again by itself from 2027-01-06 |

The one before it, GHSA-g3hv-75wg-m249 (minimatch 7.0.0 to 11.0.0, moderate), was accepted on 2026-10-31, renewed once, and left `osv-scanner.toml` and the `audit.ignore` list of `pnpm-workspace.yaml` on 2026-12-02, when a forced version moved the ESLint tools from minimatch 10 to 11.

When a finding is accepted or dismissed, it gets a row in this table, and it leaves the table when its fix is in.

## Private for a while, and public again

Richie made the repository private on 5 Nov 2026 ([ADR 0040](../adr/0040-what-going-private-changed.md)) and public again in December ([ADR 0083](../adr/0083-the-repository-is-public-again.md)). GitHub's secret scanning, push protection and private vulnerability reporting were off while it was private and are on again. gitleaks, secretlint and Semgrep covered secrets and code the whole time, and still do. The `Protect main` ruleset stayed active, and `check-ruleset.mjs` compares it with `.github/rulesets/main.json`.

## The deploy workflow (P-24 part 1)

`.github/workflows/deploy.yml` runs after CI passes on a push to `main`, and by hand. It asks for `contents: read` for the whole workflow and adds `packages: write` only to its one job, to push the images and prune old versions. Its secrets (`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`) live only in the GitHub environment `production`, limited to `main`, and it does nothing until the repository variable `DEPLOY_ENABLED` is `true`. The server's host key is pinned. The server logs in to GHCR with the run's own token on stdin and logs out again, so it keeps no GitHub credential. On the server, `.env` is mode 600 with generated secrets that are never printed, only Caddy publishes ports, and `scripts/deploy/check-deploy-files.mjs` (in `pnpm test`) guards that. `trivy config` scans `infra/deploy` with the rest of the repository. Part 2 adds the ZAP scan of the live URL and the pulled-images job, described above.
