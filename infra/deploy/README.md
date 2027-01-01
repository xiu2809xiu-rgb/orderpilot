# The live demo server (P-24)

The files that put OrderPilot on one Amazon Lightsail server. Every step, with
screens to click, is in [`docs/deploy.md`](../../docs/deploy.md), and the decisions are
in [ADR 0086](../../docs/adr/0086-the-deployment.md) and, for the nightly reset, in
[ADR 0126](../../docs/adr/0126-the-demo-goes-back-to-its-sample-data-every-night.md).

| File                               | What it is                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------- |
| `bootstrap.sh`                     | Run once as root: Docker, the firewall, fail2ban, swap, SSH keys only, the timer |
| `init-env.sh`                      | Writes the server's `.env` with generated secrets that are never printed         |
| `docker-compose.prod.yml`          | Caddy, web, api, worker, Redis, the test inbox, and the one-shot services        |
| `Caddyfile`                        | HTTPS for `DEPLOY_DOMAIN`, then everything to the web container                  |
| `deploy.sh`                        | `release <tag>`, `rollback`, `start` and `status`, run by the workflow over SSH  |
| `backup.sh`, `orderpilot-backup.*` | The nightly database dump, kept seven days here and copied to a separate bucket  |
| `reset-demo.sh`                    | Puts the demo back to its sample data after the dump, and empties the test inbox |
