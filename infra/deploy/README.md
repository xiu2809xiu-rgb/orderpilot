# The live demo server (P-24)

The files that put OrderPilot on one Amazon Lightsail server. Every step, with
screens to click, is in [`docs/deploy.md`](../../docs/deploy.md), and the decisions are
in [ADR 0086](../../docs/adr/0086-the-deployment.md).

| File                               | What it is                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------- |
| `bootstrap.sh`                     | Run once as root: Docker, the firewall, fail2ban, swap, SSH keys only, the timer |
| `init-env.sh`                      | Writes the server's `.env` with generated secrets that are never printed         |
| `docker-compose.prod.yml`          | Caddy, web, api, worker, Redis, and the one-shot migrate and backup services     |
| `Caddyfile`                        | HTTPS for `DEPLOY_DOMAIN`, then everything to the web container                  |
| `deploy.sh`                        | `release <tag>`, `rollback` and `status`, run by the workflow over SSH           |
| `backup.sh`, `orderpilot-backup.*` | The nightly database dump, kept seven days here and copied to a separate bucket  |
