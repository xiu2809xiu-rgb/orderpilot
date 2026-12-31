# Security policy

OrderPilot is a student project, and all its data is synthetic. It runs on our machines, in Docker, and as a live demo at [orderpilotapp.com](https://orderpilotapp.com) ([docs/deploy.md](docs/deploy.md)), which holds synthetic data only too. We still want to hear about anything that looks wrong: an exposed key, a weak setting, or anything in this repository that should not be here.

## How to report

The repository is public, so never report a problem in a public issue or comment. Use GitHub's private vulnerability reporting (the **Security** tab, then **Report a vulnerability**), or tell Richie, the repository's owner, directly: in person, or in a private message. If Richie is away, tell Angelyn (`angelynnmr` on GitHub), who owns security (area 4).

1. Say what you found, where it is, and how to reproduce it.
2. Say what you think the impact is.

- **Don't open an issue, pull request or discussion** about a security problem. Anyone can read those.
- **Don't put a working key or any real personal data** in your report. Describe where it is instead.
- **If you find a real key or a client document in this repository,** report it at once, even if you are unsure.

We are a student team, so we reply as soon as we can. There is no bug bounty. Only the latest `main` is supported.

## What we scan

### Running today

| Control                                                                                                                         | What it does                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Dependabot alerts and security updates                                                                                          | Flag vulnerable dependencies and open pull requests to fix them. The lockfile is on `main`, so they now read it |
| The `Protect main` ruleset                                                                                                      | Blocks deleting `main` and force pushing to it, and requires a pull request with resolved threads               |
| Git hooks: the licence-key guard, the samples guard, secretlint, commitlint, and a pre-push guard that refuses a push to `main` | Runs on your machine after `pnpm install`                                                                       |
| `pnpm audit --audit-level high` in the verify job                                                                               | Fails a pull request on a high advisory                                                                         |
| Semgrep: the default, TypeScript, React, Node and OWASP Top 10 rules                                                            | Required check `SAST (Semgrep)`                                                                                 |
| gitleaks across the full history                                                                                                | Required check `Secret scan (gitleaks)`                                                                         |
| OSV dependency scan on the lockfile                                                                                             | Required check `Dependency scan (OSV)`                                                                          |
| Trivy over every image we build, failing on fixable HIGH or CRITICAL findings                                                   | Required check `Docker images`                                                                                  |
| Trivy config over every Dockerfile                                                                                              | Required check `IaC and Dockerfile scan`                                                                        |

### Not required checks

| Control                                                                             | Where                                                                             |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Trivy over the images both stacks pull, reporting fixable HIGH or CRITICAL findings | `Pulled images` in `docker.yml`: weekly, by hand, and when a compose file changes |
| Trivy's image findings in the repository's Security tab                             | Both Trivy image jobs upload SARIF outside pull requests                          |
| OWASP ZAP baseline scan of the live demo, weekly and on demand                      | `dast.yml`, on since the demo went live: Mondays at 07:00 Singapore time          |
| A look at whether the live demo was reset last night, and so whether it was saved   | `demo-reset.yml`: every night at 04:20 Singapore time, and by hand                |

[Security testing](docs/security/security-testing.md) says what runs where and how we triage findings.

## The demo sign-in

With `DEMO_MODE=true`, on the live demo and on a laptop, anybody can come in as one of the nine roles with one button and no password. Such a sign-in may do what its role may. Every visitor of a role shares one account, so what is somebody's own (an upload, a conversation with Spark, a profile picture that waits) belongs to that one sign-in and not to the account. Two things are refused. A demo sign-in never changes the roles and permissions, and the audit trail keeps the refusal ([ADR 0125](docs/adr/0125-a-demo-sign-in-sees-the-roles-and-never-changes-them.md)). And it cannot turn on two-step for an account whose role can manage users. The live demo goes back to its sample data every night at 03:30 Singapore time, so what one visitor changed or typed is gone the next morning, and the demo's audit trail with it ([ADR 0126](docs/adr/0126-the-demo-goes-back-to-its-sample-data-every-night.md)). The script that does it refuses settings that are not the demo's, a database that the seed did not start, and one that holds anybody else's account. The live demo's compose file passes no `DEMO_PASSWORD`, so its accounts have no password. The default in `.env.example` is public. Never set it on a server that others can reach.

## Two-step sign-in

A person can turn on two-step verification in Settings, Account ([ADR 0068](docs/adr/0068-two-step-sign-in-with-an-authenticator-app.md)). It adds a six-digit code from an authenticator app after the email and password. What it does and does not guard:

- **It guards the email and password sign-in only.** The demo role buttons skip it, so a shared demo account is never locked by one visitor's phone. A demo session cannot turn it on for an account whose role can manage users.
- **A code works once, one step either side of the clock.** Five wrong codes end a sign-in. Ten wrong codes in 15 minutes lock the code entry, and the third lock in a row lasts 24 hours. A recovery code still works during a lock.
- **The secret is sealed under `JWT_SECRET`,** so it is only as strong as that secret. With the public default of `.env.example` the seal is obfuscation, not protection. Production has no password sign-in, so two-step guards the local and demo stacks today.
- **Never in a log:** a code, a secret, a setup key or a recovery code is never written to the audit trail, a log line, an error or a URL. Recovery codes are stored as hashes and shown once.
- **A System admin can reset another person's two-step** (not their own), except in production. The reset ends that person's sessions and is audited. When two-step was on, the person is told on their Account page, in the reset's own transaction, with the day and the role of whoever reset it, never the person (issue 390). It removes the second step, and that page alone may not reach the person, so in production the route still refuses, with an audited refusal, until issue 615 lifts it.
- **An operator script resets two-step when no administrator can (ADR 0080).** Anyone who can already run commands on the server and reach its database may run `pnpm --filter @orderpilot/api two-step:reset -- <email>`, when a person, usually the sole administrator, has lost both the authenticator and the recovery codes, has asked, and the operator has checked who they are. It clears that account's two-step, ends its sessions and writes one audit event by a system actor that names the script. It works in production on purpose, never prints a secret, and tells the person: when it turns off an active two-step it writes the same notice as an administrator's reset, saying an operator did it, in the same transaction as the reset and its audit event (issue 649). A pending setup is removed with no notice, as in the route.
- **Not built:** making it compulsory for a role, "remember this device", codes by email or SMS, passkeys.

## Uploads

Two routes accept a file today.

- **A profile picture (ADR 0069).** It takes one JPEG as the raw request body, at most 256 KB, only from a signed-in person, behind the CSRF check, with a limit of ten uploads in 24 hours and one in flight per person. The server sniffs the bytes, refuses anything that is not a baseline or progressive JPEG of the right shape, removes every metadata segment and cuts everything after the end marker before it stores one byte. A person approves each picture before it is shown, and a pending picture is shown only to its owner and the reviewers.
- **A person's own PDF (ADR 0075).** It takes one PDF as the raw request body, at most 10 MiB, from a person who holds `documents.upload` (Support), behind the CSRF check, with ten uploads in an hour and 50 in a day per person. The server checks the type and the shape of the file and refuses one that names active content or encryption before it stores it. Every security refusal is audited; the cheap content refusals (wrong type, too large, empty) are sampled, one row per person and code a minute. Only a file its uploader states to be synthetic demo data is read: its text is read in a separate process with caps on pages, text, unpacked size and time, after a scan that refuses what it cannot measure (ADR 0076). The browser draws a read document's pages from a file route that refuses a role that may not see prices, always audited, and sends fixed headers (ADR 0077). A second job then reads through the AI gateway what kind of document it is and its fields: at most two calls (ADR 0079, ADR 0095), a customer PO's at once when the evidence holds and a PI's, an invoice's or a packing list's once a person decides its type (ADR 0096). A bank detail is never a field, but the text of a PI's payment box is stored and sent to the model and to Spark with the page: this is allowed only because every path refuses real data. The jobs that read a document send a page that may print a bank account, and one whose type nobody has decided, as `restricted`, and area 4's policy refuses real data of that class for every provider, whatever a rule is widened to (ADR 0113). Spark sends only synthetic uploads, as `confidential`. The server decides the origin: the data is synthetic only when the deployment says so and the uploader stated it, and nothing a request carries changes that. Anything else is real data, which the policy refuses for every provider, the Mock AI too, and audits. The default provider is the Mock AI, which reads by fixed rules and needs no key.
- **An order made from a confirmed PO (ADR 0099).** The seed and the save need `orders.create` and the documents gate on top of it, so a role that cannot see prices gets a 403 before any document is read, and a document that is not the caller's is a 404. The save locks the document row, then the order, then the audit chain. A refusal of this path is a fixed sentence with a code, never the PO number, and is audited once after the rollback as `order.create.refused`. The order's source is read only by its uploader: anyone else learns that the order was made from a customer PO, with no file name, no link and no person's name.
- **A file attached to an order (#656, ADR 0099 amendment).** The route needs `orders.edit` and `documents.upload` together, so only Support holds both today, and a refusal is a 403 audited by the guard. The upload keeps every upload rule; attaching only links the document, under the document's lock, then the order's, then the audit chain. A document that is gone, deleted or not the caller's own is one 404 code, and the other refusals are fixed sentences with a code that name no file and no other order, audited once as `order.attachment.refused`. The list gives the file name and id to the uploader only, with the state of the file, and names no person. A void frees the order's files and writes one `order.attachments-released` row.

PNG, JPEG, XLSX and CSV documents are still planned for P-18.

## The call to Business Central

With `MASTER_DATA_SOURCE=business-central` (P-20 step 2, [ADR 0102](docs/adr/0102-hub-and-spoke-integration.md)) the API makes outbound calls to a token endpoint and the Business Central API. The default is `synthetic`, which makes none. Today the only target is the P-19 mock; a real tenant was never contacted.

- **The client secret is `BC_CLIENT_SECRET`,** set in the root `.env` only, like the other keys. The code holds it in a `Secret` whose `toJSON`, `toString` and `util.inspect` print `[redacted]`, and only the token request reads it. A log line of the client names a reason and a number of attempts, and the trace span carries a connector name, a status and an attempt count, never an address, a query or an id.
- **Every call is bounded.** One attempt has a time limit (`BC_TIMEOUT_MS`), a whole read has a deadline (`BC_OPERATION_DEADLINE_MS`), a reply is read to at most 5 MiB and then cancelled, retries are limited and back off, and a 429 drops the concurrency to one. A 400 is never retried.
- **No redirect is followed,** and a next link is followed only when it stays on the configured API's own origin and path and has not been seen before. A credential therefore cannot be sent to another host by a reply.
- **Only `https:` for a real tenant.** An `http:` address is accepted only for this machine or when `BC_IS_MOCK=true`, and a URL with a user name or password is refused.
- **Production refuses it.** `APP_ENV=production` with `business-central` does not start, because orders, SPRs and prices would still be synthetic beside real records.
- **The connectors routes (P-20 step 3a).** `GET /api/v1/connectors` and `POST /api/v1/connectors/:key/check` need `settings.manage`, which only the System admin holds by default, and a refusal is audited like any other. An answer holds names, a source, a health word, a fixed phrase and times, and never an address, a key, a token, a company or a tenant: a test searches every answer for each of them. A check a person asked for is audited (`connector.checked`, and `connector.check.refused` for a key that is not the active connector); a refresh made by reading the list is not. A key in the path must be a lower-case letter and then up to 39 lower-case letters, digits and hyphens, so a control character or markup is refused with 400 before it can reach a query, a log or the audit trail. The status module holds a narrow probe of the connector and cannot read records. The stock of a connector is never cached, and a bank account is never cached. What is cached is frozen, each record as well as the list, so no caller can change what another one reads.
- **Who a proforma invoice asks to be paid (#633, ADR 0113).** A person decides it before the document can be confirmed: Spectra's own paper, or a vendor's, picked by its Business Central number. The vendor's account number, SWIFT code and IBAN are found on the page by rule, and by no model. They are in the server's memory for one request, and what the decision stores is a keyed fingerprint and a last-four mask. No answer, audit row, event or log holds one, and the last four go only to a role that area 4's rule lets see them. When the document is confirmed they are compared with what is stored for the vendor, in the same transaction, and a difference holds the vendor's payments (ADR 0050).
- **Writes to Business Central (P-20 step 3b, ADR 0102 decisions 23 to 29).** No route reaches them yet, and the controls are in the write path itself. A write needs an approval record that a second person made for the exact command: the approval is bound to a SHA-256 of the connector and the command, so a changed command is refused; it is spent by one conditional update in the database, so it is used once even when callers race; the proposer cannot approve it (compared by user id, never by role); and every step first runs the consumer's permission check, whose refusal is audited, and refuses to start inside a caller's transaction, which could undo that record. A receipt also binds the unit cost, because it raises the vendor's balance by it. The adapter refuses a grant the approval gate did not issue and a grant whose command no longer matches its hash. A write is made with one attempt. Only a 401, which was refused before it did anything, signs in again and sends it once more. A write that may have been applied is never sent again: it is reported as unknown and settled by looking. The audit trail holds the operation, the hash, the outcome and the reference number and never a value of the command, and a command has no field for a bank detail. The default source takes no writes, and production refuses `business-central`, so no real write is possible there.
- **Not tested against a real tenant.** The controls are proven against the mock and its tenant-like front only.

## Outbound mail

A person who holds `drafts.send` can press send on a draft (P-87 step 2, [ADR 0104](docs/adr/0104-drafts-that-a-person-sends.md)), and the API then makes one outbound SMTP connection. It goes to Mailpit, the test inbox, and nowhere else. No customer ever receives anything. In the web, only the Messages tab of an order calls it, after the person has read the exact address, subject and text in a confirm dialog (step 3).

- **Mailpit only, in every environment.** `SMTP_HOST` must be `mailpit`, `localhost`, `127.0.0.1` or `::1`. The check runs when the configuration is read, so the API does not start with another name, and the message names the variable and never the value. The host list names Mailpit's addresses. It does not prove that something on 127.0.0.1 is Mailpit (a tunnel could forward elsewhere); the recipient rule, which refuses every real domain at both ends, is what keeps real mail from leaving.
- **The recipient rule at both ends.** One parser accepts only addresses on a domain reserved for tests (`example.com`, `example.net`, `example.org` and what is under them, and names ending in `.example`, `.test` or `.invalid`). It reads the recipient of a draft when a person types it, and again at the last step before the mail library, whatever the caller did. The list is written in code and no setting can add to it. `SMTP_FROM` goes through the same parser.
- **No credentials and no TLS, and why.** Mailpit in the compose stack has no login and no TLS by design ([ADR 0018](docs/adr/0018-mailpit-for-development-email.md)), and the transport options are fixed in code: no `auth`, no STARTTLS, no pool, file and URL access off. The connection is to this machine or to the compose network only.
- **Plain text and no headers of ours.** One recipient, a subject of one line, a text of at most 4,000 characters, and a Message-ID of the draft and its version. No HTML, attachment, cc, bcc, reply-to or custom header, so the mail library never parses an address string we did not already parse. The library is imported in one file, and a lint rule and a test say so.
- **One deadline, one lock.** A send has one hard deadline (`SMTP_TIMEOUT_MS`, 5 seconds by default, at most 15) and holds the draft's row lock for that long at most, so two senders of one draft cannot both reach SMTP. A message the server takes just after the deadline is sent and reported as failed, and a commit that fails after the server took it leaves a draft that can be sent again: Mailpit then holds two copies under one Message-ID.
- **Production sends nothing unless a Mailpit address is set.** With `APP_ENV=production` and no `SMTP_HOST`, a send answers 503 `MAIL_DISABLED`. There is no switch to turn it on.
- **Audited without the text.** `draft.sent` and `draft.send_failed` hold ids, sizes, the recipient's domain, a digest, the Message-ID and a reason, and never a subject, a body, a full address or a host.
- **Not tested against anything but the stub server and a local Mailpit.**

## Audit packs

An audit pack takes many papers out of the system in one download (P-94, [ADR 0131](docs/adr/0131-an-audit-pack-is-made-while-it-is-sent.md)). The API has it today, and the page is step 2.

- **Who.** Only a role with `auditPacks.build` that may also read orders, documents and workflows. By default that is Support and Finance, and it can never be the System admin. A refusal is audited.
- **Which papers.** What the company's password sign-ins uploaded. A demo visitor packs only their own uploads, and theirs go into nobody else's pack.
- **Which files.** A file leaves by the rules it has when it is opened alone: the rule for prices, the state of the document and its hash. A colleague's paper that may show a vendor's bank account goes only to a role that sees the account in the vendor's record. The index names every paper that has no file in the pack, and says why.
- **On record.** One audit row for each download, written before the last piece leaves, with the scope, the counts, the size and the SHA-256 of the file. A pack that broke off has a row that says so.
- **Not kept.** A pack is made while it is sent. Nothing of it is stored, and the answer says `no-store`.
- **Limits.** Two at once on one server, one for each sign-in, ten a minute from one address, ten minutes at the most, and 3,000 files or 300 MiB.
- **Names.** A file in the archive is named by its place, its kind and its number, without any character that could open a folder or hide how the name ends. The name it was uploaded under is never used.

## Private for a while, and public again

Richie made the repository private on 5 Nov 2026 ([ADR 0040](docs/adr/0040-what-going-private-changed.md)) and public again in December ([ADR 0083](docs/adr/0083-the-repository-is-public-again.md)).

- **On again:** GitHub's secret scanning, push protection and private vulnerability reporting, which were off while it was private.
- **As before:** everything in the table above. gitleaks reads the full history on every pull request and secretlint runs before every commit. A finding that is a made-up value in a test is listed in `.gitleaksignore` by its commit, file, rule and line, with the reason and a date to look again, never by a pattern that would hide a real key.
- **A key committed by mistake is public at once.** Revoke it straight away: removing it from the file is not enough.
