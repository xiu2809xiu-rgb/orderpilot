# Deploying the live demo

Status: **live since 26 Dec 2026** at [orderpilotapp.com](https://orderpilotapp.com). Every merge to `main` deploys it. The decisions are in [ADR 0086](adr/0086-the-deployment.md), the files in [`infra/deploy/`](../infra/deploy/README.md).

The live demo holds synthetic data only, and it goes back to its sample data every night ([how, and how to hold it](#the-demo-starts-fresh-every-night)). Never put a real Spectra document, a real bank detail or a key in Git, a chat or a workflow log. The screens of AWS, Neon, Cloudflare and GitHub change from time to time, so a button may be named a little differently from the one here.

## What you will have

| Part      | Choice                                                               |
| --------- | -------------------------------------------------------------------- |
| Server    | Amazon Lightsail, Singapore, Ubuntu 24.04, US$12 plan (2 GB, 2 vCPU) |
| Database  | Neon, region `aws-ap-southeast-1`                                    |
| Documents | A Lightsail bucket in Singapore                                      |
| Queue     | Redis in a container on the server                                   |
| Messages  | Mailpit, a test inbox in a container on the server, with no port     |
| HTTPS     | Caddy, for `orderpilotapp.com`                                       |
| Images    | GitHub Container Registry (GHCR), the last five versions of each     |
| Deploys   | `.github/workflows/deploy.yml`, after CI passes on `main`            |

## Setting up, once

Richie did this for `orderpilotapp.com` on 26 Dec 2026. Follow it again only for a new server.

### 1. The Lightsail server

1. Sign in to the AWS console, search for **Lightsail** and open it.
2. **Create instance.** Region: **Singapore** (zone A). Platform: **Linux/Unix**. Blueprint: **OS only, Ubuntu 24.04 LTS**.
3. Plan: **US$12** (2 GB memory, 2 vCPU). Name it `orderpilot-prod`. Create it.
4. **Networking** tab of the instance, **Create static IP**, attach it to `orderpilot-prod` and name it `orderpilot-ip`. Write down the address.
5. Still under **Networking**, **IPv4 Firewall**: keep SSH 22, HTTP 80 and HTTPS 443 only. Delete any other rule.
6. On your PC, in PowerShell (the Windows Terminal default), make a key made for deploying only (press Enter for no passphrase, since the workflow must use it):

   ```
   New-Item -ItemType Directory -Force "$env:USERPROFILE\.ssh" | Out-Null
   ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\orderpilot_deploy" -C orderpilot-deploy
   ```

   `orderpilot_deploy.pub` is the public half and may be shown. `orderpilot_deploy` is the private half and goes only into GitHub (section 7).

7. Download the instance's default SSH key from **Account, SSH keys** in Lightsail, or use the browser-based SSH button for the first login.

### 2. Set up the server

1. Log in as `ubuntu` (the browser SSH button, or `ssh -i <default key> ubuntu@<IP>`).
2. Get the repository's `infra/deploy` folder onto the server. The simplest way, since the repository is public:

   ```
   sudo apt-get update && sudo apt-get install -y git
   git clone --depth 1 https://github.com/xiu2809xiu-rgb/orderpilot.git /tmp/op
   ```

3. Run the bootstrap with your public key (paste the whole line of `orderpilot_deploy.pub` between the quotes):

   ```
   cd /tmp/op/infra/deploy
   sudo DEPLOY_PUBLIC_KEY="ssh-ed25519 AAAA... orderpilot-deploy" bash bootstrap.sh
   ```

   It installs Docker, turns on the host firewall, fail2ban, automatic security updates and a 2 GB swap file, makes the `deploy` user, turns off SSH passwords and root login, and installs the backup timer. It prints no secret. You may run it again.

   The browser SSH window can drop after the bootstrap, as it did on 26 Dec 2026. The server is fine: go on from PowerShell with the deploy key, as in the next step.

4. From your PC, in PowerShell, check that the deploy key works. This prints an empty list of containers:

   ```
   ssh -i "$env:USERPROFILE\.ssh\orderpilot_deploy" deploy@<IP> "docker ps"
   ```

   Every command below that runs as `deploy` can be sent this way, in quotes after the address. The bootstrap gives this key no terminal, so an editor such as `nano` does not open with it. To edit a file, sign in as `ubuntu` with the instance's default key from section 1: `ssh -i <default key> ubuntu@<IP>`.

5. Get the server's host key, which GitHub will pin: on your PC run `ssh-keyscan -t ed25519 <IP>` and keep the one line it prints (for section 7). Compare its fingerprint with the one the browser SSH shows if you want to be sure.
6. On the server as `deploy`, write the settings file: `bash /opt/orderpilot/init-env.sh`. It makes `/opt/orderpilot/.env` (mode 600) with generated secrets that are never shown, and lists the names you still have to fill in. Open it as `ubuntu` and leave it open for the next sections: `sudo -u deploy nano /opt/orderpilot/.env`.

### 3. Neon (the database)

1. Sign up at neon.com and **Create project**. Name `orderpilot`, region **AWS Asia Pacific (Singapore) `aws-ap-southeast-1`**, the newest PostgreSQL offered.
2. In the project, **Connect**. Switch **Connection pooling** on and copy that string: its host has `-pooler`. It is `DATABASE_URL` in `.env`.
3. Switch pooling off and copy the string again. That is `DIRECT_URL`.
4. Both end in `?sslmode=require`. Keep that. Paste them into the server's `.env` yourself. Never into chat.
5. **The database sleeps while nobody uses the site.** Neon puts it to sleep after five minutes without a question, so the first click after a quiet spell waits a second or more. That is normal, and it is needed: the free plan gives 100 compute hours a month, which is 400 hours awake at the smallest size (0.25 CU), and a month has about 730. So the app leaves the database alone while nobody is there, and looks at it once an hour. A reminder, or work that Redis lost, can wait that long then ([ADR 0112](adr/0112-the-database-sleeps-while-nobody-uses-the-site.md)).
6. **See how many hours are left** once a week: Neon's console, the project, **Overview**, the **Usage** panel. It counts from the start of the billing period and can be an hour behind. When the hours are used up, Neon switches the database off until the next billing period begins, and the site and the nightly dump do not work until then. No data is lost. The way out before that is Neon's Launch plan, which costs money, so Richie decides it.
7. Neon keeps its own history of changes, but for how long depends on the plan, so the nightly dump (section 9) is the copy this runbook relies on.

### 4. The buckets

1. In Lightsail, **Storage**, **Create bucket**. Region **Singapore**. Plan: the smallest. Name it (for example `orderpilot-docs-<something unique>`). Create it. Keep **Block all public access** on.
2. Open the bucket, **Permissions**, **Access keys**, **Create new access key**. Download or copy the key id and the secret once, and paste them into `.env` as `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`. Set `S3_BUCKET` to the bucket's name.
3. **Versioning**: in the bucket, turn **Bucket versioning** on, so a deleted or overwritten document can be got back.
4. Create a second bucket, `orderpilot-backups-<something unique>`, the same way, with its own access key, and put it in `.env` as `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID` and `BACKUP_S3_SECRET_ACCESS_KEY`. Lightsail bucket keys are meant to be limited to one bucket, but that is not confirmed: check on the key's page that it reaches this bucket only. Nothing prunes this bucket: a dump is small, so delete old ones by hand every few weeks.

   A Lightsail bucket is an S3 bucket in Singapore, so the app needs only the region (`S3_REGION=ap-southeast-1`, already in `.env`) and the three values above. The bucket is made here, not by the app.

### 5. The domain

1. At Cloudflare, buy `orderpilotapp.com` (Domain Registration).
2. **DNS**, **Add record**: type **A**, name `@`, IPv4 address = the static IP, and **Proxy status: DNS only** (grey cloud). The orange cloud would stop Caddy from getting its certificate.
3. Wait until `nslookup orderpilotapp.com` gives the IP.
4. Until then use the fallback: `DEPLOY_DOMAIN` is the IP with dashes and `.sslip.io`, for example `203-0-113-10.sslip.io`. Nothing is bought for it.
5. To switch from the fallback to the domain: in `.env` change `DEPLOY_DOMAIN`, set the GitHub variable `DEPLOY_DOMAIN` (section 7) to the same, run the **Deploy** workflow again. Caddy gets the new certificate by itself.

### 6. The rest of the server's `.env`

In `/opt/orderpilot/.env` set `DEPLOY_DOMAIN` (section 5). Leave `SWAGGER_ENABLED=false`: the smoke test checks that Swagger is closed. Then `bash init-env.sh` again: it must say `Nothing is empty.` Check the file with `docker compose --env-file .env -f docker-compose.prod.yml config -q`, which prints nothing when all is well.

For the AI, `AI_PROVIDER=mock` is the default. It needs no key and costs nothing. A real provider costs money, so these lines go in together, typed in the editor by the person who pays:

| Name                                                                        | What to set                                                                                                                                                         |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AI_PROVIDER` and its key, for example `GEMINI_API_KEY`                     | The provider and the key. Never paste the key into chat                                                                                                             |
| `AI_PRICE_INPUT_USD_PER_MTOK`, `AI_PRICE_OUTPUT_USD_PER_MTOK`               | What the provider charges for a million tokens, in US dollars. Without them every call counts as 0, so the dollar limit never stops anything                        |
| `AI_VISION_PRICE_INPUT_USD_PER_MTOK`, `AI_VISION_PRICE_OUTPUT_USD_PER_MTOK` | Only when `AI_VISION_MODEL` is another model with other prices. Set both or neither: with one of them the API does not start                                        |
| `AI_DAILY_CALL_LIMIT`, `AI_DAILY_COST_LIMIT_USD`                            | Only to change the daily ceiling, which is 200 calls and 5.00 US dollars ([ADR 0089](adr/0089-a-daily-call-and-cost-ceiling-on-real-ai-providers.md)). 0 stops them |

**Before these lines go in, Spark passes its test questions with that same provider and model.** `pnpm eval:spark` asks them on your own computer and says what it may cost before it starts ([how](ai/eval-runbook.md#sparks-test-questions), [ADR 0128](adr/0128-spark-passes-its-test-questions-before-a-real-ai-goes-live.md)). Read the answers in its report. Do it again for another model, and before a change to Spark's instructions is merged, because every merge goes live. Until then leave `AI_PROVIDER=mock`.

The new values count once the `api` and the `worker` have been made again: with the next deploy, or with `docker compose --env-file .env -f docker-compose.prod.yml up -d api worker`. The live demo holds synthetic data only, whichever provider answers.

`AUDIT_PACK_PAPERS` is what the index of an audit pack looks for when an order has been invoiced: the customer PO, the proforma invoice, the sales invoice, the packing list, the air waybill or bill of lading, and the payment advice ([A-57](assumptions.md#until-the-next-client-meeting)). Leave it out until an auditor asks for other papers. `.env.example` says how it is written.

### 7. GitHub

1. Repository **Settings, Environments, New environment**: `production`. Under **Deployment branches and tags** choose **Selected branches and tags** and add `main`.
2. In that environment, **Environment secrets**:

   | Secret               | Value                                                                         |
   | -------------------- | ----------------------------------------------------------------------------- |
   | `DEPLOY_HOST`        | the static IP                                                                 |
   | `DEPLOY_USER`        | `deploy`                                                                      |
   | `DEPLOY_SSH_KEY`     | the whole private key file `orderpilot_deploy`, with its first and last lines |
   | `DEPLOY_KNOWN_HOSTS` | the line `ssh-keyscan` printed in section 2                                   |

3. Repository **Settings, Secrets and variables, Actions, Variables**: `DEPLOY_DOMAIN` = the name from section 5 (no `https://`). It is a repository variable, not an environment one, because the weekly ZAP scan reads it too, and it is not a secret.
4. In the same place: `DEPLOY_ENABLED` = `true`. Do this last: until it is `true`, Deploy, the ZAP scan and the nightly look at the reset skip.
5. GHCR: the first run makes the images private packages of the repository's owner. The images carry a source label that links each package to the repository, so the run's own token can push and pull them: the first run did both. If a push or a pull is ever refused, open the package's settings on GitHub and add the repository under Manage Actions access.

### 8. The first deploy

1. Run **Actions, Deploy, Run workflow** on `main` (or merge a pull request). Watch it: build and push, copy files, release, smoke test.
2. **The database starts empty.** The first release's smoke test therefore leaves out the sign-in. It prints a note, and a warning on the run's page, that says to run the seed. After that release succeeds, run the seed once, as `deploy` on the server. It is meant to be safe to run again, but that is not checked on a database holding edited data, so run it only on this first empty database:

   ```
   cd /opt/orderpilot
   docker compose --env-file .env -f docker-compose.prod.yml --profile tools run --rm migrate node dist/database/seed/seed.js
   ```

3. Check it again with the demo users in place, from the repository on your PC. Every line must start with `ok`:

   ```
   node scripts/stack-smoke.mjs https://<DEPLOY_DOMAIN> --swagger-off
   ```

4. Open `https://<DEPLOY_DOMAIN>`, choose a role and look around.
5. If the smoke test fails on the database, the pooled URL may not suit the app. Say so, and the app will be pointed at the direct URL (ADR 0086).

### 9. Check the nightly backup

On the server, `sudo systemctl start orderpilot-backup.service`, then `systemctl status orderpilot-backup.service` and `ls -l /var/backups/orderpilot`. The dump should also be in the backup bucket under `db/`. By day this makes a copy and nothing else. Between 03:00 and 04:59 Singapore time it also puts the demo back to its sample data.

## Every day

### Deploy

Merge to `main`. When CI passes, Deploy runs by itself, so **every merge reaches the live site**. By hand: **Actions, Deploy, Run workflow, release**. When two merges come close together, only the newest is deployed, and it holds both.

**To hold releases for a while,** set the repository variable `DEPLOY_ENABLED` to `false`. Merges then change nothing on the live site, and the weekly ZAP scan and the nightly look at the reset are skipped. The reset itself goes on. When it is `true` again, run Deploy by hand once: it releases everything merged in between.

The run's last step is the smoke test. It opens the live site from outside, checks that Swagger is closed, and signs in with a demo user. A red smoke test does not take the site down, and nothing is rolled back because of it: read its log and fix what it names.

**A change that needs a new setting** adds it to `.env.example` and to `x-app-env` in `docker-compose.prod.yml` in the same pull request, because a name that is not passed there never reaches a container. If the app cannot start without it, ask Richie to put it in the server's `.env` before the merge.

A release pulls our images and fetches any other that the app's containers need and the server lacks, applies the migrations to Neon and records the audit events of what they changed (#466), gives the roles the default permissions they lack, except what somebody revoked (#804), starts the API and worker, waits up to 120 seconds until the API answers `/health/ready` and the worker beats, then starts the rest. If anything fails before the start, what runs is left alone. If the new version does not start, the server starts the previous release again. Either way the workflow is red. With no release recorded, as after a start by hand, the previous one is the version that ran. The restart of the API signs nobody out, unless it loses the answer to a renewal that the server had already made. An open page stays and renews its session again. A page that somebody signed in opens meanwhile asks again, and if there is still no answer it says that OrderPilot cannot be reached, with a button to try again (#706).

**Migrations only move forward.** A roll-back does not undo the schema, so a migration must leave the previous release working: add a column in one release and remove the old one a release later. The permissions that a release gave stay as well ([ADR 0086](adr/0086-the-deployment.md)).

### Roll back

Fastest: **Actions, Deploy, Run workflow, action: rollback**. Or on the server: `bash /opt/orderpilot/deploy.sh rollback`. It looks for missing images first, as a release does. `deploy.sh status` shows the current and previous tags. A release removes every other image tag, so the server keeps two releases. Now and then run `docker system df` on the server: if the disk is filling, say so.

The server reboots by itself at 03:00 Singapore time when an update needs it, and the containers start again.

### The demo starts fresh every night

At 03:30 Singapore time the server makes its nightly copy. Then the demo goes back to the clean sample data ([ADR 0126](adr/0126-the-demo-goes-back-to-its-sample-data-every-night.md)). The site is away for some seconds (7 and 8 in two rehearsals, on a faster machine), and everybody has to sign in again.

- **Gone:** the orders that people entered, their uploads and pictures, the messages that they sent, every change to an account, a role or a task time, and the audit trail.
- **Kept:** the copy from just before, with all of that in it except the files. Those stay as old versions in the documents bucket. The numbers of the calls to a real AI provider stay in the database, because the daily limit counts them.

It can only happen to the demo, and never without a fresh copy. The script refuses the settings of anything else, and any database that the seed did not start or that holds an account of somebody else.

**To keep what is entered,** for example the evening before an assessment, hold it in two places:

1. On the server, as `deploy`. Nothing has to be restarted:

   ```
   cd /opt/orderpilot && sed -i '/^DEMO_RESET=/d' .env && printf '\nDEMO_RESET=off\n' >>.env
   ```

2. On GitHub, **Settings, Secrets and variables, Actions, Variables**: `DEMO_RESET` = `off`. Otherwise the look from outside is red the next morning.

The nightly copy is still made. To let the reset run again, do both once more with `on`.

**By hand, at any hour,** as `deploy` on the server. It makes a copy first. Whoever is on the site at that moment loses what they typed:

```
bash /opt/orderpilot/backup.sh reset
```

**A red run of Demo reset on GitHub** (every night at 04:20, and GitHub mails it) means that the live site was not reset that night, so maybe there is no copy either. Sign in as `ubuntu` and read what the server said:

```
sudo journalctl -u orderpilot-backup.service --since yesterday --no-pager
```

| It says                                                  | What happened                                                                                                 | What to do                                                                                                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `The demo is fresh, and the site runs.`                  | All is well                                                                                                   | Nothing                                                                                                                       |
| `DEMO_RESET is "off" in .env`                            | Somebody holds it                                                                                             | Set it to `on` in both places when it is no longer needed                                                                     |
| `The copy ... cannot be read. Not reset.`                | The copy is broken, so there would be no way back                                                             | Look at the disk (`df -h /`), then run it by hand                                                                             |
| `The API does not run, so somebody may be at work here.` | The site was down before, and was left alone                                                                  | Read the logs of the `api`, start it with `bash /opt/orderpilot/deploy.sh start`, then run it by hand                         |
| `Not reset. The site was not touched.`                   | The line above it says why: a setting or a database that is not the demo's, or a version from before this one | Set right what it names. After a roll-back to an old version it is right to refuse                                            |
| `The reset ended with code 4`                            | It broke off, and nothing was changed                                                                         | Run it by hand. If it breaks off again, read the line above                                                                   |
| `The reset ended with code 5`                            | The demo is fresh, and some old files or old jobs are left                                                    | Nothing points at the files: delete them in the documents bucket, or leave them. Old jobs find no document and end themselves |
| `The test inbox was not emptied.`                        | The demo is fresh, and the messages that people sent are still in the test inbox                              | Nothing: each goes after a day. To empty it now: `docker restart orderpilot-mailpit-1`                                        |
| `The API or the worker does not answer. Read the logs.`  | The site is down                                                                                              | Read the logs, then roll back                                                                                                 |
| `The reset ended with code 124`                          | It took a quarter of an hour and was ended                                                                    | Run the workflow **Demo reset** by hand: it says when the last reset was. If there was none, run the reset by hand            |
| `pg_dump: error` or `upload failed`                      | The copy or its upload failed, so there was no reset                                                          | Look at the disk (`df -h /`) and at the bucket's key, then run it by hand                                                     |
| `No copy was made.`                                      | A release or another copy had run for half an hour                                                            | See what hangs (`docker ps`), then run it by hand                                                                             |
| Nothing at all, or only the lines of a night before      | The timer did not run                                                                                         | `systemctl list-timers orderpilot-backup.timer`, and `sudo systemctl enable --now orderpilot-backup.timer` if it is missing   |

**To get back what a night took away,** find its copy. Each has its day in its name. The Audit log of the live site names the one from before the last reset, in the event "The demo went back to its sample data", and the server's log names the others. Then follow [Restore a backup](#restore-a-backup), but only as far as the new branch, and look there.

### Read logs

```
cd /opt/orderpilot
docker compose --env-file .env -f docker-compose.prod.yml logs --tail 200 api
docker compose --env-file .env -f docker-compose.prod.yml logs -f worker caddy
docker stats --no-stream
```

The `worker` reads the documents, sends the reminders and hands out the events, so an upload that stays at its first step shows there and not in the `api`.

Logs hold about 30 MB per container. Record `docker stats` after the first busy day: the memory limits in the compose file are a budget, not a measurement.

### Read a message that somebody sent

What a person sends in OrderPilot goes to a test inbox on the server and nowhere else. Nobody can open it from outside. On the server, first the list, then the newest message in full:

```
cd /opt/orderpilot
inbox() { docker compose --env-file .env -f docker-compose.prod.yml exec -T mailpit wget -qO- "http://127.0.0.1:8025/api/v1/$1" | python3 -m json.tool; }
inbox messages
inbox message/latest
```

The list has the newest 50, each with its address, its subject and its first words. For another message, put its `ID` in the place of `latest`. Keep the last part of the command: anybody who visits the demo can write a message, and it shows signs that could steer a terminal as plain codes. A message goes after a day, with the nightly reset, or when the server restarts.

### Rotate a secret

- `JWT_SECRET`: replace the line with `openssl rand -hex 32`, written straight into the file (`sed -i` or an editor, never printed), then `docker compose ... up -d api worker`. Everyone is signed out.
- `METRICS_TOKEN`, `BANK_FINGERPRINT_KEY`: the same. A new bank fingerprint key changes every stored fingerprint, so only do it on the demo.
- Bucket, Neon or AI keys: make the new key at the provider, change the line, `up -d api worker`, then delete the old key at the provider.
- `DEPLOY_SSH_KEY`: make a new key pair, add its public half to `/home/deploy/.ssh/authorized_keys`, replace the GitHub secret, run Deploy, then remove the old public line.

### Restore a backup

1. Hold the nightly reset ([how](#the-demo-starts-fresh-every-night)), or the next night takes away what you put back.
2. Find the dump: `ls /var/backups/orderpilot`, or in the backup bucket under `db/`. A day with more than one has the time (UTC) in the later names.
3. In Neon make a **new branch** or project to restore into. Never restore over the live one without a fresh dump first.
4. On the server, run `pg_restore` from the same image as the backup, with the direct URL of the target exported as `RESTORE_URL` (typed into the shell, not saved):

   ```
   read -rs RESTORE_URL && export RESTORE_URL
   ```

   Then:

   ```
   docker run --rm -e RESTORE_URL -v /var/backups/orderpilot:/backups:ro postgres:18-alpine \
     sh -c 'pg_restore --no-owner --clean --if-exists --dbname="$RESTORE_URL" /backups/db-YYYY-MM-DD.dump'
   ```

5. Point `DATABASE_URL` and `DIRECT_URL` at the restored branch and `up -d api worker`. Both, because the reset refuses two different databases.
6. Documents: the documents bucket keeps old versions. In the bucket's page, show versions and restore the one you want.

## Shut everything down after the module

Do these in order, and keep what you want first:

1. Download the last dump from `/var/backups/orderpilot` and any document you want to keep.
2. GitHub: set `DEPLOY_ENABLED` to `false`, delete the `production` environment, and delete the `orderpilot-*` packages in the account's **Packages**.
3. Lightsail: delete the instance `orderpilot-prod`, **release** the static IP `orderpilot-ip` (an unattached one is billed), delete both buckets (empty them first) and their access keys.
4. Neon: delete the project.
5. Cloudflare: delete the A record, and turn off the domain's auto-renewal.
6. Check the AWS **Billing** page the next day for anything still running.

## The scans of the live demo (part 2)

- **ZAP.** Every Monday at 07:00 Singapore time, and by hand (**Actions, DAST, Run workflow**), `dast.yml` runs OWASP ZAP's baseline scan against `https://<DEPLOY_DOMAIN>`: it spiders the site and runs passive checks only. The run's page shows the summary, and the HTML, JSON and Markdown reports are kept for 30 days as the artifact `zap-baseline`. Warnings do not fail it; read them after each run and record what you decide in `docs/security/security-testing.md`.
- **The pulled images.** The job "Pulled images" in `docker.yml` scans Caddy, Redis, Mailpit, PostgreSQL and the AWS CLI from `docker-compose.prod.yml`, and the local stack's pulled images, every Monday and when a compose file changes. It reports and does not fail. When its log or the Security tab shows a finding that a newer image fixes, move to that image (tag and digest) in a pull request: the job runs on it and shows what the move fixes.
- **The Security tab.** Outside pull requests (a merge to `main`, the weekly run, a run by hand), both Trivy image jobs upload their findings to code scanning, so they show under the repository's **Security, Code scanning**.
