# Deploying MADAME

MADAME is one Node.js process that serves the web app (static files) and a small API. Analyses run in the visitor's
browser, so the server needs little CPU or memory: 1 vCPU and 1 GB RAM are enough without the R back end
(4 vCPU / 8 GB with it). No database and no user accounts.

## Quick start (Docker + automatic HTTPS)

```bash
cp deploy/.env.example deploy/.env        # set MADAME_DOMAIN to your DNS name
docker compose -f deploy/docker-compose.yml up -d --build
```

Caddy obtains and renews a Let's Encrypt certificate for `MADAME_DOMAIN`. Snapshot links are stored in the
`madame-data` volume. To include the optional R methods (ALDEx2, ANCOM-BC2, LinDA, MaAsLin 3), change the
`dockerfile:` line in `docker-compose.yml` to `../deploy/Dockerfile.r`.

## Without Docker

```bash
cd app && npm ci && npm run build && npm run build:server
PORT=8787 MADAME_HOST=127.0.0.1 node server-dist/index.mjs
```

Run it under systemd (`deploy/madame.service.example`) behind nginx (`deploy/nginx.conf.example`) with a
certificate from certbot. The unit expects the repository at `/opt/madame` (built as above) and a `madame` system user
(`sudo useradd --system madame`); systemd creates `/var/lib/madame` for that user, and snapshot links go to
`/var/lib/madame/shares`.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT`, `MADAME_HOST` | 8787, 127.0.0.1 | listen address (use 0.0.0.0 inside a container) |
| `MADAME_TRUST_PROXY` | off | `1` behind your own reverse proxy, so rate limits see the client address |
| `MADAME_SHARE` | on | `off` disables server-side snapshot links |
| `MADAME_SHARE_DIR`, `MADAME_SHARE_DAYS` | `server-data/shares`, 30 | where snapshots are kept and for how long |
| `MADAME_SHARE_MAX_MB`, `MADAME_SHARE_TOTAL_MB`, `MADAME_SHARE_MAX_FILES` | | size caps for snapshots |
| `MADAME_R` | on | `off` disables the R back end |
| `MADAME_RSCRIPT`, `MADAME_R_LIBS` | `Rscript`, – | R binary and extra library path |
| `MADAME_R_TIMEOUT_S`, `MADAME_R_MAX_QUEUE`, `MADAME_R_PER_IP` | | limits for R jobs |
| `MADAME_*_PER_HOUR`, `MADAME_API_PER_MIN` | | rate limits |

## Health and uptime

* `GET /api/v1/health` returns `{"status":"ok","version":…,"uptime":…}`; Docker uses it as the container health check.
* Point an external monitor (UptimeRobot, Better Stack, a university Nagios/Zabbix) at
  `https://<domain>/api/v1/health` every 5 minutes, and publish the status page link in the Help section.
* Back up the `madame-data` volume only if you want snapshot links to survive a rebuild; everything else is rebuilt
  from the repository.
* Updates: `git pull && docker compose -f deploy/docker-compose.yml up -d --build` (about one minute of downtime;
  run two replicas behind the proxy for none).

## Before announcing the server (NAR Web Server issue)

* Public HTTPS address with no login, cookie wall or registration for the main functions.
* The address stays the same for at least five years; keep the repository's release tag that the paper cites.
* Example data load with one click (they do: Data › Real datasets / Tutorials).
* Check that the server answers from outside the institutional network and from a mobile phone.
