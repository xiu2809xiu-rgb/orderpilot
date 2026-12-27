# ADR 0086: The deployment of the live demo

- **Status:** Accepted on 16 Dec 2026: Richie chose Neon, the US$12 Lightsail plan and the domain, and asked how the AWS deployment works. The lead made the technical calls below.
- **Date:** 2026-12-17
- **Story:** [#53](https://github.com/xiu2809xiu-rgb/orderpilot/issues/53) (P-24), part 1: the files, the workflow and the runbook. Part 2 ([#552](https://github.com/xiu2809xiu-rgb/orderpilot/issues/552)), the scans, is the section "Part 2: the scans" below. Part 3 is what the first deploy showed ([#697](https://github.com/xiu2809xiu-rgb/orderpilot/issues/697), [#699](https://github.com/xiu2809xiu-rgb/orderpilot/issues/699)).
- **Amends:** item 7 of [ADR 0031](0031-docker-and-the-deployment-target.md) (`APP_ENV=production` on the server) and the consequence of [ADR 0011](0011-s3-compatible-document-storage.md) that the demo keeps documents in MinIO.

## Context

The brief asks for a live demo on Amazon Lightsail in Singapore over HTTPS, deployed on each merge to `main`, with roll-back and backups. Accounts do not exist yet, so everything here is written to work once Richie creates them. The server has 2 GB of memory and 2 vCPU.

## Decision

1. **Where it runs.** One Lightsail instance (Ubuntu 24.04, the US$12 plan, a static IP, firewall 22, 80 and 443). Docker Compose, project `orderpilot`, in `/opt/orderpilot`. Only Caddy publishes ports, so Docker's own firewall rules cannot expose anything else.
2. **PostgreSQL is Neon**, in `aws-ap-southeast-1`, not a container. A 2 GB server cannot carry PostgreSQL, the API and the PDF readers. The API connects with Neon's pooled URL (`DATABASE_URL`). Migrations and backups use the direct URL (`DIRECT_URL`), because `prisma migrate deploy` takes advisory locks that a transaction-mode pooler breaks. `apps/api/prisma.config.ts` prefers `DIRECT_URL` and falls back to `DATABASE_URL`, so no other machine changes.
3. **Documents are in an S3 bucket** (Lightsail object storage, Singapore) through the storage service's existing settings: a region, no `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE=false` and `S3_CREATE_BUCKET=false`. No API code changes, and the source-built MinIO stays for laptops and CI only.
4. **Redis is a container** (for BullMQ), with a 64 MB limit, `noeviction` and an append-only file, because a queue must never drop a job.
5. **HTTPS.** Caddy gets a certificate for `DEPLOY_DOMAIN` and proxies to the web container only, the same path CI's stack smoke test uses. The domain is `orderpilotapp.com` once it points at the server, and the static IP written as `203-0-113-10.sslip.io` until then. Switching is two edits in the server's `.env` and one variable in GitHub, then a deploy.
6. **`APP_ENV=demo`, not `production`.** The config schema refuses `DEMO_MODE` and any demo password under `production`, and the live demo needs the role sign-in. `demo` still requires `COOKIE_SECURE=true`, a real `JWT_SECRET` and a real `BANK_FINGERPRINT_KEY`. The server also sets `NODE_ENV=production`, `DATA_ORIGIN=synthetic` and no `DEMO_PASSWORD`, so the password sign-in stays off. `TRUST_PROXY_HOPS` is 2: Caddy, then nginx.
7. **Migrations never seed.** The migrate image's default command also runs the seed. The production file overrides it with `prisma migrate deploy` and then the migration-marker step (#466), which writes the audit events of what the migrations changed and never touches other data; the seed is run once by hand. A deploy therefore cannot touch the data people have edited.
8. **Release pointer and automatic roll-back, not blue-green.** Images are tagged with the first 12 characters of the commit. `deploy.sh` keeps the current and previous tags in `/opt/orderpilot/.release`. A release pulls, migrates, starts the API and worker, waits for up to 120 seconds until the API answers `/health/ready` and the worker beats, then starts the rest. If the pull or the migration fails, what runs is left alone. If the start fails, the previous tag is started again. Either way it exits non-zero, so the workflow is red even when the roll-back worked. One server runs one copy.
9. **The schema only moves forward.** Rolling back images does not roll back the schema, so every migration must leave the previous release working: add first, remove one release later.
10. **The workflow holds no secret of its own.** `deploy.yml` runs after CI passes on a push to `main`. It does nothing unless the repository variable `DEPLOY_ENABLED` is `true`, and it stops before building when a secret of the `production` environment is missing. Secrets (`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`) live only in that environment, limited to `main`. The server logs in to GHCR with the run's own token, passed on stdin, and logs out when the script ends, so it keeps no GitHub credential. The server's host key is pinned, never learned on first use. Deploy waits for the CI workflow only, not for the image scans of `docker.yml` or `security.yml`, which run beside it; it deploys only the head of `main`, so an older commit whose CI finishes late is skipped.
11. **Backups.** A nightly job (03:30 Singapore) dumps Neon with `pg_dump` over the direct URL, keeps seven days on the server, and copies the dump to a separate bucket with its own key. The documents bucket has object versioning switched on. Neon keeps its own history too, but its length depends on the plan, so it is not relied on.
12. **Memory budget.** Limits: Caddy 64 MB, web 48 MB, API 640 MB, worker 640 MB, Redis 96 MB, about 1.49 GB, plus a 2 GB swap file at swappiness 10. The worker had 384 MB until P-15 gave it the reading of documents. The API keeps its limit, because a roll-back may start an image whose API still reads them. This is a budget. In a run of ten browser tests that upload and read PDFs, with these limits on a GitHub runner, neither process went over 260 MB. A photo or a scan, which only a real AI provider reads, was not measured.

## Consequences

- The first request after Neon has been idle waits for its compute to wake, about a second or more.
- Whether Prisma's `pg` adapter works through Neon's pooler with no extra settings is unconfirmed. The first deploy's smoke test is the check. If it fails, the app uses the direct URL too.
- A change to `infra/` no longer runs the heavy CI jobs (`scripts/ci/changed-inputs.mjs`).
- Part 2 adds the OWASP ZAP baseline scan of the live URL, SARIF uploads of the Trivy scans, and Trivy over the pulled third-party images (below).
- The live link is added to the README only once the first deploy succeeds.

## Part 2: the scans (17 Dec 2026)

13. **ZAP from its own image.** `dast.yml` runs `zap-baseline.py` from ZAP 2.17.1's image, pinned by digest, every Monday at 07:00 Singapore time and by hand, never on a pull request. It adds the AJAX spider (`-j`), because the site is a single-page app whose links a plain spider does not see. Warnings do not fail it (`-I`); the summary goes on the run's page and the reports are kept 30 days. It runs only when the repository variables `DEPLOY_ENABLED` is `true` and `DEPLOY_DOMAIN` is set.
14. **`DEPLOY_DOMAIN` is a repository variable**, not a variable of the `production` environment: a job's condition cannot read an environment's variables, and the ZAP job needs no environment and no secret. Deploy reads it the same way. It is a domain name, not a secret.
15. **The pulled images are their own job, which reports and does not fail.** Trivy reads every image named in `docker-compose.yml` and `infra/deploy/docker-compose.prod.yml` from the registry, once each (`scripts/ci/pulled-images.mjs`), except Grafana's `otel-lgtm`, which runs only on a developer's machine. The first run found 248 fixable HIGH or CRITICAL findings in six of the seven image references, and Caddy and PostgreSQL had no newer build: a job that failed on them would stay red whatever we did, and a red job nobody can fix is soon ignored. So the findings go to the log and the Security tab, where each closes when an image moves to a fixed build or is dismissed there with a reason. Dependabot proposes newer images for the local stack monthly; the server's images, pinned by digest, are moved by hand. It is not a required check. It runs weekly, by hand, and when a compose file, `.trivyignore`, `docker.yml` or the list script changes, so a pull request that moves an image shows what the move fixes.
16. **Code scanning gets one run per job.** Outside pull requests, each Trivy image job writes SARIF for every image and merges them into one run under one category (`trivy-built-images`, `trivy-pulled-images`; `scripts/ci/merge-sarif.mjs`). With one category per job, every upload replaces the last, so a fixed finding closes and a new image tag leaves no category behind. A rule's help text is then the first image's, as Trivy itself does within one image; each alert's message names its own package. A failed upload does not fail the job. Only these two jobs get `security-events: write`.

## Part 3: what the first deploy showed (26 and 27 Dec 2026)

Richie made the accounts, and [orderpilotapp.com](https://orderpilotapp.com) went live on 26 Dec 2026. The images were pushed to GHCR and pulled by the server with the run's own token, and the migrations ran against Neon's direct URL, as decisions 2 and 10 expected. These needed a change.

17. **Redis runs as its own user** (`user: redis`). Every container drops all capabilities, so root inside the Redis container could not write to `/data`, which belongs to the `redis` user. The append-only file could not be opened, the container restarted for ever, and the API never started. `check-deploy-files.mjs` refuses the production file without the line.
18. **The smoke test is told what the live site keeps closed.** Swagger is off there, so `stack-smoke.mjs --swagger-off` checks that `/api/docs` and `/api/docs-json` answer with the API's own 404. Without the flag it still demands that Swagger opens, as CI's stack does.
19. **Only a server's first release may have no demo users.** The seed is run by hand after that release (decision 7), so the smoke test would always fail on it. The workflow asks `deploy.sh status` whether a previous release is recorded. If none is, an empty database is a note and a warning that says to run the seed. On every later release it is a failure, because then the demo's users are gone.
20. **The daily AI limits and the AI prices are passed with no default.** Compose forwards a name written without a value only when the server's `.env` sets it, so the schema's own defaults still hold (200 calls and US$5.00 a day, and a price of 0). `check-deploy-files.mjs` refuses the file when one of the six names is missing, because a name that is not passed is ignored without a word. The provider stays the mock.
21. **A release goes back to what runs, recorded or not** (#721). The first release failed, and the site was then started by hand, so `.release` named nothing. The next release would have had nothing to go back to, and its clean-up would have removed the images that ran until then. With nothing recorded, `deploy.sh` takes the version of the API that runs and answers. A worker from before P-15 has no check of its own, so for such an image it is enough that the worker runs. A release that fails before its start restarts nothing: it used to start the old version again, which stopped the API for a few seconds for no reason.

Two scripts ended without a word on the server. `init-env.sh` did so when nothing was left to fill in, and `backup.sh` would have done so when its bucket's line was missing: `grep` answers 1 when it finds nothing, and `set -euo pipefail` took that for a failure. Both now say what they found, and `server-scripts.test.mjs` runs them.

## Alternatives considered

- **Turning Swagger on for the live site,** so the smoke test passes as it was: rejected, the API's full description is not something a public demo needs to show.
- **Running the seed in the deploy workflow:** rejected, a deploy must never touch the demo's data (decision 7).

- **PostgreSQL in a container on the server:** rejected, memory, and backups become ours to run.
- **Blue-green on one 2 GB server:** rejected, two copies of the API do not fit.
- **A GHCR token stored on the server:** rejected, the run's own token does the same job and expires.
- **ZAP's GitHub Action** instead of its image: rejected, it adds a third-party script to the job (as with Trivy in ADR 0031).
- **One code-scanning category per image:** rejected, an image that moves to a new tag would leave its old category with open alerts that no upload closes.
- **The pulled images in the required `Docker images` job, or failing their own job on a fixable finding:** rejected, as decision 15 says.
