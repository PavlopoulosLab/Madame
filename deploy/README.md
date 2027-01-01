# Deploying MADAME

MADAME is one Node.js process that serves the web app (static files) and a small API. Analyses run in the visitor's
browser, so the server needs little CPU or memory: 1 vCPU and 1 GB RAM are enough without the R back end
(4 vCPU / 8 GB with it). Analyses sent to the REST API run on the server, in separate workers with a memory and a time limit. No database and no user accounts.

## Quick start (Docker + automatic HTTPS)

```bash
cp deploy/.env.example deploy/.env        # set MADAME_DOMAIN to your DNS name
export MADAME_REVISION=$(git rev-parse HEAD) MADAME_RELEASED=$(git log -1 --format=%cI)
docker compose -f deploy/docker-compose.yml up -d --build
```

Caddy obtains and renews a Let's Encrypt certificate for `MADAME_DOMAIN`. Snapshot links are stored in the
`madame-data` volume. To include the optional R methods (ALDEx2, ANCOM-BC2, LinDA, MaAsLin 3), change the
`dockerfile:` line in `docker-compose.yml` to `../deploy/Dockerfile.r` and `mem_limit` to `8g`.

## Without Docker

Use Node.js 22 or newer (24 recommended).

```bash
cd app && npm ci && npm run build && npm run build:server
PORT=8787 MADAME_HOST=127.0.0.1 node server-dist/index.mjs
```

Run it under systemd (`deploy/madame.service.example`) behind nginx (`deploy/nginx.conf.example`) with a
certificate from certbot. The unit expects the repository at `/opt/madame` (built as above) and a `madame` system user
(`sudo useradd --system madame`); systemd creates `/var/lib/madame` for that user, and snapshot links go to
`/var/lib/madame/shares`. Only that user can read the folder, so a backup must run as root or as `madame`. The unit limits
memory to 3 GB (`MemoryMax`); raise it to 8 GB with the R back end.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT`, `MADAME_HOST` | 8787, 127.0.0.1 | listen address. Keep 127.0.0.1 with a proxy on the same machine; use 0.0.0.0 only in a container or private network where nobody but the proxy reaches the port |
| `MADAME_TRUST_PROXY` | off | how many of your own proxies stand in front (`1` for the setups here), so that limits see the client address; see below |
| `MADAME_SHARE` | on | `off` disables server-side snapshot links |
| `MADAME_SHARE_DIR`, `MADAME_SHARE_DAYS` | `server-data/shares`, 30 | where snapshots are kept and for how long |
| `MADAME_SHARE_MAX_MB`, `MADAME_SHARE_TOTAL_MB`, `MADAME_SHARE_MAX_FILES` | 20, 1024, 2000 | size caps for snapshots: each one as stored, all together, and number of files. If you raise the first one above 25, also raise the body limit in `Caddyfile` or `nginx.conf` (30 MB in the examples) |
| `MADAME_SHARE_MB_PER_DAY` | 200 | megabytes of snapshots one address can store per day (raise it for a class behind one address) |
| `MADAME_SHARE_PER_DAY` | 50 | snapshots one address can store per day |
| `MADAME_UPLOADS_MB` | 200 | memory for all uploads being received or processed; one address can use half. Allow about 5 times this for the server process, and set `NODE_OPTIONS=--max-old-space-size=512` on a small machine |
| `MADAME_API_WORKERS` | 2 (1 on a single CPU) | API analyses that run at the same time |
| `MADAME_API_MEMORY_MB`, `MADAME_API_TIMEOUT_S` | 512, 120 | memory (per worker) and time after which an analysis is stopped. A differential analysis can use this amount a second time for its simulations; on a machine with 1 GB set `MADAME_API_WORKERS=1` or `MADAME_API_MEMORY_MB=256` |
| `MADAME_API_MAX_QUEUE`, `MADAME_API_MAX_CELLS` | 10, 5000000 | waiting analyses before the API answers 429 (addresses take turns, so one cannot hold every worker); largest table in features × samples |
| `MADAME_API_PER_IP` | 4 | analyses of one address in progress at a time |
| `MADAME_CURATED` | on | `off` stops passing on profile files of curatedMetagenomicData. Visitors then download the file of a study and open it in MADAME |
| `MADAME_RELAY_MB` | 200 | memory for answers of public sources until visitors have received them; one address can use half, and 40 is the least |
| `MADAME_R` | on | `off` disables the R back end |
| `MADAME_RSCRIPT`, `MADAME_R_LIBS` | `Rscript`, – | R binary and extra library path |
| `MADAME_R_MEMORY_MB` | 4096 | memory for the data of one R job |
| `MADAME_R_TIMEOUT_S`, `MADAME_R_MAX_QUEUE`, `MADAME_R_PER_IP` | 900, 10, 2 | seconds until an R job is stopped, jobs that can wait, and unfinished jobs per address |
| `MADAME_API_PER_MIN`, `MADAME_RELAY_PER_MIN` | 120, 300 | analyses and public-data requests per address and minute |
| `MADAME_SHARE_PER_HOUR`, `MADAME_SHARE_READS_PER_HOUR` | 20, 300 | snapshots created and opened per address and hour |
| `MADAME_R_PER_HOUR`, `MADAME_SEND_PER_HOUR` | 30, 60 | R jobs and "Open in" requests per address and hour |

### Client addresses behind a proxy

Every limit counts by client address (for IPv6, by /64 network). Behind a proxy the server reads that address from
`X-Forwarded-For`, counting from the right-hand end, because a visitor can write anything on the left.

* Your proxy must set or append `X-Forwarded-For`. The Caddy and nginx examples do.
* `MADAME_TRUST_PROXY` must be the number of proxies: `2` with, for example, a CDN in front of nginx. The inner proxy must
  then append to the header instead of replacing it (nginx: `$proxy_add_x_forwarded_for`; Caddy: `trusted_proxies`).
  With a number that is too low, all visitors count as one address; with one that is too high, visitors can avoid the limits.
* Nobody should reach the server or the inner proxy without passing the outer one.

## Outside services and logs

The browser of the visitor reads public data from its source where the source allows it. For three sources the request has to
pass through the server, under `/relay/` (`server/relay.ts`): search and study records of MGnify, the profiles of
curatedMetagenomicData, and the study search of Qiita. The relay knows these three only, takes no free address, and writes
nothing to disk. "Open in iTOL" sends a tree through the server as well, with the key of the user, which is not kept.
The server therefore needs outgoing connections to `www.ebi.ac.uk` (443),
`mghp.osn.xsede.org` (443, the file server of ExperimentHub), `redbiom.ucsd.edu` (7329, not encrypted) and
`itol.embl.de` (443). If one of them is closed or down, the other sources and the visitors' own files still work.
The older address `/proxy/` no longer exists; remove rules for it from your proxy.

What each service receives and how long anything is kept is in the [privacy report](../validation/PRIVACY.md). It holds for
your server only if the proxy in front keeps to it as well:

* MADAME writes no access log. The nginx example leaves out client addresses, search words, group names and the ids of snapshots and R jobs;
  Caddy writes no access log unless you add one.
* nginx writes large uploads and answers to its disk unless buffering is off. The example turns it off for `/api/` and
  `/relay/`; Caddy passes them on as they come.
* Snapshots are plain files. Use an encrypted disk, and remember that a backup keeps them after they have expired or were
  deleted: give it the same lifetime as `MADAME_SHARE_DAYS`, or leave the folder out.
* If you run a public server, you decide about the data on it. Ask your data protection officer, and name a contact for visitors.

## Which release is running

The About page, `https://<domain>/release.json`, `/api/v1/health` and every exported archive name the version and the commit of
the build. A build inside the repository finds the commit by itself. Docker images are built without the `.git` folder, so
set `MADAME_REVISION` and `MADAME_RELEASED` as in the quick start; without them the commit is `unknown`, and the build warns.

## Health and uptime

* `GET /api/v1/health` returns `{"status":"ok","version":…,"revision":…,"uptime":…,"snapshots":{"enabled":…,"days":…,"maxMB":…},"apiVersion":…,"limits":{"bodyMB":…,"tableCells":…,"secondsPerAnalysis":…,"analysesAtATime":…,"requestsPerMinute":…}}`; Docker uses it as the container health check.
* Point an external monitor (UptimeRobot, Better Stack, a university Nagios/Zabbix) at
  `https://<domain>/api/v1/health` every 5 minutes, and publish the status page link in the Help section.
* Back up the `madame-data` volume only if you want snapshot links to survive a rebuild; everything else is rebuilt
  from the repository. The backup must not keep expired snapshots; see "Outside services and logs".
* Updates, also about once a month without a new MADAME version, for the security fixes of Node.js, the system and Caddy
  (about one minute of downtime):

  ```bash
  git pull
  export MADAME_REVISION=$(git rev-parse HEAD) MADAME_RELEASED=$(git log -1 --format=%cI)
  docker compose -f deploy/docker-compose.yml pull caddy
  docker compose -f deploy/docker-compose.yml build --pull
  docker compose -f deploy/docker-compose.yml up -d
  ```

## Before announcing the server (NAR Web Server issue)

* Public HTTPS address with no login, cookie wall or registration for the main functions.
* The address stays the same for at least five years; keep the repository's release tag that the paper cites.
* Example data load with one click (they do: Load data › Published studies or Tutorials).
* Check that the server answers from outside the institutional network and from a mobile phone.
